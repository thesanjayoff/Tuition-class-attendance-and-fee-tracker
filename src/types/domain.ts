export type Locale = 'en' | 'ta';

export type Role = 'owner' | 'co_tutor' | 'accountant';

export type StudentStatus = 'active' | 'paused' | 'left' | 'trial';

export type AgeBand = '6-8' | '9-11' | '12-14' | '15-17' | '18+';

export interface GuardianContact {
  id: string;
  name: string;
  relation: 'mother' | 'father' | 'guardian' | 'other';
  phone: string; // Digits only with optional country code (e.g. 919876543210)
  whatsappEnabled: boolean;
  consentGiven: boolean;
  consentDate?: string; // ISO date YYYY-MM-DD
  consentNote?: string;
}

export interface Student {
  id: string;
  nameEn: string;
  nameTa: string;
  classLevel: string; // e.g. "Class 10"
  board: string; // e.g. "TN State Board", "CBSE", "ICSE"
  school?: string; // optional
  ageBand?: AgeBand; // preferred over DOB for data minimisation
  guardians: GuardianContact[];
  batchIds: string[];
  joinDate: string; // YYYY-MM-DD
  leaveDate?: string; // YYYY-MM-DD
  status: StudentStatus;
  siblingGroupId?: string;
  scholarshipPercent?: number; // 0..100 editable per tutor policy
  scholarshipReason?: string;
  privateNotes?: string;
  trialConvertedDate?: string;
  anonymised?: boolean;
  deletedAt?: string;
  updatedAt: string;
}

export interface WeeklySlot {
  dayOfWeek: number; // 0=Sun..6=Sat
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
}

export type FeeCadence = 'monthly' | 'term' | 'course' | 'per_class';

export interface FeePlanVersion {
  versionId: string;
  planId: string;
  effectiveFrom: string; // YYYY-MM-DD
  cadence: FeeCadence;
  amountPaise: number; // integer paise
  dueDayOfMonth: number; // 1..28
  lateFeePaise?: number;
  lateGraceDays?: number;
  siblingDiscountPercent?: number; // applied to 2nd+ sibling when tutor reviews
  note?: string;
  createdAt: string;
  createdBy: string;
}

export interface FeePlan {
  id: string;
  name: string;
  nameTa?: string;
  versions: FeePlanVersion[];
}

export interface Batch {
  id: string;
  name: string;
  nameTa: string;
  subject: string;
  subjectTa: string;
  classLevel: string;
  weeklySlots: WeeklySlot[];
  venue: string; // room or online link
  isOnline: boolean;
  capacity: number;
  tutorId: string;
  tutorName: string;
  feePlanId: string;
  status: 'active' | 'archived';
  deletedAt?: string;
  updatedAt: string;
}

export type ScheduleExceptionType = 'holiday' | 'cancelled' | 'makeup' | 'rescheduled' | 'exam';

export interface ScheduleException {
  id: string;
  batchId?: string; // undefined = centre-wide holiday
  date: string; // YYYY-MM-DD
  type: ScheduleExceptionType;
  reason: string;
  startTime?: string; // HH:mm (for makeup/rescheduled)
  endTime?: string;   // HH:mm
  replacesDate?: string; // original missed class date
  createdAt: string;
  createdBy: string;
}

export interface ClassSessionInstance {
  id: string; // deterministic: `${batchId}__${date}__${startTime}`
  batchId: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  venue: string;
  tutorId: string;
  isMakeup: boolean;
  replacesDate?: string;
  status: 'scheduled' | 'cancelled' | 'holiday' | 'exam';
  exceptionReason?: string;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  batchId: string;
  studentId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note?: string;
  makeupSessionId?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface FieldEditLog {
  id: string;
  entityType: 'attendance' | 'mark' | 'student' | 'batch' | 'ledger' | 'homework' | 'retention' | 'export' | 'missed_class_decision';
  entityId: string;
  field: string;
  previousValue: string;
  newValue: string;
  reason?: string;
  editedBy: string;
  editedAt: string;
}

export interface ClassDiaryEntry {
  id: string;
  sessionId: string;
  batchId: string;
  date: string; // YYYY-MM-DD
  topicsCovered: string;
  homeworkGiven: string;
  catchupNote?: string;
  materialLinks: { label: string; url: string }[];
  updatedAt: string;
  updatedBy: string;
}

export type LedgerEntryType =
  | 'charge'
  | 'payment'
  | 'discount'
  | 'waiver'
  | 'refund'
  | 'credit'
  | 'reversal';

export type PaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'cheque';

export interface LedgerEntry {
  id: string;
  studentId: string;
  batchId?: string;
  type: LedgerEntryType;
  /**
   * Always positive integer paise. Direction is determined by `type`:
   * - charge: increases amount due (+)
   * - payment, discount, waiver, credit: decreases amount due (-)
   * - refund: decreases advance / increases balance owed back (+)
   * - reversal: negates the entry referenced by `reversesEntryId`
   */
  amountPaise: number;
  effectiveDate: string; // YYYY-MM-DD
  periodLabel?: string; // e.g. "2026-12"
  feePlanVersionId?: string;
  mode?: PaymentMode;
  reference?: string;
  receiptNumber?: string;
  reversesEntryId?: string;
  reason: string;
  createdAt: string;
  createdBy: string;
}

export type MissedClassDecisionType = 'makeup' | 'credit_next_month' | 'nothing';

export interface MissedClassDecision {
  id: string;
  studentId: string;
  batchId: string;
  sessionId: string;
  date: string;
  decision: MissedClassDecisionType;
  creditPaise?: number;
  ledgerEntryId?: string;
  reason: string;
  decidedBy: string;
  decidedAt: string;
}

export interface ExitSettlement {
  id: string;
  studentId: string;
  leaveDate: string;
  balancePaise: number; // >0 due, <0 advance
  decision: 'refund_advance' | 'collect_dues' | 'waive_dues' | 'settled_zero';
  note: string;
  ledgerEntryId?: string;
  decidedBy: string;
  decidedAt: string;
}

export interface TestAssessment {
  id: string;
  batchId: string;
  title: string;
  date: string; // YYYY-MM-DD
  totalMarks: number;
  topics: string[]; // topic tags
  sections?: { id: string; label: string; topic: string; maxMarks: number }[];
  createdAt: string;
  createdBy: string;
}

export type MarkStatus = 'graded' | 'absent' | 'exempt';

export interface StudentMark {
  id: string;
  testId: string;
  studentId: string;
  status: MarkStatus;
  marks?: number;
  sectionMarks?: Record<string, number>;
  comment?: string;
  updatedAt: string;
  updatedBy: string;
}

export type HomeworkStatus = 'assigned' | 'done' | 'partial' | 'not_done';

export interface HomeworkItem {
  id: string;
  batchId: string;
  title: string;
  assignedDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  description?: string;
  createdAt: string;
  createdBy: string;
}

export interface HomeworkSubmission {
  id: string;
  homeworkId: string;
  studentId: string;
  status: HomeworkStatus;
  note?: string;
  updatedAt: string;
  updatedBy: string;
}

export type MessageTemplateKey =
  | 'absence'
  | 'fee_reminder'
  | 'class_cancelled'
  | 'class_rescheduled'
  | 'test_announcement'
  | 'progress_ready'
  | 'holiday_notice';

export interface MessageTemplate {
  key: MessageTemplateKey;
  labelEn: string;
  labelTa: string;
  bodyEn: string;
  bodyTa: string;
  updatedAt: string;
}

export interface MessageSendLog {
  id: string;
  studentId: string;
  guardianId: string;
  templateKey: MessageTemplateKey;
  channel: 'whatsapp' | 'sms';
  date: string; // YYYY-MM-DD
  sentAt: string; // ISO
  sentBy: string;
}

export interface ParentShareLink {
  id: string;
  token: string; // high-entropy random token (192-bit base64url)
  studentId: string;
  includeFees: boolean;
  tutorComment?: string;
  createdAt: string;
  expiresAt: string; // ISO
  revokedAt?: string;
  createdBy: string;
  viewCount: number;
  lastViewedAt?: string;
}

export interface NoticeBoardItem {
  id: string;
  batchId?: string; // undefined = centre-wide
  title: string;
  body: string;
  date: string;
  publicShareCode: string; // contains zero student PII
  createdAt: string;
  createdBy: string;
}

export interface ComplianceDocument {
  id: string;
  category: 'gst_note' | 'registration' | 'privacy_notice' | 'parent_consent' | 'other';
  title: string;
  reminderDate?: string;
  note: string;
  fileName?: string;
  fileDataUrl?: string; // local encrypted storage only
  createdAt: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: Role;
  assignedBatchIds: string[]; // used when role === 'co_tutor'
}

export interface CentreSettings {
  centreName: string;
  centreNameTa: string;
  tutorName: string;
  phone: string;
  address: string;
  upiId: string;
  upiPayeeName: string;
  receiptPrefix: string;
  retentionMonthsAfterExit: number;
  quietHoursStart: number; // 0..23
  quietHoursEnd: number;   // 0..23
  maxMessagesPerParentPerDay: number;
  locale: Locale;
  excludeFromCloudBackup: boolean;
  voiceProvider: 'offline' | 'bhashini' | 'sarvam';
  bhashiniEndpoint?: string;
  sarvamEndpoint?: string;
  aiAssistEnabled: boolean; // strictly off by default
  aiMode: 'local_only' | 'custom_endpoint';
  aiEndpoint?: string;
  lastBackupAt?: string;
  pinHash?: string;
  pinSalt?: string;
  pinIterations?: number;
  webauthnCredentialId?: string;
  syncServerUrl?: string;
  syncRoomId?: string;
  syncEnabled: boolean;
  lastSyncedAt?: string;
  activeStaffId: string;
}

export interface AppState {
  schemaVersion: number;
  settings: CentreSettings;
  staff: StaffMember[];
  students: Student[];
  batches: Batch[];
  feePlans: FeePlan[];
  scheduleExceptions: ScheduleException[];
  attendance: AttendanceRecord[];
  diaryEntries: ClassDiaryEntry[];
  ledger: LedgerEntry[];
  missedClassDecisions: MissedClassDecision[];
  exitSettlements: ExitSettlement[];
  tests: TestAssessment[];
  marks: StudentMark[];
  homework: HomeworkItem[];
  homeworkSubmissions: HomeworkSubmission[];
  messageTemplates: MessageTemplate[];
  messageLog: MessageSendLog[];
  parentLinks: ParentShareLink[];
  notices: NoticeBoardItem[];
  complianceDocs: ComplianceDocument[];
  editLog: FieldEditLog[];
  isDemoData: boolean;
}
