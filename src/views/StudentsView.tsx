import { useMemo, useState } from 'react';
import { Link2, Plus, Search, Upload, ShieldCheck, UserMinus, Copy, Trash2 } from 'lucide-react';
import { Badge, Card, FieldLabel, Modal, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import { commitCsvImportRows, parseStudentsCsv, type CsvImportRow } from '../modules/csv';
import { computeStudentBalancePaise, createLedgerEntry } from '../modules/ledger';
import {
  createAuditEntry,
  createParentShareLink,
  hasPermission,
  visibleBatchesForStaff,
  visibleStudentsForStaff,
} from '../modules/security';
import { matchesTamilName } from '../modules/tamil';
import type { AgeBand, Student, StudentStatus } from '../types/domain';
import { formatINR, todayISO } from '../utils/format';
import { createId } from '../utils/id';
import { sanitizePhone, sanitizePlainText } from '../utils/sanitize';

export function StudentsView({ onOpenParentView }: { onOpenParentView: (token: string) => void }) {
  const { state, setState, t, locale, activeStaff, showToast, setUndoableToast } = useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StudentStatus>('active');
  const [selected, setSelected] = useState<Student | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // Add student form (data minimisation enforced: age band, no photo by default)
  const [nameEn, setNameEn] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [classLevel, setClassLevel] = useState('Class 10');
  const [board, setBoard] = useState('TN State Board');
  const [school, setSchool] = useState('');
  const [ageBand, setAgeBand] = useState<AgeBand>('12-14');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [consentGiven, setConsentGiven] = useState(false);
  const [batchId, setBatchId] = useState(state.batches[0]?.id ?? '');
  const [isTrial, setIsTrial] = useState(false);
  const [siblingGroupId, setSiblingGroupId] = useState('');
  const [scholarshipPct, setScholarshipPct] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  // CSV Import modal
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvRows, setCsvRows] = useState<CsvImportRow[]>([]);

  // Exit settlement modal
  const [exitStudent, setExitStudent] = useState<Student | null>(null);
  const [exitDecision, setExitDecision] = useState<'refund_advance' | 'collect_dues' | 'waive_dues' | 'settled_zero'>('settled_zero');
  const [exitNote, setExitNote] = useState('');

  // Parent link creation state
  const [linkIncludeFees, setLinkIncludeFees] = useState(true);
  const [linkComment, setLinkComment] = useState('');

  const batches = useMemo(() => visibleBatchesForStaff(state.batches, activeStaff), [state.batches, activeStaff]);
  const students = useMemo(() => visibleStudentsForStaff(state.students, activeStaff), [state.students, activeStaff]);
  const canEdit = hasPermission(activeStaff, 'manage_students');

  const filtered = useMemo(() => {
    return students.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      return matchesTamilName(query, s.nameEn, s.nameTa);
    });
  }, [students, statusFilter, query]);

  const handleAddStudent = () => {
    if (!nameEn.trim() && !nameTa.trim()) {
      showToast('Enter student name in English or Tamil.');
      return;
    }
    const cleanPhone = sanitizePhone(guardianPhone);
    if (cleanPhone.length < 10) {
      showToast('Enter a valid 10+ digit parent phone.');
      return;
    }
    const now = new Date().toISOString();
    const stu: Student = {
      id: createId('stu'),
      nameEn: sanitizePlainText(nameEn || nameTa, 80),
      nameTa: sanitizePlainText(nameTa || nameEn, 80),
      classLevel: sanitizePlainText(classLevel, 30),
      board: sanitizePlainText(board, 40),
      school: sanitizePlainText(school, 80) || undefined,
      ageBand,
      guardians: [
        {
          id: createId('grd'),
          name: sanitizePlainText(guardianName, 80) || 'Parent',
          relation: 'guardian',
          phone: cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone,
          whatsappEnabled: true,
          consentGiven,
          consentDate: consentGiven ? todayISO() : undefined,
        },
      ],
      batchIds: batchId ? [batchId] : [],
      joinDate: todayISO(),
      status: isTrial ? 'trial' : 'active',
      siblingGroupId: siblingGroupId.trim() || undefined,
      scholarshipPercent: Number(scholarshipPct) > 0 ? Math.min(100, Number(scholarshipPct)) : undefined,
      privateNotes: privateNotes.trim() || undefined,
      updatedAt: now,
    };
    setState((prev) => ({ ...prev, students: [stu, ...prev.students] }));
    setAddOpen(false);
    setNameEn(''); setNameTa(''); setSchool(''); setGuardianName(''); setGuardianPhone(''); setConsentGiven(false);
    setPrivateNotes(''); setSiblingGroupId(''); setScholarshipPct(''); setIsTrial(false);
    showToast('Student added.');
  };

  const softDeleteStudent = (stu: Student) => {
    setState((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === stu.id ? { ...s, deletedAt: new Date().toISOString() } : s)),
    }));
    setSelected(null);
    setUndoableToast(`Deleted ${stu.nameEn}.`, () => {
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === stu.id ? { ...s, deletedAt: undefined } : s)),
      }));
    });
  };

  const convertTrial = (stu: Student) => {
    setState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === stu.id
          ? { ...s, status: 'active', trialConvertedDate: todayISO(), updatedAt: new Date().toISOString() }
          : s,
      ),
    }));
    showToast(`${stu.nameEn} converted from trial to active.`);
    setSelected(null);
  };

  const confirmExitSettlement = () => {
    if (!exitStudent) return;
    const balance = computeStudentBalancePaise(state.ledger, exitStudent.id);
    const today = todayISO();
    setState((prev) => {
      const nextLedger = [...prev.ledger];
      let ledgerEntryId: string | undefined;
      if (exitDecision === 'waive_dues' && balance > 0) {
        const entry = createLedgerEntry({
          studentId: exitStudent.id,
          type: 'waiver',
          amountPaise: balance,
          effectiveDate: today,
          reason: `Exit settlement waiver: ${exitNote || 'Tutor decision'}`,
          createdBy: activeStaff.name,
        });
        nextLedger.push(entry);
        ledgerEntryId = entry.id;
      } else if (exitDecision === 'refund_advance' && balance < 0) {
        const entry = createLedgerEntry({
          studentId: exitStudent.id,
          type: 'refund',
          amountPaise: Math.abs(balance),
          effectiveDate: today,
          mode: 'cash',
          reason: `Exit settlement refund: ${exitNote || 'Unused advance returned'}`,
          createdBy: activeStaff.name,
        });
        nextLedger.push(entry);
        ledgerEntryId = entry.id;
      }
      return {
        ...prev,
        ledger: nextLedger,
        students: prev.students.map((s) =>
          s.id === exitStudent.id ? { ...s, status: 'left', leaveDate: today, updatedAt: new Date().toISOString() } : s,
        ),
        exitSettlements: [
          {
            id: createId('exit'),
            studentId: exitStudent.id,
            leaveDate: today,
            balancePaise: balance,
            decision: exitDecision,
            note: exitNote.trim() || 'Recorded during exit',
            ledgerEntryId,
            decidedBy: activeStaff.name,
            decidedAt: new Date().toISOString(),
          },
          ...prev.exitSettlements,
        ],
      };
    });
    setExitStudent(null);
    setSelected(null);
    setExitNote('');
    showToast('Exit settlement recorded.');
  };

  const generateParentLink = (stu: Student) => {
    const link = createParentShareLink({
      studentId: stu.id,
      includeFees: linkIncludeFees,
      expiryDays: 30,
      tutorComment: linkComment,
      createdBy: activeStaff.name,
    });
    setState((prev) => ({
      ...prev,
      parentLinks: [link, ...prev.parentLinks],
      editLog: [
        createAuditEntry({
          entityType: 'export',
          entityId: stu.id,
          field: 'parent_link_created',
          previousValue: '',
          newValue: `Expires ${link.expiresAt.slice(0, 10)}`,
          editedBy: activeStaff.name,
        }),
        ...prev.editLog,
      ],
    }));
    setLinkComment('');
    showToast('Private parent link created (30-day expiry).');
  };

  const revokeLink = (linkId: string) => {
    setState((prev) => ({
      ...prev,
      parentLinks: prev.parentLinks.map((l) =>
        l.id === linkId ? { ...l, revokedAt: new Date().toISOString() } : l,
      ),
    }));
    showToast('Parent link revoked.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#1a221e]">{t.students.title}</h1>
          <p className="text-xs text-[#4b5a53]">{t.students.minimisationNote}</p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <SecondaryButton onClick={() => setCsvOpen(true)}>
              <Upload className="h-4 w-4" />
              <span>{t.students.importCsv}</span>
            </SecondaryButton>
            <PrimaryButton onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>{t.common.add}</span>
            </PrimaryButton>
          </div>
        )}
      </div>

      {/* Search & Status filter */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-[#64746d]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.common.search}
          className={`${inputCls} pl-11`}
        />
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(['active', 'trial', 'paused', 'left', 'all'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`tap-target shrink-0 rounded-full px-3.5 text-xs font-semibold transition ${
              statusFilter === st
                ? 'bg-[#1b4332] text-white'
                : 'border border-[#cdd7d1] bg-white text-[#3a4741]'
            }`}
          >
            {st === 'all' ? t.common.all : t.students[st]}
          </button>
        ))}
      </div>

      {/* Student List */}
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <Card>
            <p className="text-sm text-[#4b5a53]">{t.common.noResults}</p>
          </Card>
        ) : (
          filtered.map((stu) => {
            const bal = computeStudentBalancePaise(state.ledger, stu.id);
            const hasConsent = stu.guardians.some((g) => g.consentGiven);
            return (
              <button
                key={stu.id}
                type="button"
                onClick={() => setSelected(stu)}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#cdd7d1] bg-white p-3.5 text-left transition hover:border-[#1b4332]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-base font-semibold text-[#1a221e]">
                      {locale === 'ta' ? stu.nameTa : stu.nameEn}
                    </span>
                    {stu.status === 'trial' && <Badge tone="blue">{t.students.trial}</Badge>}
                    {stu.status === 'left' && <Badge tone="neutral">{t.students.left}</Badge>}
                    {!hasConsent && <Badge tone="amber">Consent pending</Badge>}
                  </div>
                  <div className="truncate text-xs text-[#4b5a53]">
                    {locale === 'ta' ? stu.nameEn : stu.nameTa} · {stu.classLevel} · {stu.board}
                  </div>
                </div>
                <div className="text-right">
                  <div className={`tabular-nums text-sm font-bold ${bal > 0 ? 'text-[#991b1b]' : bal < 0 ? 'text-[#1b4332]' : 'text-[#4b5a53]'}`}>
                    {formatINR(bal)}
                  </div>
                  <div className="text-[11px] text-[#64746d]">
                    {bal > 0 ? 'Due' : bal < 0 ? 'Adv' : 'Clear'}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Student Detail Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? (locale === 'ta' ? selected.nameTa : selected.nameEn) : ''}
      >
        {selected && (() => {
          const bal = computeStudentBalancePaise(state.ledger, selected.id);
          const links = state.parentLinks.filter((l) => l.studentId === selected.id);
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">{selected.classLevel} · {selected.board}</Badge>
                {selected.ageBand && <Badge tone="neutral">Age {selected.ageBand}</Badge>}
                {selected.scholarshipPercent && <Badge tone="blue">Scholarship {selected.scholarshipPercent}%</Badge>}
                {selected.siblingGroupId && <Badge tone="amber">Sibling: {selected.siblingGroupId}</Badge>}
              </div>
              <Card className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#4b5a53]">Fee Balance</span>
                  <span className="tabular-nums font-bold">{formatINR(bal)}</span>
                </div>
                {selected.school && (
                  <div className="flex justify-between">
                    <span className="text-[#4b5a53]">School</span>
                    <span>{selected.school}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#4b5a53]">Joined</span>
                  <span>{selected.joinDate}</span>
                </div>
                {selected.guardians.map((g) => (
                  <div key={g.id} className="mt-2 flex items-center justify-between border-t border-[#dce4df] pt-2 text-xs">
                    <span>{g.name} ({g.relation}) · +{g.phone}</span>
                    <Badge tone={g.consentGiven ? 'green' : 'amber'}>
                      <ShieldCheck className="h-3 w-3" /> {g.consentGiven ? 'Consent OK' : 'Pending'}
                    </Badge>
                  </div>
                ))}
              </Card>

              {/* Parent Share Link (Strictly 1 child) */}
              <Card className="space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <Link2 className="h-4 w-4 text-[#1b4332]" />
                  <span>{t.students.parentLink} (single-child, expiring, revocable)</span>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={linkIncludeFees} onChange={(e) => setLinkIncludeFees(e.target.checked)} />
                  Include fee balance in parent view
                </label>
                <input
                  value={linkComment}
                  onChange={(e) => setLinkComment(e.target.value)}
                  placeholder="Optional short tutor comment for parent..."
                  className={inputCls}
                />
                <SecondaryButton onClick={() => generateParentLink(selected)}>
                  <Link2 className="h-4 w-4" />
                  <span>Create 30-day private link</span>
                </SecondaryButton>

                {links.map((l) => (
                  <div key={l.id} className="rounded-xl border border-[#d6e0da] bg-[#f4f8f5] p-2.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] truncate max-w-[180px]">{l.token.slice(0, 14)}…</span>
                      <Badge tone={l.revokedAt ? 'red' : 'green'}>
                        {l.revokedAt ? 'Revoked' : `Exp ${l.expiresAt.slice(0, 10)}`}
                      </Badge>
                    </div>
                    {!l.revokedAt && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenParentView(l.token)}
                          className="font-semibold text-[#1b4332] hover:underline"
                        >
                          Preview Parent View
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/?parent=${l.token}`;
                            navigator.clipboard?.writeText(url);
                            showToast('Private link copied.');
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-[#1e40af] hover:underline"
                        >
                          <Copy className="h-3 w-3" /> Copy URL
                        </button>
                        <button
                          type="button"
                          onClick={() => revokeLink(l.id)}
                          className="font-semibold text-[#991b1b] hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </Card>

              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  {selected.status === 'trial' && (
                    <PrimaryButton onClick={() => convertTrial(selected)}>
                      {t.students.convertTrial}
                    </PrimaryButton>
                  )}
                  {selected.status === 'active' && (
                    <SecondaryButton
                      onClick={() => {
                        setExitStudent(selected);
                        setExitDecision(bal > 0 ? 'collect_dues' : bal < 0 ? 'refund_advance' : 'settled_zero');
                      }}
                    >
                      <UserMinus className="h-4 w-4" />
                      <span>{t.students.markLeft}</span>
                    </SecondaryButton>
                  )}
                  <SecondaryButton onClick={() => softDeleteStudent(selected)} className="text-[#991b1b]">
                    <Trash2 className="h-4 w-4" />
                    <span>{t.common.delete}</span>
                  </SecondaryButton>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Add Student Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title={t.today.addStudent}>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <FieldLabel label={t.students.nameEn}>
              <input value={nameEn} onChange={(e) => setNameEn(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={t.students.nameTa}>
              <input value={nameTa} onChange={(e) => setNameTa(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={t.students.classLevel}>
              <input value={classLevel} onChange={(e) => setClassLevel(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={t.students.board}>
              <input value={board} onChange={(e) => setBoard(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={`${t.students.school} (${t.common.optional})`}>
              <input value={school} onChange={(e) => setSchool(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={t.students.ageBand}>
              <select value={ageBand} onChange={(e) => setAgeBand(e.target.value as AgeBand)} className={inputCls}>
                {(['6-8', '9-11', '12-14', '15-17', '18+'] as AgeBand[]).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </FieldLabel>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label="Guardian name">
              <input value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label="Guardian phone">
              <input type="tel" value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} placeholder="9876543210" className={inputCls} />
            </FieldLabel>
          </div>
          <FieldLabel label="Batch">
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={inputCls}>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </FieldLabel>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={`${t.students.siblingGroup} (${t.common.optional})`}>
              <input value={siblingGroupId} onChange={(e) => setSiblingGroupId(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={`${t.students.scholarship} (${t.common.optional})`}>
              <input type="number" min="0" max="100" value={scholarshipPct} onChange={(e) => setScholarshipPct(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} />
              <span>{t.students.consentGiven}</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isTrial} onChange={(e) => setIsTrial(e.target.checked)} />
              <span>{t.students.trial}</span>
            </label>
          </div>
          <FieldLabel label={t.students.privateNotes}>
            <textarea rows={2} value={privateNotes} onChange={(e) => setPrivateNotes(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setAddOpen(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={handleAddStudent}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>

      {/* Exit Settlement Modal */}
      <Modal open={Boolean(exitStudent)} onClose={() => setExitStudent(null)} title={t.fees.exitSettlement}>
        {exitStudent && (() => {
          const bal = computeStudentBalancePaise(state.ledger, exitStudent.id);
          return (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#f4f8f5] p-3 text-sm border border-[#d6e0da]">
                <div><strong>{exitStudent.nameEn}</strong></div>
                <div>Closing balance: <strong className="tabular-nums">{formatINR(bal)}</strong> ({bal > 0 ? 'Pending dues' : bal < 0 ? 'Unused advance' : 'Clear'})</div>
              </div>
              <FieldLabel label="Tutor decision">
                <select value={exitDecision} onChange={(e) => setExitDecision(e.target.value as typeof exitDecision)} className={inputCls}>
                  <option value="settled_zero">Settled / cleared</option>
                  <option value="collect_dues">Collect remaining dues separately</option>
                  <option value="waive_dues">Waive remaining dues (writes waiver entry)</option>
                  <option value="refund_advance">Refund unused advance (writes refund entry)</option>
                </select>
              </FieldLabel>
              <FieldLabel label={t.common.reason}>
                <input value={exitNote} onChange={(e) => setExitNote(e.target.value)} className={inputCls} />
              </FieldLabel>
              <div className="flex justify-end gap-2">
                <SecondaryButton onClick={() => setExitStudent(null)}>{t.common.cancel}</SecondaryButton>
                <PrimaryButton onClick={confirmExitSettlement}>{t.common.confirm}</PrimaryButton>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* CSV Import Modal */}
      <Modal open={csvOpen} onClose={() => setCsvOpen(false)} title={t.students.importCsv}>
        <div className="space-y-3">
          <p className="text-xs text-[#4b5a53]">
            Format: NameEN,NameTA,Class,Board,School,AgeBand,GuardianName,GuardianPhone,Batch
          </p>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Meera Nair,மீரா நாயர்,Class 10,CBSE,Demo School,15-17,Nair,9876543210,Class 10 Maths – Evening"
            className={inputCls}
          />
          <SecondaryButton onClick={() => setCsvRows(parseStudentsCsv(csvText, state.batches))}>
            Validate & Preview
          </SecondaryButton>
          {csvRows.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {csvRows.map((r) => (
                <div key={r.rowNumber} className="rounded-xl border border-[#d6e0da] bg-white p-2 text-xs">
                  <div className="font-semibold">Row {r.rowNumber}: {r.nameEn} ({r.nameTa})</div>
                  {r.errors.map((e, i) => <div key={i} className="text-[#991b1b]">{e}</div>)}
                </div>
              ))}
              <PrimaryButton
                onClick={() => {
                  const created = commitCsvImportRows(csvRows);
                  setState((prev) => ({ ...prev, students: [...created, ...prev.students] }));
                  setCsvOpen(false);
                  setCsvRows([]);
                  setCsvText('');
                  showToast(`Imported ${created.length} student(s). Please record parent consent manually.`);
                }}
              >
                Import Valid Rows
              </PrimaryButton>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
