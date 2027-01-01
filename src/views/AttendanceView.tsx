import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, History, MessageCircle, Mic, Save, Scale } from 'lucide-react';
import { Badge, Card, FieldLabel, Modal, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import { createLedgerEntry } from '../modules/ledger';
import {
  buildWhatsAppLink,
  checkReminderPolicy,
  createSendLogEntry,
  renderTemplate,
} from '../modules/reminders';
import { createAuditEntry, hasPermission, visibleBatchesForStaff } from '../modules/security';
import { createVoiceAdapter, matchesTamilName } from '../modules/tamil';
import type { AttendanceRecord, AttendanceStatus, MissedClassDecisionType } from '../types/domain';
import { formatDateReadable, rupeesToPaise, todayISO } from '../utils/format';
import { createId } from '../utils/id';

const STATUS_CYCLE: AttendanceStatus[] = ['present', 'absent', 'late', 'excused'];

export function AttendanceView({
  initialBatchId,
  initialDate,
}: {
  initialBatchId?: string;
  initialDate?: string;
}) {
  const { state, setState, t, locale, activeStaff, showToast, isOnline } = useApp();
  const batches = useMemo(
    () => visibleBatchesForStaff(state.batches, activeStaff),
    [state.batches, activeStaff],
  );
  const [batchId, setBatchId] = useState(initialBatchId ?? batches[0]?.id ?? '');
  const [date, setDate] = useState(initialDate ?? todayISO());

  useEffect(() => {
    if (initialBatchId) setBatchId(initialBatchId);
  }, [initialBatchId]);
  useEffect(() => {
    if (initialDate) setDate(initialDate);
  }, [initialDate]);

  const currentBatch = batches.find((b) => b.id === batchId) ?? batches[0];
  const sessionId = currentBatch ? `${currentBatch.id}__${date}__${currentBatch.weeklySlots[0]?.startTime ?? '17:30'}` : '';

  const enrolledStudents = useMemo(() => {
    if (!currentBatch) return [];
    return state.students.filter(
      (s) => !s.deletedAt && s.status === 'active' && s.batchIds.includes(currentBatch.id),
    );
  }, [state.students, currentBatch]);

  // Local draft defaults EVERY student to Present for instant counter speed
  const [draft, setDraft] = useState<Record<string, AttendanceStatus>>({});
  const [diaryTopics, setDiaryTopics] = useState('');
  const [diaryHomework, setDiaryHomework] = useState('');
  const [diaryCatchup, setDiaryCatchup] = useState('');
  const [diaryLink, setDiaryLink] = useState('');
  const [showLog, setShowLog] = useState(false);

  // Voice draft modal (ALWAYS confirms before changing attendance)
  const [voiceDraftText, setVoiceDraftText] = useState<string | null>(null);
  const [voiceListening, setVoiceListening] = useState(false);

  // Missed-class manual policy modal
  const [policyStudentId, setPolicyStudentId] = useState<string | null>(null);
  const [policyDecision, setPolicyDecision] = useState<MissedClassDecisionType>('makeup');
  const [policyCreditRupees, setPolicyCreditRupees] = useState('150');
  const [policyReason, setPolicyReason] = useState('');

  useEffect(() => {
    if (!currentBatch) return;
    const nextDraft: Record<string, AttendanceStatus> = {};
    for (const s of enrolledStudents) {
      const existing = state.attendance.find(
        (a) => a.batchId === currentBatch.id && a.date === date && a.studentId === s.id,
      );
      nextDraft[s.id] = existing?.status ?? 'present';
    }
    setDraft(nextDraft);

    const existingDiary = state.diaryEntries.find(
      (d) => d.batchId === currentBatch.id && d.date === date,
    );
    setDiaryTopics(existingDiary?.topicsCovered ?? '');
    setDiaryHomework(existingDiary?.homeworkGiven ?? '');
    setDiaryCatchup(existingDiary?.catchupNote ?? '');
    setDiaryLink(existingDiary?.materialLinks[0]?.url ?? '');
  }, [currentBatch?.id, date, enrolledStudents.length]);

  const canEdit = currentBatch ? hasPermission(activeStaff, 'edit_attendance', currentBatch.id) : false;

  const cycleStatus = (studentId: string) => {
    if (!canEdit) {
      showToast('Read-only role for this batch.');
      return;
    }
    setDraft((prev) => {
      const cur = prev[studentId] ?? 'present';
      const idx = STATUS_CYCLE.indexOf(cur);
      const next = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
      return { ...prev, [studentId]: next };
    });
  };

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    for (const s of enrolledStudents) {
      const st = draft[s.id] ?? 'present';
      if (st === 'present') present += 1;
      else if (st === 'absent') absent += 1;
      else if (st === 'late') late += 1;
      else excused += 1;
    }
    return { present, absent, late, excused };
  }, [enrolledStudents, draft]);

  const saveAttendance = () => {
    if (!currentBatch || !canEdit) return;
    const now = new Date().toISOString();

    setState((prev) => {
      const nextAttendance = [...prev.attendance];
      const nextLog = [...prev.editLog];

      for (const s of enrolledStudents) {
        const newStatus = draft[s.id] ?? 'present';
        const existingIdx = nextAttendance.findIndex(
          (a) => a.batchId === currentBatch.id && a.date === date && a.studentId === s.id,
        );
        if (existingIdx >= 0) {
          const existing = nextAttendance[existingIdx];
          if (existing.status !== newStatus) {
            nextLog.unshift(
              createAuditEntry({
                entityType: 'attendance',
                entityId: existing.id,
                field: `${s.nameEn} (${date})`,
                previousValue: existing.status,
                newValue: newStatus,
                editedBy: activeStaff.name,
              }),
            );
            nextAttendance[existingIdx] = {
              ...existing,
              status: newStatus,
              updatedAt: now,
              updatedBy: activeStaff.name,
            };
          }
        } else {
          const rec: AttendanceRecord = {
            id: `att_${sessionId}__${s.id}`,
            sessionId,
            batchId: currentBatch.id,
            studentId: s.id,
            date,
            status: newStatus,
            updatedAt: now,
            updatedBy: activeStaff.name,
          };
          nextAttendance.push(rec);
        }
      }

      // Save class diary if entered
      let nextDiary = [...prev.diaryEntries];
      if (diaryTopics.trim() || diaryHomework.trim() || diaryCatchup.trim()) {
        const existingDiaryIdx = nextDiary.findIndex(
          (d) => d.batchId === currentBatch.id && d.date === date,
        );
        const entry = {
          id: existingDiaryIdx >= 0 ? nextDiary[existingDiaryIdx].id : createId('dia'),
          sessionId,
          batchId: currentBatch.id,
          date,
          topicsCovered: diaryTopics.trim(),
          homeworkGiven: diaryHomework.trim(),
          catchupNote: diaryCatchup.trim() || undefined,
          materialLinks: diaryLink.trim() ? [{ label: 'Study Material', url: diaryLink.trim() }] : [],
          updatedAt: now,
          updatedBy: activeStaff.name,
        };
        if (existingDiaryIdx >= 0) nextDiary[existingDiaryIdx] = entry;
        else nextDiary.unshift(entry);
      }

      return { ...prev, attendance: nextAttendance, editLog: nextLog, diaryEntries: nextDiary };
    });

    showToast(t.attendance.savedNotice);
  };

  const triggerVoiceEntry = async () => {
    setVoiceListening(true);
    try {
      const adapter = createVoiceAdapter(state.settings.voiceProvider, {
        bhashiniEndpoint: state.settings.bhashiniEndpoint,
        sarvamEndpoint: state.settings.sarvamEndpoint,
      });
      const result = await adapter.transcribe({ lang: locale === 'ta' ? 'ta-IN' : 'en-IN' });
      if (!result.transcript && result.note) {
        showToast(result.note);
        setVoiceDraftText('');
      } else {
        setVoiceDraftText(result.transcript);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Voice entry unavailable.');
    } finally {
      setVoiceListening(false);
    }
  };

  const confirmVoiceDraft = () => {
    if (!voiceDraftText?.trim()) {
      setVoiceDraftText(null);
      return;
    }
    const tokens = voiceDraftText
      .split(/[,;\n]+|\band\b|\bமற்றும்\b/i)
      .map((s) => s.trim())
      .filter(Boolean);
    let matchedCount = 0;
    setDraft((prev) => {
      const next = { ...prev };
      for (const tok of tokens) {
        const cleaned = tok.replace(/\b(absent|varavillai|a)\b/gi, '').trim();
        const found = enrolledStudents.find((s) => matchesTamilName(cleaned, s.nameEn, s.nameTa));
        if (found) {
          next[found.id] = 'absent';
          matchedCount += 1;
        }
      }
      return next;
    });
    showToast(
      matchedCount > 0
        ? `Marked ${matchedCount} student(s) absent in draft. Tap Save to confirm.`
        : 'No matching student name found in transcript.',
    );
    setVoiceDraftText(null);
  };

  const sendAbsenceWhatsApp = (studentId: string) => {
    const stu = enrolledStudents.find((s) => s.id === studentId);
    const guardian = stu?.guardians[0];
    if (!stu || !guardian || !currentBatch) return;
    const check = checkReminderPolicy({
      log: state.messageLog,
      guardianId: guardian.id,
      quietHoursStart: state.settings.quietHoursStart,
      quietHoursEnd: state.settings.quietHoursEnd,
      maxPerDay: state.settings.maxMessagesPerParentPerDay,
    });
    if (!check.allowed) {
      showToast(check.reason ?? 'Blocked by quiet hours or daily cap.');
      return;
    }
    const tpl = state.messageTemplates.find((m) => m.key === 'absence');
    if (!tpl) return;
    const text = renderTemplate(tpl, locale, {
      student: locale === 'ta' ? stu.nameTa : stu.nameEn,
      batch: locale === 'ta' ? currentBatch.nameTa : currentBatch.name,
      date: formatDateReadable(date, locale),
      centre: locale === 'ta' ? state.settings.centreNameTa : state.settings.centreName,
    });
    setState((prev) => ({
      ...prev,
      messageLog: [
        ...prev.messageLog,
        createSendLogEntry({
          studentId: stu.id,
          guardianId: guardian.id,
          templateKey: 'absence',
          channel: 'whatsapp',
          sentBy: activeStaff.name,
        }),
      ],
    }));
    window.open(buildWhatsAppLink(guardian.phone, text), '_blank', 'noopener,noreferrer');
  };

  const saveMissedClassPolicy = () => {
    if (!policyStudentId || !currentBatch || !policyReason.trim()) {
      showToast('Please enter a reason for this decision.');
      return;
    }
    const creditPaise = policyDecision === 'credit_next_month' ? rupeesToPaise(policyCreditRupees) : 0;
    setState((prev) => {
      const nextLedger = [...prev.ledger];
      let ledgerEntryId: string | undefined;
      if (policyDecision === 'credit_next_month' && creditPaise > 0) {
        const entry = createLedgerEntry({
          studentId: policyStudentId,
          batchId: currentBatch.id,
          type: 'credit',
          amountPaise: creditPaise,
          effectiveDate: date,
          reason: `Missed class credit (${date}): ${policyReason.trim()}`,
          createdBy: activeStaff.name,
        });
        ledgerEntryId = entry.id;
        nextLedger.push(entry);
      }
      return {
        ...prev,
        ledger: nextLedger,
        missedClassDecisions: [
          {
            id: createId('mcd'),
            studentId: policyStudentId,
            batchId: currentBatch.id,
            sessionId,
            date,
            decision: policyDecision,
            creditPaise: creditPaise || undefined,
            ledgerEntryId,
            reason: policyReason.trim(),
            decidedBy: activeStaff.name,
            decidedAt: new Date().toISOString(),
          },
          ...prev.missedClassDecisions,
        ],
        editLog: [
          createAuditEntry({
            entityType: 'missed_class_decision',
            entityId: policyStudentId,
            field: date,
            previousValue: 'undecided',
            newValue: `${policyDecision}${creditPaise ? ` (₹${creditPaise / 100})` : ''}`,
            reason: policyReason.trim(),
            editedBy: activeStaff.name,
          }),
          ...prev.editLog,
        ],
      };
    });
    setPolicyStudentId(null);
    setPolicyReason('');
    showToast('Missed-class decision recorded.');
  };

  const statusTone = (status: AttendanceStatus) => {
    if (status === 'present') return 'border-[#b9d6c6] bg-[#f1f8f4] text-[#1b4332]';
    if (status === 'absent') return 'border-[#f1b4b4] bg-[#fef2f2] text-[#991b1b]';
    if (status === 'late') return 'border-[#f3d192] bg-[#fffbeb] text-[#92400e]';
    return 'border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]';
  };

  const attendanceLogs = state.editLog.filter((l) => l.entityType === 'attendance');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#1a221e]">{t.attendance.title}</h1>
          <p className="text-xs text-[#4b5a53]">{t.attendance.allPresentDefault}</p>
        </div>
        <Badge tone={isOnline ? 'green' : 'amber'}>{isOnline ? 'Saved locally' : 'Offline'}</Badge>
      </div>

      {/* Batch & date selector */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <select
          aria-label="Batch"
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          className={inputCls}
        >
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {locale === 'ta' ? b.nameTa : b.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={inputCls}
        />
      </div>

      {/* Summary pills + Voice + Save */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ddd6c7] bg-white p-3">
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <Badge tone="green">{t.common.present}: {counts.present}</Badge>
          <Badge tone="red">{t.common.absent}: {counts.absent}</Badge>
          <Badge tone="amber">{t.common.late}: {counts.late}</Badge>
          <Badge tone="blue">{t.common.excused}: {counts.excused}</Badge>
        </div>
        <div className="flex gap-2">
          <SecondaryButton onClick={triggerVoiceEntry} disabled={voiceListening || !canEdit} title={t.attendance.voiceTapHint}>
            <Mic className="h-4 w-4" />
            <span>{voiceListening ? '...' : state.settings.voiceProvider.toUpperCase()}</span>
          </SecondaryButton>
          <PrimaryButton onClick={saveAttendance} disabled={!canEdit}>
            <Save className="h-4 w-4" />
            <span>{t.attendance.saveAttendance}</span>
          </PrimaryButton>
        </div>
      </div>

      {/* Fast tap student list */}
      <div className="space-y-2">
        <p className="text-xs text-[#4b5a53]">{t.attendance.tapHint}</p>
        {enrolledStudents.map((stu) => {
          const st = draft[stu.id] ?? 'present';
          return (
            <div
              key={stu.id}
              className={`flex items-center justify-between gap-2 rounded-2xl border p-2 transition ${statusTone(st)}`}
            >
              <button
                type="button"
                onClick={() => cycleStatus(stu.id)}
                className="tap-target flex flex-1 items-center gap-3 rounded-xl px-2 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-semibold">
                    {locale === 'ta' ? stu.nameTa : stu.nameEn}
                  </div>
                  <div className="truncate text-xs opacity-80">
                    {locale === 'ta' ? stu.nameEn : stu.nameTa}
                  </div>
                </div>
                <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-bold uppercase tracking-wide">
                  {t.common[st]}
                </span>
              </button>

              {(st === 'absent' || st === 'excused') && (
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => sendAbsenceWhatsApp(stu.id)}
                    aria-label="Send absence message"
                    className="tap-target flex h-11 w-11 items-center justify-center rounded-xl bg-white text-[#1b4332] shadow-sm"
                  >
                    <MessageCircle className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPolicyStudentId(stu.id);
                      setPolicyDecision('makeup');
                      setPolicyReason('');
                    }}
                    aria-label="Missed class policy decision"
                    className="tap-target flex h-11 w-11 items-center justify-center rounded-xl bg-white text-[#b45309] shadow-sm"
                  >
                    <Scale className="h-5 w-5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Class Diary & Catch-up Notes */}
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-[#1b4332]" />
          <h2 className="text-base font-bold">{t.attendance.diaryTitle}</h2>
        </div>
        <FieldLabel label={t.attendance.topicsCovered}>
          <input value={diaryTopics} onChange={(e) => setDiaryTopics(e.target.value)} className={inputCls} />
        </FieldLabel>
        <FieldLabel label={t.attendance.homeworkGiven}>
          <input value={diaryHomework} onChange={(e) => setDiaryHomework(e.target.value)} className={inputCls} />
        </FieldLabel>
        <FieldLabel label={t.attendance.catchupNote}>
          <textarea value={diaryCatchup} onChange={(e) => setDiaryCatchup(e.target.value)} rows={2} className={inputCls} />
        </FieldLabel>
        <FieldLabel label={t.attendance.materialLink}>
          <input value={diaryLink} onChange={(e) => setDiaryLink(e.target.value)} placeholder="https://..." className={inputCls} />
        </FieldLabel>
        <PrimaryButton onClick={saveAttendance} disabled={!canEdit}>
          <CheckCircle2 className="h-4 w-4" />
          <span>{t.common.save}</span>
        </PrimaryButton>
      </Card>

      {/* Edit Log */}
      <Card>
        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <span className="flex items-center gap-2 font-bold text-[#1a221e]">
            <History className="h-5 w-5 text-[#4b5a53]" />
            {t.attendance.editLogTitle} ({attendanceLogs.length})
          </span>
          <span className="text-xs font-semibold text-[#1b4332]">{showLog ? 'Hide' : 'Show'}</span>
        </button>
        {showLog && (
          <div className="mt-3 space-y-2 text-xs">
            {attendanceLogs.length === 0 ? (
              <p className="text-[#4b5a53]">{t.attendance.noEdits}</p>
            ) : (
              attendanceLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="rounded-xl bg-[#faf8f4] p-2.5 border border-[#e5dfd2]">
                  <div className="font-semibold text-[#1a221e]">{log.field}</div>
                  <div className="text-[#4b5a53]">
                    {log.previousValue} → <span className="font-semibold">{log.newValue}</span> · {log.editedBy}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Voice Confirm Modal */}
      <Modal
        open={voiceDraftText !== null}
        onClose={() => setVoiceDraftText(null)}
        title={t.attendance.voiceTapHint}
      >
        <div className="space-y-3">
          <p className="text-xs text-[#4b5a53]">
            Review or edit the names to mark absent (comma-separated, Tamil or Tanglish). Nothing changes until you confirm.
          </p>
          <textarea
            rows={3}
            value={voiceDraftText ?? ''}
            onChange={(e) => setVoiceDraftText(e.target.value)}
            placeholder="e.g. Karthik, திவ்யா"
            className={inputCls}
          />
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setVoiceDraftText(null)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={confirmVoiceDraft}>{t.common.confirm}</PrimaryButton>
          </div>
        </div>
      </Modal>

      {/* Missed-class Manual Decision Modal */}
      <Modal
        open={Boolean(policyStudentId)}
        onClose={() => setPolicyStudentId(null)}
        title={t.attendance.missedPolicyTitle}
      >
        <div className="space-y-3">
          <p className="text-xs text-[#4b5a53]">
            No automatic discounts are ever applied for missed classes. Record your decision and reason below.
          </p>
          <FieldLabel label="Decision">
            <select
              value={policyDecision}
              onChange={(e) => setPolicyDecision(e.target.value as MissedClassDecisionType)}
              className={inputCls}
            >
              <option value="makeup">{t.attendance.makeup}</option>
              <option value="credit_next_month">{t.attendance.creditNextMonth}</option>
              <option value="nothing">{t.attendance.doNothing}</option>
            </select>
          </FieldLabel>
          {policyDecision === 'credit_next_month' && (
            <FieldLabel label="Credit amount (₹)">
              <input
                type="number"
                min="0"
                value={policyCreditRupees}
                onChange={(e) => setPolicyCreditRupees(e.target.value)}
                className={inputCls}
              />
            </FieldLabel>
          )}
          <FieldLabel label={t.common.reason}>
            <input
              value={policyReason}
              onChange={(e) => setPolicyReason(e.target.value)}
              placeholder="e.g. Medical leave informed by parent"
              className={inputCls}
            />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setPolicyStudentId(null)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={saveMissedClassPolicy}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
