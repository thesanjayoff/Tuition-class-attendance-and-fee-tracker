import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Download,
  MessageCircle,
  Printer,
  QrCode,
  RotateCcw,
  Plus,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { Badge, Card, FieldLabel, Modal, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import { buildStatementCsv, downloadTextFile, exportLedgerCsv } from '../modules/exports';
import {
  buildStudentStatement,
  buildUpiUri,
  computeDuesAgeing,
  computeStudentBalancePaise,
  createLedgerEntry,
  createReversalEntry,
  nextReceiptNumber,
  previewPeriodCharges,
  type ProposedCharge,
} from '../modules/ledger';
import {
  buildWhatsAppLink,
  checkReminderPolicy,
  createSendLogEntry,
  renderTemplate,
} from '../modules/reminders';
import { createAuditEntry, hasPermission, visibleStudentsForStaff } from '../modules/security';
import type { FeeCadence, LedgerEntry, PaymentMode, Student } from '../types/domain';
import { currentMonthLabel, formatDateReadable, formatINR, rupeesToPaise, todayISO } from '../utils/format';
import { createId } from '../utils/id';

type FeesSubTab = 'dues' | 'record' | 'generate' | 'plans' | 'upi';

export function FeesView() {
  const { state, setState, t, locale, activeStaff, showToast } = useApp();
  const [subTab, setSubTab] = useState<FeesSubTab>('dues');

  const students = useMemo(
    () => visibleStudentsForStaff(state.students, activeStaff),
    [state.students, activeStaff],
  );
  const canWrite = hasPermission(activeStaff, 'write_ledger');
  const canView = hasPermission(activeStaff, 'view_ledger') || canWrite;

  // Record entry form
  const [recStudentId, setRecStudentId] = useState(students[0]?.id ?? '');
  const [recType, setRecType] = useState<'payment' | 'charge' | 'discount' | 'waiver' | 'refund'>('payment');
  const [recRupees, setRecRupees] = useState('1200');
  const [recMode, setRecMode] = useState<PaymentMode>('upi');
  const [recRef, setRecRef] = useState('');
  const [recReason, setRecReason] = useState('');
  const [recDate, setRecDate] = useState(todayISO());

  // Statement & printable receipt
  const [stmtStudent, setStmtStudent] = useState<Student | null>(null);
  const [printReceipt, setPrintReceipt] = useState<{ student: Student; entry: LedgerEntry; balanceAfter: number } | null>(null);

  // Charge generation preview
  const [genPeriod, setGenPeriod] = useState(currentMonthLabel());
  const [proposals, setProposals] = useState<ProposedCharge[]>([]);

  // New plan version form
  const [newPlanId, setNewPlanId] = useState(state.feePlans[0]?.id ?? '');
  const [newPlanAmount, setNewPlanAmount] = useState('1200');
  const [newPlanEffective, setNewPlanEffective] = useState(todayISO());
  const [newPlanCadence, setNewPlanCadence] = useState<FeeCadence>('monthly');
  const [newPlanSiblingPct, setNewPlanSiblingPct] = useState('10');

  // UPI QR state
  const [upiStudentId, setUpiStudentId] = useState(students[0]?.id ?? '');
  const [upiAmountRupees, setUpiAmountRupees] = useState('1200');
  const [upiQrDataUrl, setUpiQrDataUrl] = useState('');

  const thisMonth = currentMonthLabel();

  const duesList = useMemo(() => {
    return students
      .filter((s) => s.status !== 'trial')
      .map((s) => ({
        student: s,
        ageing: computeDuesAgeing(state.ledger, s.id),
      }))
      .sort((a, b) => b.ageing.balancePaise - a.ageing.balancePaise);
  }, [students, state.ledger]);

  const totals = useMemo(() => {
    let totalDue = 0;
    let totalAdvance = 0;
    let collectedMonth = 0;
    let bucket0_30 = 0;
    let bucket31_60 = 0;
    let bucket60Plus = 0;
    for (const row of duesList) {
      if (row.ageing.balancePaise > 0) {
        totalDue += row.ageing.balancePaise;
        if (row.ageing.bucket === '0_30') bucket0_30 += row.ageing.balancePaise;
        else if (row.ageing.bucket === '31_60') bucket31_60 += row.ageing.balancePaise;
        else bucket60Plus += row.ageing.balancePaise;
      } else if (row.ageing.balancePaise < 0) {
        totalAdvance += Math.abs(row.ageing.balancePaise);
      }
    }
    for (const e of state.ledger) {
      if (e.type === 'payment' && e.effectiveDate.startsWith(thisMonth)) {
        const reversed = state.ledger.some((r) => r.type === 'reversal' && r.reversesEntryId === e.id);
        if (!reversed) collectedMonth += e.amountPaise;
      }
    }
    return { totalDue, totalAdvance, collectedMonth, bucket0_30, bucket31_60, bucket60Plus };
  }, [duesList, state.ledger, thisMonth]);

  useEffect(() => {
    if (subTab !== 'upi' || !state.settings.upiId) return;
    const uri = buildUpiUri({
      upiId: state.settings.upiId,
      payeeName: state.settings.upiPayeeName || state.settings.centreName,
      amountPaise: rupeesToPaise(upiAmountRupees),
      note: `Fee ${thisMonth}`,
    });
    QRCode.toDataURL(uri, { width: 220, margin: 1 })
      .then((url) => setUpiQrDataUrl(url))
      .catch(() => setUpiQrDataUrl(''));
  }, [subTab, state.settings.upiId, state.settings.upiPayeeName, state.settings.centreName, upiAmountRupees, thisMonth]);

  if (!canView) {
    return (
      <Card>
        <p className="text-sm text-[#4b5a53]">
          Your active role ({activeStaff.role}) does not have access to the fee ledger.
        </p>
      </Card>
    );
  }

  const recordLedgerEntry = () => {
    if (!canWrite) return;
    const amountPaise = rupeesToPaise(recRupees);
    if (amountPaise <= 0) {
      showToast('Enter a positive amount.');
      return;
    }
    if ((recType === 'discount' || recType === 'waiver') && !recReason.trim()) {
      showToast('A reason is required for discounts and waivers.');
      return;
    }
    const stu = state.students.find((s) => s.id === recStudentId);
    if (!stu) return;

    const receiptNumber =
      recType === 'payment' ? nextReceiptNumber(state.ledger, state.settings.receiptPrefix) : undefined;
    const entry = createLedgerEntry({
      studentId: stu.id,
      batchId: stu.batchIds[0],
      type: recType,
      amountPaise,
      effectiveDate: recDate,
      periodLabel: recDate.slice(0, 7),
      mode: recType === 'payment' || recType === 'refund' ? recMode : undefined,
      reference: recRef || undefined,
      receiptNumber,
      reason: recReason.trim() || `${recType} recorded by ${activeStaff.name}`,
      createdBy: activeStaff.name,
    });

    const nextLedger = [...state.ledger, entry];
    const balanceAfter = computeStudentBalancePaise(nextLedger, stu.id);
    setState((prev) => ({
      ...prev,
      ledger: nextLedger,
      editLog: [
        createAuditEntry({
          entityType: 'ledger',
          entityId: entry.id,
          field: recType,
          previousValue: '',
          newValue: `${formatINR(amountPaise)} (${stu.nameEn})`,
          reason: entry.reason,
          editedBy: activeStaff.name,
        }),
        ...prev.editLog,
      ],
    }));
    setRecReason('');
    setRecRef('');
    showToast(receiptNumber ? `Saved! Receipt ${receiptNumber}` : 'Ledger entry recorded.');
    if (recType === 'payment') {
      setPrintReceipt({ student: stu, entry, balanceAfter });
    }
  };

  const handleReverseEntry = (orig: LedgerEntry) => {
    if (!canWrite) return;
    try {
      const rev = createReversalEntry(orig, state.ledger, `Reversed via ledger view`, activeStaff.name);
      setState((prev) => ({
        ...prev,
        ledger: [...prev.ledger, rev],
        editLog: [
          createAuditEntry({
            entityType: 'ledger',
            entityId: orig.id,
            field: 'reversal',
            previousValue: `${orig.type} ${formatINR(orig.amountPaise)}`,
            newValue: `Reversed (${rev.id})`,
            editedBy: activeStaff.name,
          }),
          ...prev.editLog,
        ],
      }));
      showToast('Reversing entry posted. Original entry kept visible.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot reverse entry.');
    }
  };

  const sendFeeReminder = (student: Student, duePaise: number) => {
    const guardian = student.guardians[0];
    if (!guardian) return;
    const check = checkReminderPolicy({
      log: state.messageLog,
      guardianId: guardian.id,
      quietHoursStart: state.settings.quietHoursStart,
      quietHoursEnd: state.settings.quietHoursEnd,
      maxPerDay: state.settings.maxMessagesPerParentPerDay,
    });
    if (!check.allowed) {
      showToast(check.reason ?? 'Reminder blocked by policy.');
      return;
    }
    const tpl = state.messageTemplates.find((m) => m.key === 'fee_reminder');
    if (!tpl) return;
    const batch = state.batches.find((b) => student.batchIds.includes(b.id));
    const text = renderTemplate(tpl, locale, {
      student: locale === 'ta' ? student.nameTa : student.nameEn,
      batch: locale === 'ta' ? batch?.nameTa ?? '' : batch?.name ?? '',
      amount: formatINR(duePaise),
      centre: locale === 'ta' ? state.settings.centreNameTa : state.settings.centreName,
    });
    setState((prev) => ({
      ...prev,
      messageLog: [
        ...prev.messageLog,
        createSendLogEntry({
          studentId: student.id,
          guardianId: guardian.id,
          templateKey: 'fee_reminder',
          channel: 'whatsapp',
          sentBy: activeStaff.name,
        }),
      ],
    }));
    window.open(buildWhatsAppLink(guardian.phone, text), '_blank', 'noopener,noreferrer');
  };

  const runChargePreview = () => {
    const draft = previewPeriodCharges({
      students: state.students,
      batches: state.batches,
      feePlans: state.feePlans,
      attendance: state.attendance,
      existingLedger: state.ledger,
      periodLabel: genPeriod,
      asOfDateISO: `${genPeriod}-01`,
    });
    setProposals(draft);
  };

  const postReviewedCharges = () => {
    if (!canWrite) return;
    const chosen = proposals.filter((p) => p.include && !p.alreadyPosted && p.finalAmountPaise > 0);
    if (chosen.length === 0) {
      showToast('No charges selected to post.');
      return;
    }
    const created: LedgerEntry[] = [];
    for (const p of chosen) {
      created.push(
        createLedgerEntry({
          studentId: p.studentId,
          batchId: p.batchId,
          type: 'charge',
          amountPaise: p.baseAmountPaise,
          effectiveDate: `${p.periodLabel}-01`,
          periodLabel: p.periodLabel,
          feePlanVersionId: p.feePlanVersionId,
          reason:
            p.cadence === 'per_class'
              ? `${p.batchName} (${p.classesAttended ?? 0} classes attended in ${p.periodLabel})`
              : `${p.batchName} fee (${p.periodLabel})`,
          createdBy: activeStaff.name,
        }),
      );
      if (p.discountPaise > 0) {
        created.push(
          createLedgerEntry({
            studentId: p.studentId,
            batchId: p.batchId,
            type: 'discount',
            amountPaise: p.discountPaise,
            effectiveDate: `${p.periodLabel}-01`,
            periodLabel: p.periodLabel,
            feePlanVersionId: p.feePlanVersionId,
            reason: p.discountReason ?? 'Rule discount',
            createdBy: activeStaff.name,
          }),
        );
      }
    }
    setState((prev) => ({ ...prev, ledger: [...prev.ledger, ...created] }));
    setProposals([]);
    showToast(`Posted ${chosen.length} student charge(s) to the ledger.`);
  };

  const addPlanVersion = () => {
    if (!canWrite || !newPlanId) return;
    const amt = rupeesToPaise(newPlanAmount);
    if (amt <= 0) return;
    setState((prev) => ({
      ...prev,
      feePlans: prev.feePlans.map((plan) =>
        plan.id === newPlanId
          ? {
              ...plan,
              versions: [
                ...plan.versions,
                {
                  versionId: createId('fpv'),
                  planId: plan.id,
                  effectiveFrom: newPlanEffective,
                  cadence: newPlanCadence,
                  amountPaise: amt,
                  dueDayOfMonth: 10,
                  siblingDiscountPercent: Number(newPlanSiblingPct) || 0,
                  note: 'Updated version (old charges preserved)',
                  createdAt: new Date().toISOString(),
                  createdBy: activeStaff.name,
                },
              ],
            }
          : plan,
      ),
    }));
    showToast('New fee plan version added. Prior charges keep their original version.');
  };

  const markUpiReceived = () => {
    const stu = state.students.find((s) => s.id === upiStudentId);
    if (!stu || !canWrite) return;
    const amt = rupeesToPaise(upiAmountRupees);
    if (amt <= 0) return;
    const receiptNumber = nextReceiptNumber(state.ledger, state.settings.receiptPrefix);
    const entry = createLedgerEntry({
      studentId: stu.id,
      batchId: stu.batchIds[0],
      type: 'payment',
      amountPaise: amt,
      mode: 'upi',
      receiptNumber,
      reason: `UPI payment confirmed by tutor`,
      createdBy: activeStaff.name,
    });
    const nextLedger = [...state.ledger, entry];
    setState((prev) => ({ ...prev, ledger: nextLedger }));
    setPrintReceipt({
      student: stu,
      entry,
      balanceAfter: computeStudentBalancePaise(nextLedger, stu.id),
    });
    showToast(`UPI payment recorded (${receiptNumber}).`);
  };

  const exportFullLedger = () => {
    const csv = exportLedgerCsv(state.ledger, state.students);
    downloadTextFile(`fees-ledger-${todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Ledger CSV exported (UTF-8 BOM for Tamil in Excel).');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#1a221e]">{t.fees.title}</h1>
          <p className="text-xs text-[#4b5a53]">{t.fees.ledgerSubtitle}</p>
        </div>
        <SecondaryButton onClick={exportFullLedger}>
          <Download className="h-4 w-4" />
          <span>{t.common.exportCsv}</span>
        </SecondaryButton>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {([
          ['dues', t.fees.duesTab],
          ['record', t.fees.recordTab],
          ['generate', t.fees.generateTab],
          ['plans', t.fees.plansTab],
          ['upi', t.fees.upiTab],
        ] as [FeesSubTab, string][]).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`tap-target shrink-0 rounded-full px-4 text-xs font-semibold transition ${
              subTab === key
                ? 'bg-[#1b4332] text-white'
                : 'border border-[#ddd6c7] bg-white text-[#3a4741]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-2">
        <Card className="p-3">
          <div className="text-[11px] font-medium text-[#4b5a53]">{t.fees.totalPending}</div>
          <div className="tabular-nums text-base font-bold text-[#991b1b] sm:text-lg">{formatINR(totals.totalDue)}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-[#4b5a53]">{t.fees.totalCollectedMonth}</div>
          <div className="tabular-nums text-base font-bold text-[#1b4332] sm:text-lg">{formatINR(totals.collectedMonth)}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-[#4b5a53]">{t.fees.advanceCredit}</div>
          <div className="tabular-nums text-base font-bold text-[#1e40af] sm:text-lg">{formatINR(totals.totalAdvance)}</div>
        </Card>
      </div>

      {subTab === 'dues' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl bg-[#fffbeb] border border-[#f3d192] p-2">
              <div className="text-[#92400e]">{t.fees.ageing0_30}</div>
              <div className="tabular-nums font-bold">{formatINR(totals.bucket0_30)}</div>
            </div>
            <div className="rounded-xl bg-[#ffedd5] border border-[#fdba74] p-2">
              <div className="text-[#9a3412]">{t.fees.ageing31_60}</div>
              <div className="tabular-nums font-bold">{formatINR(totals.bucket31_60)}</div>
            </div>
            <div className="rounded-xl bg-[#fef2f2] border border-[#fca5a5] p-2">
              <div className="text-[#991b1b]">{t.fees.ageing60Plus}</div>
              <div className="tabular-nums font-bold">{formatINR(totals.bucket60Plus)}</div>
            </div>
          </div>

          <div className="space-y-2">
            {duesList.map(({ student, ageing }) => (
              <Card key={student.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[#1a221e]">
                    {locale === 'ta' ? student.nameTa : student.nameEn}
                  </div>
                  <div className="text-xs text-[#4b5a53]">
                    {student.classLevel}
                    {ageing.daysOverdue > 0 ? ` · ${ageing.daysOverdue} days` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`tabular-nums text-sm font-bold ${
                      ageing.balancePaise > 0
                        ? 'text-[#991b1b]'
                        : ageing.balancePaise < 0
                        ? 'text-[#1b4332]'
                        : 'text-[#4b5a53]'
                    }`}
                  >
                    {formatINR(ageing.balancePaise)}
                  </span>
                  <SecondaryButton onClick={() => setStmtStudent(student)} className="px-2.5">
                    <FileText className="h-4 w-4" />
                  </SecondaryButton>
                  {ageing.balancePaise > 0 && (
                    <SecondaryButton onClick={() => sendFeeReminder(student, ageing.balancePaise)} className="px-2.5">
                      <MessageCircle className="h-4 w-4 text-[#1b4332]" />
                    </SecondaryButton>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {subTab === 'record' && (
        <Card className="space-y-3">
          {!canWrite && (
            <Badge tone="amber">Read-only role: recording disabled</Badge>
          )}
          <FieldLabel label="Student">
            <select value={recStudentId} onChange={(e) => setRecStudentId(e.target.value)} className={inputCls}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {locale === 'ta' ? `${s.nameTa} (${s.nameEn})` : `${s.nameEn} (${s.nameTa})`}
                </option>
              ))}
            </select>
          </FieldLabel>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label="Entry Type">
              <select value={recType} onChange={(e) => setRecType(e.target.value as typeof recType)} className={inputCls}>
                <option value="payment">{t.fees.recordPayment}</option>
                <option value="charge">{t.fees.recordManualCharge}</option>
                <option value="discount">Discount</option>
                <option value="waiver">Waiver</option>
                <option value="refund">Refund</option>
              </select>
            </FieldLabel>
            <FieldLabel label={t.common.amount}>
              <input type="number" min="0" step="1" value={recRupees} onChange={(e) => setRecRupees(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={t.common.date}>
              <input type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} className={inputCls} />
            </FieldLabel>
            {(recType === 'payment' || recType === 'refund') && (
              <FieldLabel label="Mode">
                <select value={recMode} onChange={(e) => setRecMode(e.target.value as PaymentMode)} className={inputCls}>
                  <option value="upi">{t.fees.modeUpi}</option>
                  <option value="cash">{t.fees.modeCash}</option>
                  <option value="bank_transfer">{t.fees.modeBank}</option>
                  <option value="cheque">{t.fees.modeCheque}</option>
                </select>
              </FieldLabel>
            )}
          </div>
          {(recType === 'payment' || recType === 'refund') && (
            <FieldLabel label={`Reference / UTR (${t.common.optional})`}>
              <input value={recRef} onChange={(e) => setRecRef(e.target.value)} className={inputCls} />
            </FieldLabel>
          )}
          <FieldLabel label={t.common.reason}>
            <input value={recReason} onChange={(e) => setRecReason(e.target.value)} placeholder="e.g. Monthly tuition fee" className={inputCls} />
          </FieldLabel>
          <PrimaryButton onClick={recordLedgerEntry} disabled={!canWrite} className="w-full">
            <Plus className="h-4 w-4" />
            <span>{t.common.save}</span>
          </PrimaryButton>
        </Card>
      )}

      {subTab === 'generate' && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1">
              <FieldLabel label="Billing period (YYYY-MM)">
                <input type="month" value={genPeriod} onChange={(e) => setGenPeriod(e.target.value)} className={inputCls} />
              </FieldLabel>
            </div>
            <SecondaryButton onClick={runChargePreview}>{t.fees.previewCharges}</SecondaryButton>
          </div>
          {proposals.length > 0 && (
            <div className="space-y-2">
              {proposals.map((p, idx) => (
                <label
                  key={p.key}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs ${
                    p.alreadyPosted ? 'bg-[#f4f1ea] opacity-70 border-[#ddd6c7]' : 'bg-white border-[#cfc7b4]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      disabled={p.alreadyPosted}
                      checked={p.include}
                      onChange={(e) => {
                        setProposals((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, include: e.target.checked } : row)),
                        );
                      }}
                    />
                    <div>
                      <div className="font-semibold text-[#1a221e]">{p.studentName} · {p.batchName}</div>
                      <div className="text-[#4b5a53]">
                        {p.cadence === 'per_class' ? `${p.classesAttended ?? 0} classes` : p.cadence}
                        {p.discountReason ? ` · ${p.discountReason}` : ''}
                        {p.alreadyPosted ? ' · Already posted' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="tabular-nums font-bold">{formatINR(p.finalAmountPaise)}</div>
                </label>
              ))}
              <PrimaryButton onClick={postReviewedCharges} disabled={!canWrite} className="w-full">
                {t.fees.postReviewedCharges}
              </PrimaryButton>
            </div>
          )}
        </Card>
      )}

      {subTab === 'plans' && (
        <div className="space-y-3">
          {state.feePlans.map((plan) => (
            <Card key={plan.id} className="space-y-2">
              <div className="font-bold text-[#1a221e]">{locale === 'ta' && plan.nameTa ? plan.nameTa : plan.name}</div>
              <div className="space-y-1 text-xs">
                {plan.versions.map((v) => (
                  <div key={v.versionId} className="flex items-center justify-between rounded-lg bg-[#faf8f4] px-2.5 py-1.5">
                    <span>From {v.effectiveFrom} · {v.cadence} · Sibling {v.siblingDiscountPercent ?? 0}%</span>
                    <span className="tabular-nums font-bold">{formatINR(v.amountPaise)}</span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
          {canWrite && (
            <Card className="space-y-3">
              <div className="font-bold text-sm">Add New Plan Version (preserves historical charges)</div>
              <FieldLabel label="Fee plan">
                <select value={newPlanId} onChange={(e) => setNewPlanId(e.target.value)} className={inputCls}>
                  {state.feePlans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </FieldLabel>
              <div className="grid grid-cols-2 gap-2">
                <FieldLabel label="Amount (₹)">
                  <input type="number" value={newPlanAmount} onChange={(e) => setNewPlanAmount(e.target.value)} className={inputCls} />
                </FieldLabel>
                <FieldLabel label="Effective from">
                  <input type="date" value={newPlanEffective} onChange={(e) => setNewPlanEffective(e.target.value)} className={inputCls} />
                </FieldLabel>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <FieldLabel label="Cadence">
                  <select value={newPlanCadence} onChange={(e) => setNewPlanCadence(e.target.value as FeeCadence)} className={inputCls}>
                    <option value="monthly">Monthly</option>
                    <option value="term">Per Term</option>
                    <option value="course">Per Course</option>
                    <option value="per_class">Per Class Attended</option>
                  </select>
                </FieldLabel>
                <FieldLabel label="Sibling discount %">
                  <input type="number" value={newPlanSiblingPct} onChange={(e) => setNewPlanSiblingPct(e.target.value)} className={inputCls} />
                </FieldLabel>
              </div>
              <PrimaryButton onClick={addPlanVersion}>Add Version</PrimaryButton>
            </Card>
          )}
        </div>
      )}

      {subTab === 'upi' && (
        <Card className="space-y-3 text-center">
          <div className="flex items-center justify-center gap-2 font-bold">
            <QrCode className="h-5 w-5 text-[#1b4332]" />
            <span>{state.settings.upiId}</span>
          </div>
          <p className="text-xs text-[#4b5a53]">{t.fees.upiDisclaimer}</p>
          <div className="grid grid-cols-2 gap-2 text-left">
            <FieldLabel label="Student">
              <select value={upiStudentId} onChange={(e) => setUpiStudentId(e.target.value)} className={inputCls}>
                {students.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
              </select>
            </FieldLabel>
            <FieldLabel label="Amount (₹)">
              <input type="number" value={upiAmountRupees} onChange={(e) => setUpiAmountRupees(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          {upiQrDataUrl && (
            <img src={upiQrDataUrl} alt="Tutor UPI QR" className="mx-auto rounded-2xl border border-[#ddd6c7] bg-white p-2" />
          )}
          <PrimaryButton onClick={markUpiReceived} disabled={!canWrite} className="w-full">
            <CheckCircle2 className="h-4 w-4" />
            <span>{t.fees.iReceivedPayment}</span>
          </PrimaryButton>
        </Card>
      )}

      {/* GST / Tax honesty note */}
      <p className="rounded-xl border border-[#e5dfd2] bg-[#faf8f4] p-3 text-xs text-[#4b5a53]">
        {t.fees.gstDisclaimer}
      </p>

      {/* Statement Modal */}
      <Modal
        open={Boolean(stmtStudent)}
        onClose={() => setStmtStudent(null)}
        title={stmtStudent ? `${t.fees.statement}: ${stmtStudent.nameEn}` : ''}
      >
        {stmtStudent && (() => {
          const stmt = buildStudentStatement(state.ledger, stmtStudent.id);
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <span>Charges: <strong>{formatINR(stmt.totalChargesPaise)}</strong></span>
                <span>Paid: <strong>{formatINR(stmt.totalPaymentsPaise)}</strong></span>
                <span>Closing: <strong className="tabular-nums">{formatINR(stmt.closingBalancePaise)}</strong></span>
              </div>
              <div className="flex gap-2">
                <SecondaryButton
                  onClick={() =>
                    downloadTextFile(
                      `statement-${stmtStudent.id}.csv`,
                      buildStatementCsv(state.ledger, stmtStudent),
                      'text/csv;charset=utf-8',
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  <span>{t.common.exportCsv}</span>
                </SecondaryButton>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {stmt.lines.map((line) => (
                  <div
                    key={line.entry.id}
                    className={`rounded-xl border p-2.5 text-xs ${
                      line.isReversed ? 'border-[#ddd6c7] bg-[#f4f1ea] line-through opacity-70' : 'border-[#e5dfd2] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase">{line.entry.type} · {line.entry.effectiveDate}</span>
                      <span className="tabular-nums font-bold">{formatINR(line.deltaPaise, true)}</span>
                    </div>
                    <div className="text-[#4b5a53]">{line.entry.reason}</div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#64746d]">
                      <span>Bal: {formatINR(line.runningBalancePaise)}</span>
                      <div className="flex gap-2 no-print">
                        {line.entry.type === 'payment' && (
                          <button
                            type="button"
                            onClick={() =>
                              setPrintReceipt({
                                student: stmtStudent,
                                entry: line.entry,
                                balanceAfter: line.runningBalancePaise,
                              })
                            }
                            className="font-semibold text-[#1b4332] hover:underline"
                          >
                            {t.fees.receipt}
                          </button>
                        )}
                        {canWrite && line.entry.type !== 'reversal' && !line.isReversed && (
                          <button
                            type="button"
                            onClick={() => handleReverseEntry(line.entry)}
                            className="inline-flex items-center gap-0.5 font-semibold text-[#991b1b] hover:underline"
                          >
                            <RotateCcw className="h-3 w-3" /> {t.fees.reverseEntry}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Printable Bilingual Tamil + English Receipt Modal */}
      <Modal
        open={Boolean(printReceipt)}
        onClose={() => setPrintReceipt(null)}
        title={`${t.fees.receipt} (Tamil & English)`}
      >
        {printReceipt && (
          <div className="space-y-4">
            <div className="print-sheet rounded-2xl border border-[#1b4332] bg-white p-5 space-y-3 text-sm">
              <div className="border-b border-[#ddd6c7] pb-3">
                <div className="text-lg font-bold text-[#1b4332]">{state.settings.centreName}</div>
                <div className="text-sm font-semibold text-[#1a221e]">{state.settings.centreNameTa}</div>
                <div className="text-xs text-[#4b5a53]">{state.settings.address}</div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><strong>Receipt / ரசீது:</strong> {printReceipt.entry.receiptNumber ?? printReceipt.entry.id}</div>
                <div className="text-right"><strong>Date / தேதி:</strong> {formatDateReadable(printReceipt.entry.effectiveDate, 'en')}</div>
                <div><strong>Student / மாணவர்:</strong><br />{printReceipt.student.nameEn}<br />{printReceipt.student.nameTa}</div>
                <div className="text-right"><strong>Mode / முறை:</strong><br />{(printReceipt.entry.mode ?? 'cash').toUpperCase()}</div>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#f1f8f4] p-3 text-base font-bold text-[#1b4332]">
                <span>Received / பெற்ற தொகை</span>
                <span className="tabular-nums">{formatINR(printReceipt.entry.amountPaise)}</span>
              </div>
              <div className="flex justify-between text-xs text-[#4b5a53]">
                <span>Balance after payment / மீதி நிலுவை</span>
                <span className="tabular-nums font-bold">{formatINR(printReceipt.balanceAfter)}</span>
              </div>
              <div className="pt-4 text-[10px] text-[#64746d]">
                Acknowledgement receipt issued by tutor. Not a GST tax invoice unless separately registered.
              </div>
            </div>
            <div className="flex justify-end gap-2 no-print">
              <SecondaryButton onClick={() => setPrintReceipt(null)}>{t.common.close}</SecondaryButton>
              <PrimaryButton onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                <span>{t.common.printPdf}</span>
              </PrimaryButton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
