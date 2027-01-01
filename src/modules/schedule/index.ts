import type { Batch, ClassSessionInstance, ScheduleException } from '../../types/domain';
import { addDaysISO } from '../../utils/format';

export interface ScheduleConflict {
  kind: 'tutor' | 'venue';
  date: string;
  sessionA: ClassSessionInstance;
  sessionB: ClassSessionInstance;
  message: string;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

/**
 * Expand recurring batches with centre-wide holidays, cancellations, rescheduled classes,
 * exam days, and make-up sessions across [fromDateISO, toDateISO] inclusive.
 */
export function expandSchedule(
  batches: Batch[],
  exceptions: ScheduleException[],
  fromDateISO: string,
  toDateISO: string,
): ClassSessionInstance[] {
  const sessions: ClassSessionInstance[] = [];
  const activeBatches = batches.filter((b) => !b.deletedAt && b.status === 'active');

  let cursor = fromDateISO;
  let guard = 0;
  while (cursor <= toDateISO && guard < 400) {
    guard += 1;
    const [y, m, d] = cursor.split('-').map(Number);
    const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

    const centreHoliday = exceptions.find(
      (ex) => !ex.batchId && ex.date === cursor && ex.type === 'holiday',
    );

    for (const batch of activeBatches) {
      const batchExceptions = exceptions.filter(
        (ex) => ex.batchId === batch.id && ex.date === cursor,
      );

      // Regular recurring slots
      for (const slot of batch.weeklySlots) {
        if (slot.dayOfWeek !== dayOfWeek) continue;

        const cancelEx = batchExceptions.find(
          (ex) => ex.type === 'cancelled' || ex.type === 'holiday',
        );
        const reschedEx = batchExceptions.find((ex) => ex.type === 'rescheduled');
        const examEx = batchExceptions.find((ex) => ex.type === 'exam');

        const startTime = reschedEx?.startTime ?? slot.startTime;
        const endTime = reschedEx?.endTime ?? slot.endTime;

        let status: ClassSessionInstance['status'] = 'scheduled';
        let exceptionReason: string | undefined;

        if (centreHoliday) {
          status = 'holiday';
          exceptionReason = centreHoliday.reason;
        } else if (cancelEx) {
          status = cancelEx.type === 'holiday' ? 'holiday' : 'cancelled';
          exceptionReason = cancelEx.reason;
        } else if (examEx) {
          status = 'exam';
          exceptionReason = examEx.reason;
        } else if (reschedEx) {
          exceptionReason = reschedEx.reason;
        }

        sessions.push({
          id: `${batch.id}__${cursor}__${startTime}`,
          batchId: batch.id,
          date: cursor,
          startTime,
          endTime,
          venue: batch.venue,
          tutorId: batch.tutorId,
          isMakeup: false,
          status,
          exceptionReason,
        });
      }

      // Extra make-up classes scheduled on this date
      const makeups = batchExceptions.filter((ex) => ex.type === 'makeup');
      for (const mu of makeups) {
        const startTime = mu.startTime ?? batch.weeklySlots[0]?.startTime ?? '17:00';
        const endTime = mu.endTime ?? batch.weeklySlots[0]?.endTime ?? '18:00';
        sessions.push({
          id: `${batch.id}__${cursor}__${startTime}__makeup`,
          batchId: batch.id,
          date: cursor,
          startTime,
          endTime,
          venue: batch.venue,
          tutorId: batch.tutorId,
          isMakeup: true,
          replacesDate: mu.replacesDate,
          status: 'scheduled',
          exceptionReason: mu.reason,
        });
      }
    }

    cursor = addDaysISO(cursor, 1);
  }

  return sessions.sort((a, b) =>
    a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date),
  );
}

/**
 * Detect overlapping tutor or physical room conflicts among non-cancelled sessions.
 */
export function detectScheduleConflicts(
  sessions: ClassSessionInstance[],
  batches: Batch[],
): ScheduleConflict[] {
  const batchMap = new Map(batches.map((b) => [b.id, b]));
  const active = sessions.filter((s) => s.status === 'scheduled' || s.status === 'exam');
  const byDate = new Map<string, ClassSessionInstance[]>();
  for (const s of active) {
    const list = byDate.get(s.date) ?? [];
    list.push(s);
    byDate.set(s.date, list);
  }

  const conflicts: ScheduleConflict[] = [];
  for (const [date, daySessions] of byDate.entries()) {
    for (let i = 0; i < daySessions.length; i += 1) {
      for (let j = i + 1; j < daySessions.length; j += 1) {
        const a = daySessions[i];
        const b = daySessions[j];
        if (!overlaps(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

        const batchA = batchMap.get(a.batchId);
        const batchB = batchMap.get(b.batchId);
        const nameA = batchA?.name ?? a.batchId;
        const nameB = batchB?.name ?? b.batchId;

        if (a.tutorId && a.tutorId === b.tutorId) {
          conflicts.push({
            kind: 'tutor',
            date,
            sessionA: a,
            sessionB: b,
            message: `Tutor overlap on ${date}: ${nameA} (${a.startTime}-${a.endTime}) & ${nameB} (${b.startTime}-${b.endTime})`,
          });
        }
        if (
          a.venue &&
          b.venue &&
          !batchA?.isOnline &&
          !batchB?.isOnline &&
          a.venue.trim().toLowerCase() === b.venue.trim().toLowerCase()
        ) {
          conflicts.push({
            kind: 'venue',
            date,
            sessionA: a,
            sessionB: b,
            message: `Room overlap on ${date} at "${a.venue}": ${nameA} & ${nameB}`,
          });
        }
      }
    }
  }
  return conflicts;
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function toIcsDateTime(dateISO: string, hhmm: string): string {
  const d = dateISO.replace(/-/g, '');
  const t = hhmm.replace(/:/g, '').padEnd(4, '0');
  return `${d}T${t}00`;
}

/**
 * Generate RFC 5545 iCalendar (.ics) feed for the tutor's phone calendar alerts.
 * Contains zero student personal data.
 */
export function buildIcalFeed(
  sessions: ClassSessionInstance[],
  batches: Batch[],
  calendarName: string,
): string {
  const batchMap = new Map(batches.map((b) => [b.id, b]));
  const dtstamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${escapeIcsText(calendarName)}//Schedule//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const s of sessions) {
    if (s.status === 'cancelled' || s.status === 'holiday') continue;
    const batch = batchMap.get(s.batchId);
    const summary = `${batch?.name ?? s.batchId}${s.isMakeup ? ' (Make-up)' : ''}`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(s.id)}@padippagam.local`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART:${toIcsDateTime(s.date, s.startTime)}`);
    lines.push(`DTEND:${toIcsDateTime(s.date, s.endTime)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (s.venue) lines.push(`LOCATION:${escapeIcsText(s.venue)}`);
    if (s.exceptionReason) lines.push(`DESCRIPTION:${escapeIcsText(s.exceptionReason)}`);
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT15M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(summary)} starts in 15 minutes`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
