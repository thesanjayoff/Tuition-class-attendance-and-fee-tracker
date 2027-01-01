import type {
  AttendanceRecord,
  Batch,
  FeePlan,
  FeePlanVersion,
  LedgerEntry,
  LedgerEntryType,
  PaymentMode,
  Student,
} from '../../types/domain';
import { assertIntegerPaise, daysAgoISO, todayISO } from '../../utils/format';
import { createId } from '../../utils/id';

/**
 * Reusable append-only integer-paise ledger module (khata-compatible).
 * Every correction creates a visible reversing entry; existing entries are never mutated or deleted.
 */

export function entrySignedDeltaPaise(entry: LedgerEntry, allEntriesById?: Map<string, LedgerEntry>): number {
  assertIntegerPaise(entry.amountPaise, `entry(${entry.id}).amountPaise`);
  switch (entry.type) {
    case 'charge':
      return entry.amountPaise; // Increases amount due
    case 'payment':
    case 'discount':
    case 'waiver':
    case 'credit':
      return -entry.amountPaise; // Decreases amount due (can go negative = advance credit)
    case 'refund':
      return entry.amountPaise; // Pays back advance / increases balance
    case 'reversal': {
      if (!entry.reversesEntryId || !allEntriesById) {
        return -entry.amountPaise;
      }
      const target = allEntriesById.get(entry.reversesEntryId);
      if (!target || target.type === 'reversal') {
        return -entry.amountPaise;
      }
      return -entrySignedDeltaPaise(target, allEntriesById);
    }
  }
}

export function computeStudentBalancePaise(entries: LedgerEntry[], studentId: string): number {
  const byId = new Map(entries.map((e) => [e.id, e]));
  let total = 0;
  for (const e of entries) {
    if (e.studentId !== studentId) continue;
    total += entrySignedDeltaPaise(e, byId);
  }
  return total;
}

export interface StatementLine {
  entry: LedgerEntry;
  deltaPaise: number;
  runningBalancePaise: number;
  isReversed: boolean;
}

export function buildStudentStatement(entries: LedgerEntry[], studentId: string): {
  lines: StatementLine[];
  totalChargesPaise: number;
  totalPaymentsPaise: number;
  totalDiscountsPaise: number;
  totalRefundsPaise: number;
  closingBalancePaise: number;
} {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const reversedIds = new Set(
    entries
      .filter((e) => e.studentId === studentId && e.type === 'reversal' && e.reversesEntryId)
      .map((e) => e.reversesEntryId as string),
  );

  const studentEntries = entries
    .filter((e) => e.studentId === studentId)
    .sort((a, b) =>
      a.effectiveDate === b.effectiveDate
        ? a.createdAt.localeCompare(b.createdAt)
        : a.effectiveDate.localeCompare(b.effectiveDate),
    );

  let running = 0;
  let totalChargesPaise = 0;
  let totalPaymentsPaise = 0;
  let totalDiscountsPaise = 0;
  let totalRefundsPaise = 0;

  const lines: StatementLine[] = studentEntries.map((entry) => {
    const deltaPaise = entrySignedDeltaPaise(entry, byId);
    running += deltaPaise;
    if (entry.type === 'charge') totalChargesPaise += entry.amountPaise;
    if (entry.type === 'payment') totalPaymentsPaise += entry.amountPaise;
    if (entry.type === 'discount' || entry.type === 'waiver' || entry.type === 'credit') {
      totalDiscountsPaise += entry.amountPaise;
    }
    if (entry.type === 'refund') totalRefundsPaise += entry.amountPaise;
    return {
      entry,
      deltaPaise,
      runningBalancePaise: running,
      isReversed: reversedIds.has(entry.id),
    };
  });

  return {
    lines,
    totalChargesPaise,
    totalPaymentsPaise,
    totalDiscountsPaise,
    totalRefundsPaise,
    closingBalancePaise: running,
  };
}

export function createLedgerEntry(input: {
  studentId: string;
  batchId?: string;
  type: LedgerEntryType;
  amountPaise: number;
  effectiveDate?: string;
  periodLabel?: string;
  feePlanVersionId?: string;
  mode?: PaymentMode;
  reference?: string;
  receiptNumber?: string;
  reversesEntryId?: string;
  reason: string;
  createdBy: string;
}): LedgerEntry {
  assertIntegerPaise(input.amountPaise, 'amountPaise');
  if (!input.reason.trim()) {
    throw new Error('A reason is required for every ledger entry.');
  }
  return {
    id: createId('led'),
    studentId: input.studentId,
    batchId: input.batchId,
    type: input.type,
    amountPaise: input.amountPaise,
    effectiveDate: input.effectiveDate ?? todayISO(),
    periodLabel: input.periodLabel,
    feePlanVersionId: input.feePlanVersionId,
    mode: input.mode,
    reference: input.reference?.trim() || undefined,
    receiptNumber: input.receiptNumber,
    reversesEntryId: input.reversesEntryId,
    reason: input.reason.trim(),
    createdAt: new Date().toISOString(),
    createdBy: input.createdBy,
  };
}

export function createReversalEntry(
  original: LedgerEntry,
  existingEntries: LedgerEntry[],
  reason: string,
  createdBy: string,
): LedgerEntry {
  if (original.type === 'reversal') {
    throw new Error('Cannot reverse a reversal entry directly.');
  }
  const alreadyReversed = existingEntries.some(
    (e) => e.type === 'reversal' && e.reversesEntryId === original.id,
  );
  if (alreadyReversed) {
    throw new Error('This ledger entry has already been reversed.');
  }
  return createLedgerEntry({
    studentId: original.studentId,
    batchId: original.batchId,
    type: 'reversal',
    amountPaise: original.amountPaise,
    effectiveDate: todayISO(),
    periodLabel: original.periodLabel,
    reversesEntryId: original.id,
    reason: reason.trim() || `Reversal of ${original.type} (${original.id})`,
    createdBy,
  });
}

export function nextReceiptNumber(entries: LedgerEntry[], prefix = 'PK'): string {
  const year = new Date().getFullYear();
  const count = entries.filter((e) => e.receiptNumber && e.receiptNumber.startsWith(`${prefix}-${year}-`)).length;
  return `${prefix}-${year}-${String(count + 1).padStart(4, '0')}`;
}

/**
 * Pick the fee plan version in force on `onDateISO`. Old charges keep the version in force then.
 */
export function resolveFeePlanVersion(plan: FeePlan, onDateISO: string): FeePlanVersion | undefined {
  const eligible = plan.versions
    .filter((v) => v.effectiveFrom <= onDateISO)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return eligible[0] ?? [...plan.versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
}

export interface ProposedCharge {
  key: string;
  studentId: string;
  studentName: string;
  batchId: string;
  batchName: string;
  periodLabel: string;
  feePlanVersionId: string;
  cadence: FeePlanVersion['cadence'];
  baseAmountPaise: number;
  discountPaise: number;
  discountReason?: string;
  finalAmountPaise: number;
  classesAttended?: number;
  alreadyPosted: boolean;
  include: boolean;
}

/**
 * Generate a reviewable draft of charges for a period (e.g. "2027-01" or "Term-1").
 * Never posts automatically: the tutor reviews each row and chooses which to post.
 */
export function previewPeriodCharges(params: {
  students: Student[];
  batches: Batch[];
  feePlans: FeePlan[];
  attendance: AttendanceRecord[];
  existingLedger: LedgerEntry[];
  periodLabel: string;
  asOfDateISO: string;
}): ProposedCharge[] {
  const { students, batches, feePlans, attendance, existingLedger, periodLabel, asOfDateISO } = params;
  const activeStudents = students.filter((s) => !s.deletedAt && s.status === 'active');
  const planMap = new Map(feePlans.map((p) => [p.id, p]));

  // Sibling rank map: oldest joinDate gets rank 0; subsequent siblings get sibling discount
  const siblingGroups = new Map<string, Student[]>();
  for (const s of activeStudents) {
    if (!s.siblingGroupId) continue;
    const list = siblingGroups.get(s.siblingGroupId) ?? [];
    list.push(s);
    siblingGroups.set(s.siblingGroupId, list);
  }
  const secondSiblingIds = new Set<string>();
  for (const list of siblingGroups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.joinDate.localeCompare(b.joinDate) || a.id.localeCompare(b.id));
    for (let i = 1; i < sorted.length; i += 1) secondSiblingIds.add(sorted[i].id);
  }

  const existingKeys = new Set(
    existingLedger
      .filter((e) => e.type === 'charge' && e.periodLabel === periodLabel && e.batchId)
      .filter(
        (e) => !existingLedger.some((rev) => rev.type === 'reversal' && rev.reversesEntryId === e.id),
      )
      .map((e) => `${e.studentId}__${e.batchId}__${periodLabel}`),
  );

  const proposals: ProposedCharge[] = [];
  for (const batch of batches) {
    if (batch.deletedAt || batch.status !== 'active') continue;
    const plan = planMap.get(batch.feePlanId);
    if (!plan) continue;
    const version = resolveFeePlanVersion(plan, asOfDateISO);
    if (!version) continue;

    for (const student of activeStudents) {
      if (!student.batchIds.includes(batch.id)) continue;

      let baseAmountPaise = version.amountPaise;
      let classesAttended: number | undefined;
      if (version.cadence === 'per_class') {
        classesAttended = attendance.filter(
          (a) =>
            a.batchId === batch.id &&
            a.studentId === student.id &&
            a.date.startsWith(periodLabel) &&
            (a.status === 'present' || a.status === 'late'),
        ).length;
        baseAmountPaise = version.amountPaise * classesAttended;
      }

      const reasons: string[] = [];
      let totalDiscountPct = 0;
      if (secondSiblingIds.has(student.id) && (version.siblingDiscountPercent ?? 0) > 0) {
        totalDiscountPct += version.siblingDiscountPercent ?? 0;
        reasons.push(`Sibling rule (${version.siblingDiscountPercent}%)`);
      }
      if ((student.scholarshipPercent ?? 0) > 0) {
        totalDiscountPct += student.scholarshipPercent ?? 0;
        reasons.push(
          student.scholarshipReason
            ? `Scholarship (${student.scholarshipPercent}%): ${student.scholarshipReason}`
            : `Scholarship (${student.scholarshipPercent}%)`,
        );
      }
      const cappedPct = Math.min(100, totalDiscountPct);
      const discountPaise = Math.round((baseAmountPaise * cappedPct) / 100);
      const finalAmountPaise = Math.max(0, baseAmountPaise - discountPaise);
      const key = `${student.id}__${batch.id}__${periodLabel}`;
      const alreadyPosted = existingKeys.has(key);

      proposals.push({
        key,
        studentId: student.id,
        studentName: student.nameEn,
        batchId: batch.id,
        batchName: batch.name,
        periodLabel,
        feePlanVersionId: version.versionId,
        cadence: version.cadence,
        baseAmountPaise,
        discountPaise,
        discountReason: reasons.length > 0 ? reasons.join(' + ') : undefined,
        finalAmountPaise,
        classesAttended,
        alreadyPosted,
        include: !alreadyPosted && baseAmountPaise > 0,
      });
    }
  }
  return proposals;
}

export interface DuesAgeingSummary {
  studentId: string;
  balancePaise: number;
  oldestUnpaidDate?: string;
  daysOverdue: number;
  bucket: 'current' | '0_30' | '31_60' | '60_plus';
}

export function computeDuesAgeing(
  entries: LedgerEntry[],
  studentId: string,
  refDateISO = todayISO(),
): DuesAgeingSummary {
  const balancePaise = computeStudentBalancePaise(entries, studentId);
  if (balancePaise <= 0) {
    return { studentId, balancePaise, daysOverdue: 0, bucket: 'current' };
  }
  const statement = buildStudentStatement(entries, studentId);
  const unpaidCharges = statement.lines.filter(
    (l) => l.entry.type === 'charge' && !l.isReversed,
  );
  // FIFO allocation of total credits/payments against earliest charges
  const totalCredits =
    statement.totalPaymentsPaise + statement.totalDiscountsPaise - statement.totalRefundsPaise;
  let remainingCredit = Math.max(0, totalCredits);
  let oldestUnpaidDate: string | undefined;
  for (const line of unpaidCharges) {
    if (remainingCredit >= line.entry.amountPaise) {
      remainingCredit -= line.entry.amountPaise;
    } else {
      oldestUnpaidDate = line.entry.effectiveDate;
      break;
    }
  }
  const daysOverdue = oldestUnpaidDate ? Math.max(0, daysAgoISO(oldestUnpaidDate, refDateISO)) : 0;
  let bucket: DuesAgeingSummary['bucket'] = '0_30';
  if (daysOverdue > 60) bucket = '60_plus';
  else if (daysOverdue > 30) bucket = '31_60';

  return { studentId, balancePaise, oldestUnpaidDate, daysOverdue, bucket };
}

/**
 * Build standard NPCI UPI deep link URI for tutor's own QR code.
 * The app NEVER processes or holds money; tutor manually confirms receipt.
 */
export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amountPaise?: number;
  note?: string;
}): string {
  const qp = new URLSearchParams();
  qp.set('pa', params.upiId.trim());
  qp.set('pn', params.payeeName.trim());
  qp.set('cu', 'INR');
  if (params.amountPaise && params.amountPaise > 0) {
    qp.set('am', (params.amountPaise / 100).toFixed(2));
  }
  if (params.note?.trim()) {
    qp.set('tn', params.note.trim().slice(0, 50));
  }
  return `upi://pay?${qp.toString()}`;
}
