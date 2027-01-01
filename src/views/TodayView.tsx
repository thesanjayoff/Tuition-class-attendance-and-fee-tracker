import { CalendarCheck, IndianRupee, MessageCircle, Plus, Users, ClipboardList, AlertCircle } from 'lucide-react';
import { useMemo } from 'react';
import { Badge, Card, PrimaryButton, SecondaryButton } from '../components/ui';
import { useApp } from '../context/AppContext';
import { computeStudentBalancePaise } from '../modules/ledger';
import {
  buildWhatsAppLink,
  checkReminderPolicy,
  createSendLogEntry,
  renderTemplate,
} from '../modules/reminders';
import { expandSchedule } from '../modules/schedule';
import { visibleBatchesForStaff, visibleStudentsForStaff } from '../modules/security';
import { formatDateReadable, formatINR, todayISO } from '../utils/format';

export type NavTab = 'today' | 'attendance' | 'fees' | 'batches' | 'students' | 'tests' | 'more';

export function computeConsecutiveAbsences(
  studentId: string,
  attendance: { studentId: string; date: string; status: string }[],
): number {
  const rows = attendance
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => b.date.localeCompare(a.date));
  let streak = 0;
  for (const r of rows) {
    if (r.status === 'absent') streak += 1;
    else if (r.status === 'present' || r.status === 'late') break;
  }
  return streak;
}

export function TodayView({
  onNavigate,
  onOpenAttendance,
}: {
  onNavigate: (tab: NavTab) => void;
  onOpenAttendance: (batchId: string, date: string) => void;
}) {
  const { state, setState, t, locale, activeStaff, showToast } = useApp();
  const today = todayISO();

  const batches = useMemo(
    () => visibleBatchesForStaff(state.batches, activeStaff),
    [state.batches, activeStaff],
  );
  const students = useMemo(
    () => visibleStudentsForStaff(state.students, activeStaff),
    [state.students, activeStaff],
  );

  const todaySessions = useMemo(
    () => expandSchedule(batches, state.scheduleExceptions, today, today),
    [batches, state.scheduleExceptions, today],
  );

  const pendingAttendanceCount = todaySessions.filter(
    (s) =>
      s.status === 'scheduled' &&
      !state.attendance.some((a) => a.sessionId === s.id),
  ).length;

  const totalPendingFeesPaise = useMemo(() => {
    let sum = 0;
    for (const s of students) {
      if (s.deletedAt) continue;
      const bal = computeStudentBalancePaise(state.ledger, s.id);
      if (bal > 0) sum += bal;
    }
    return sum;
  }, [students, state.ledger]);

  const testsToEnter = useMemo(() => {
    return state.tests.filter((test) => {
      if (!batches.some((b) => b.id === test.batchId)) return false;
      const enrolled = students.filter(
        (s) => s.status === 'active' && s.batchIds.includes(test.batchId),
      );
      const graded = state.marks.filter((m) => m.testId === test.id);
      return graded.length < enrolled.length;
    }).length;
  }, [state.tests, state.marks, batches, students]);

  const followUps = useMemo(() => {
    return students
      .filter((s) => s.status === 'active')
      .map((s) => ({
        student: s,
        streak: computeConsecutiveAbsences(s.id, state.attendance),
      }))
      .filter((item) => item.streak >= 2)
      .sort((a, b) => b.streak - a.streak);
  }, [students, state.attendance]);

  const sendGentleCheckin = (studentId: string) => {
    const stu = state.students.find((s) => s.id === studentId);
    const guardian = stu?.guardians[0];
    if (!stu || !guardian) return;

    const check = checkReminderPolicy({
      log: state.messageLog,
      guardianId: guardian.id,
      quietHoursStart: state.settings.quietHoursStart,
      quietHoursEnd: state.settings.quietHoursEnd,
      maxPerDay: state.settings.maxMessagesPerParentPerDay,
    });
    if (!check.allowed) {
      showToast(check.reason ?? 'Message capped by policy.');
      return;
    }
    const tpl = state.messageTemplates.find((m) => m.key === 'absence');
    if (!tpl) return;
    const batch = state.batches.find((b) => stu.batchIds.includes(b.id));
    const text = renderTemplate(tpl, locale, {
      student: locale === 'ta' ? stu.nameTa : stu.nameEn,
      batch: locale === 'ta' ? batch?.nameTa ?? '' : batch?.name ?? '',
      date: formatDateReadable(today, locale),
      centre: locale === 'ta' ? state.settings.centreNameTa : state.settings.centreName,
    });
    const url = buildWhatsAppLink(guardian.phone, text);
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
    window.open(url, '_blank', 'noopener,noreferrer');
    showToast(locale === 'ta' ? 'வாட்ஸ்அப் செய்தி திறக்கப்பட்டது' : 'Opened WhatsApp message.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4b5a53]">
            {formatDateReadable(today, locale)}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#1a221e]">{t.today.title}</h1>
        </div>
        {state.isDemoData && <Badge tone="amber">{t.common.demoBadge}</Badge>}
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="rounded-2xl border border-[#cdd7d1] bg-white p-3 text-left transition hover:border-[#1b4332]"
        >
          <CalendarCheck className="mb-1 h-5 w-5 text-[#1b4332]" />
          <div className="tabular-nums text-2xl font-bold text-[#1a221e]">{pendingAttendanceCount}</div>
          <div className="text-[11px] font-medium text-[#4b5a53] leading-tight">{t.today.attendancePending}</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('fees')}
          className="rounded-2xl border border-[#cdd7d1] bg-white p-3 text-left transition hover:border-[#1b4332]"
        >
          <IndianRupee className="mb-1 h-5 w-5 text-[#b45309]" />
          <div className="tabular-nums text-lg font-bold text-[#1a221e] sm:text-xl">
            {formatINR(totalPendingFeesPaise)}
          </div>
          <div className="text-[11px] font-medium text-[#4b5a53] leading-tight">{t.today.feesDue}</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tests')}
          className="rounded-2xl border border-[#cdd7d1] bg-white p-3 text-left transition hover:border-[#1b4332]"
        >
          <ClipboardList className="mb-1 h-5 w-5 text-[#1e40af]" />
          <div className="tabular-nums text-2xl font-bold text-[#1a221e]">{testsToEnter}</div>
          <div className="text-[11px] font-medium text-[#4b5a53] leading-tight">{t.today.testsToEnter}</div>
        </button>
      </div>

      {/* Today's Classes */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#1a221e]">{t.today.classesToday}</h2>
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="text-xs font-semibold text-[#1b4332] hover:underline"
          >
            {t.nav.batches} →
          </button>
        </div>

        {todaySessions.length === 0 ? (
          <p className="py-4 text-sm text-[#4b5a53]">{t.today.noClassesToday}</p>
        ) : (
          <div className="space-y-2.5">
            {todaySessions.map((sess) => {
              const batch = batches.find((b) => b.id === sess.batchId);
              if (!batch) return null;
              const enrolled = students.filter(
                (s) => s.status === 'active' && s.batchIds.includes(batch.id),
              ).length;
              const done = state.attendance.some((a) => a.sessionId === sess.id);
              return (
                <div
                  key={sess.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d6e0da] bg-[#f4f8f5] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#1a221e]">
                        {locale === 'ta' ? batch.nameTa : batch.name}
                      </span>
                      {sess.isMakeup && <Badge tone="blue">{t.batches.makeup}</Badge>}
                      {sess.status !== 'scheduled' && <Badge tone="amber">{sess.status}</Badge>}
                    </div>
                    <p className="text-xs text-[#4b5a53]">
                      {sess.startTime}–{sess.endTime} · {batch.venue} · {enrolled} {t.today.studentsCount}
                    </p>
                  </div>
                  {sess.status === 'scheduled' && (
                    <PrimaryButton onClick={() => onOpenAttendance(batch.id, today)}>
                      {done ? t.today.completed : t.today.takeAttendance}
                    </PrimaryButton>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <PrimaryButton onClick={() => onNavigate('attendance')} className="justify-start px-4">
          <CalendarCheck className="h-5 w-5" />
          <span>{t.today.takeAttendance}</span>
        </PrimaryButton>
        <SecondaryButton onClick={() => onNavigate('fees')} className="justify-start px-4">
          <IndianRupee className="h-5 w-5" />
          <span>{t.today.recordPayment}</span>
        </SecondaryButton>
        <SecondaryButton onClick={() => onNavigate('students')} className="justify-start px-4">
          <Users className="h-5 w-5" />
          <span>{t.today.addStudent}</span>
        </SecondaryButton>
        <SecondaryButton onClick={() => onNavigate('tests')} className="justify-start px-4">
          <Plus className="h-5 w-5" />
          <span>{t.today.newTest}</span>
        </SecondaryButton>
      </div>

      {/* Gentle Follow-up List (2+ consecutive absences) */}
      <Card>
        <div className="mb-2 flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#b45309]" />
          <div>
            <h2 className="text-base font-bold text-[#1a221e]">{t.today.followUpTitle}</h2>
            <p className="text-xs text-[#4b5a53]">{t.today.followUpSubtitle}</p>
          </div>
        </div>
        {followUps.length === 0 ? (
          <p className="py-2 text-sm text-[#4b5a53]">{t.common.noResults}</p>
        ) : (
          <div className="mt-3 space-y-2">
            {followUps.map(({ student, streak }) => (
              <div
                key={student.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#f2e2be] bg-[#fffaf0] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#1a221e]">
                    {locale === 'ta' ? student.nameTa : student.nameEn}
                  </div>
                  <div className="text-xs text-[#92400e]">
                    {streak} {t.attendance.consecutiveAbsences}
                  </div>
                </div>
                <SecondaryButton onClick={() => sendGentleCheckin(student.id)} className="px-3">
                  <MessageCircle className="h-4 w-4 text-[#1b4332]" />
                  <span>{t.attendance.sendAbsenceMsg}</span>
                </SecondaryButton>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
