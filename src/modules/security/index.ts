import type {
  AppState,
  AttendanceRecord,
  Batch,
  ClassDiaryEntry,
  FieldEditLog,
  LedgerEntry,
  ParentShareLink,
  Role,
  StaffMember,
  Student,
  StudentMark,
  TestAssessment,
} from '../../types/domain';
import { computeStudentBalancePaise } from '../ledger';
import { createHighEntropyToken, createId } from '../../utils/id';
import { monthsBetweenISO, todayISO } from '../../utils/format';

export type PermissionAction =
  | 'manage_settings'
  | 'manage_staff'
  | 'manage_students'
  | 'edit_attendance'
  | 'edit_marks'
  | 'write_ledger'
  | 'view_ledger'
  | 'export_data'
  | 'run_retention';

/**
 * Role-based access control matrix:
 * - owner: full access across all batches
 * - co_tutor: students/attendance/marks/diary for assigned batches only; no ledger write or retention
 * - accountant: read-only ledger & exports; no student edits, attendance, or marks
 */
export function hasPermission(staff: StaffMember, action: PermissionAction, batchId?: string): boolean {
  const role: Role = staff.role;
  if (role === 'owner') return true;
  if (role === 'accountant') {
    return action === 'view_ledger' || action === 'export_data';
  }
  // co_tutor
  if (action === 'edit_attendance' || action === 'edit_marks' || action === 'manage_students') {
    if (!batchId) return true;
    return staff.assignedBatchIds.includes(batchId);
  }
  return false;
}

export function visibleBatchesForStaff(batches: Batch[], staff: StaffMember): Batch[] {
  if (staff.role === 'owner' || staff.role === 'accountant') return batches.filter((b) => !b.deletedAt);
  return batches.filter((b) => !b.deletedAt && staff.assignedBatchIds.includes(b.id));
}

export function visibleStudentsForStaff(students: Student[], staff: StaffMember): Student[] {
  if (staff.role === 'owner' || staff.role === 'accountant') return students.filter((s) => !s.deletedAt);
  return students.filter(
    (s) => !s.deletedAt && s.batchIds.some((bid) => staff.assignedBatchIds.includes(bid)),
  );
}

/**
 * Strict parent share link creation (192-bit token, expiring, revocable).
 */
export function createParentShareLink(params: {
  studentId: string;
  includeFees: boolean;
  expiryDays: number;
  tutorComment?: string;
  createdBy: string;
}): ParentShareLink {
  const now = new Date();
  const expires = new Date(now.getTime() + Math.max(1, params.expiryDays) * 86_400_000);
  return {
    id: createId('plink'),
    token: createHighEntropyToken(24),
    studentId: params.studentId,
    includeFees: params.includeFees,
    tutorComment: params.tutorComment?.trim() || undefined,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    createdBy: params.createdBy,
    viewCount: 0,
  };
}

export interface ScopedParentView {
  studentDisplayName: string;
  studentNameTa: string;
  classLevel: string;
  centreName: string;
  batchNames: string[];
  attendanceSummary: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    ratePercent: number;
  };
  recentAttendance: { date: string; status: AttendanceRecord['status']; catchupNote?: string; homework?: string }[];
  testMarks: { title: string; date: string; status: StudentMark['status']; marks?: number; totalMarks: number; comment?: string }[];
  homeworkStatus: { title: string; dueDate: string; status: string }[];
  feeBalancePaise?: number;
  tutorComment?: string;
  expiresAt: string;
}

/**
 * Project strictly ONE student's data for an unauthenticated parent link token.
 * Throws if token is invalid, expired, or revoked. NEVER includes other students' data,
 * other parents' contact details, phone numbers, or class rankings.
 */
export function resolveScopedParentView(
  state: AppState,
  token: string,
  nowISO = new Date().toISOString(),
): ScopedParentView | null {
  if (!token || token.length < 16) return null;
  const link = state.parentLinks.find((l) => l.token === token);
  if (!link) return null;
  if (link.revokedAt) return null;
  if (link.expiresAt < nowISO) return null;

  const student = state.students.find((s) => s.id === link.studentId && !s.deletedAt);
  if (!student) return null;

  const batchMap = new Map(state.batches.map((b) => [b.id, b]));
  const studentAttendance = state.attendance
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const present = studentAttendance.filter((a) => a.status === 'present').length;
  const absent = studentAttendance.filter((a) => a.status === 'absent').length;
  const late = studentAttendance.filter((a) => a.status === 'late').length;
  const excused = studentAttendance.filter((a) => a.status === 'excused').length;
  const total = present + absent + late;
  const ratePercent = total > 0 ? Math.round(((present + late) / total) * 100) : 100;

  const diaryBySession = new Map<string, ClassDiaryEntry>(
    state.diaryEntries.map((d) => [d.sessionId, d]),
  );

  const recentAttendance = studentAttendance.slice(0, 15).map((a) => {
    const diary = diaryBySession.get(a.sessionId);
    return {
      date: a.date,
      status: a.status,
      catchupNote: a.status === 'absent' || a.status === 'excused' ? diary?.catchupNote ?? diary?.topicsCovered : undefined,
      homework: a.status === 'absent' || a.status === 'excused' ? diary?.homeworkGiven : undefined,
    };
  });

  const testMap = new Map<string, TestAssessment>(state.tests.map((t) => [t.id, t]));
  const testMarks = state.marks
    .filter((m) => m.studentId === student.id)
    .map((m) => {
      const test = testMap.get(m.testId);
      if (!test) return null;
      return {
        title: test.title,
        date: test.date,
        status: m.status,
        marks: m.status === 'graded' ? m.marks : undefined,
        totalMarks: test.totalMarks,
        comment: m.comment,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.date.localeCompare(a.date));

  const homeworkStatus = state.homework
    .filter((hw) => student.batchIds.includes(hw.batchId))
    .map((hw) => {
      const sub = state.homeworkSubmissions.find(
        (s) => s.homeworkId === hw.id && s.studentId === student.id,
      );
      return {
        title: hw.title,
        dueDate: hw.dueDate,
        status: sub?.status ?? 'assigned',
      };
    })
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));

  const feeBalancePaise = link.includeFees
    ? computeStudentBalancePaise(state.ledger as LedgerEntry[], student.id)
    : undefined;

  return {
    studentDisplayName: student.nameEn,
    studentNameTa: student.nameTa,
    classLevel: student.classLevel,
    centreName: state.settings.centreName,
    batchNames: student.batchIds.map((bid) => batchMap.get(bid)?.name ?? bid),
    attendanceSummary: { present, absent, late, excused, ratePercent },
    recentAttendance,
    testMarks,
    homeworkStatus,
    feeBalancePaise,
    tutorComment: link.tutorComment,
    expiresAt: link.expiresAt,
  };
}

export interface RetentionCandidate {
  studentId: string;
  nameEn: string;
  leaveDate: string;
  monthsSinceExit: number;
}

export function findRetentionCandidates(
  students: Student[],
  retentionMonths: number,
  refDateISO = todayISO(),
): RetentionCandidate[] {
  return students
    .filter((s) => s.status === 'left' && s.leaveDate && !s.anonymised && !s.deletedAt)
    .map((s) => ({
      studentId: s.id,
      nameEn: s.nameEn,
      leaveDate: s.leaveDate as string,
      monthsSinceExit: monthsBetweenISO(s.leaveDate as string, refDateISO),
    }))
    .filter((c) => c.monthsSinceExit >= retentionMonths);
}

/**
 * Anonymise personal data of students past the retention period while preserving
 * aggregate attendance counts and integer-paise ledger integrity.
 */
export function anonymiseStudentRecord(student: Student, actor: string): {
  student: Student;
  audit: FieldEditLog;
} {
  const now = new Date().toISOString();
  const prevName = student.nameEn;
  const anonymised: Student = {
    ...student,
    nameEn: `Former Student (${student.id.slice(-4)})`,
    nameTa: `முன்னாள் மாணவர் (${student.id.slice(-4)})`,
    school: undefined,
    privateNotes: undefined,
    guardians: [],
    anonymised: true,
    updatedAt: now,
  };
  return {
    student: anonymised,
    audit: {
      id: createId('aud'),
      entityType: 'retention',
      entityId: student.id,
      field: 'anonymise',
      previousValue: prevName,
      newValue: anonymised.nameEn,
      reason: 'Data minimisation retention policy applied after student exit',
      editedBy: actor,
      editedAt: now,
    },
  };
}

export function createAuditEntry(input: Omit<FieldEditLog, 'id' | 'editedAt'>): FieldEditLog {
  return {
    ...input,
    id: createId('aud'),
    editedAt: new Date().toISOString(),
  };
}
