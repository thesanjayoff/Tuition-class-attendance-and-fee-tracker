import { APP_CONFIG } from '../config/app';
import { defaultMessageTemplates } from '../modules/reminders';
import { createParentShareLink } from '../modules/security';
import { expandSchedule } from '../modules/schedule';
import type {
  AppState,
  AttendanceRecord,
  Batch,
  ClassDiaryEntry,
  ExitSettlement,
  FeePlan,
  FieldEditLog,
  HomeworkItem,
  HomeworkSubmission,
  LedgerEntry,
  MissedClassDecision,
  NoticeBoardItem,
  ScheduleException,
  StaffMember,
  Student,
  StudentMark,
  TestAssessment,
} from '../types/domain';
import { addDaysISO, currentMonthLabel, todayISO } from '../utils/format';

// 45 strictly fictional Tamil Nadu student names (15 per batch)
const FICTIONAL_NAMES: Array<[string, string]> = [
  ['Karthik Sundaram', 'கார்த்திக் சுந்தரம்'],
  ['Divya Bharathi', 'திவ்யா பாரதி'],
  ['Arun Kumar', 'அருண் குமார்'],
  ['Priya Dharshini', 'பிரியா தர்ஷினி'],
  ['Vigneshwaran M', 'விக்னேஸ்வரன் மு'],
  ['Keerthana Devi', 'கீர்த்தனா தேவி'],
  ['Surya Prakash', 'சூர்யா பிரகாஷ்'],
  ['Anitha Raj', 'அனிதா ராஜ்'],
  ['Dinesh Babu', 'தினேஷ் பாபு'],
  ['Lavanya S', 'லாவண்யா செ'],
  ['Muthu Vel', 'முத்து வேல்'],
  ['Harini Priya', 'ஹரிணி பிரியா'],
  ['Sathish R', 'சதீஷ் ரா'],
  ['Nandhini K', 'நந்தினி க'],
  ['Praveen Kumar', 'பிரவீன் குமார்'],
  // Batch 2 (Class 12 Physics)
  ['Thamizh Selvan', 'தமிழ் செல்வன்'],
  ['Oviya Natarajan', 'ஓவியா நடராஜன்'],
  ['Manikandan P', 'மணிகண்டன் ப'],
  ['Deepika V', 'தீபிகா வே'],
  ['Gokul Nath', 'கோகுல் நாத்'],
  ['Revathi S', 'ரேவதி சு'],
  ['Siva Subramanian', 'சிவ சுப்பிரமணியன்'],
  ['Abinaya M', 'அபிநயா மு'],
  ['Balaji T', 'பாலாஜி த'],
  ['Shalini R', 'ஷாலினி ரா'],
  ['Yogesh K', 'யோகேஷ் கு'],
  ['Monika Devi', 'மோனிகா தேவி'],
  ['Harishankar S', 'ஹரிசங்கர் செ'],
  ['Pavithra N', 'பவித்ரா ந'],
  ['Naveen Raj', 'நவீன் ராஜ்'],
  // Batch 3 (Class 8 Science)
  ['Kavin Arasan', 'கவின் அரசன்'],
  ['Iniya Malar', 'இனியா மலர்'],
  ['Aadhi Nathan', 'ஆதி நாதன்'],
  ['Yazhini P', 'யாழினி ப'],
  ['Saran Kumar', 'சரண் குமார்'],
  ['Nila Venkat', 'நிலா வெங்கட்'],
  ['Rishi Ram', 'ரிஷி ராம்'],
  ['Kani Mozhi', 'கனிமொழி'],
  ['Darshan M', 'தர்ஷன் மு'],
  ['Vennila S', 'வெண்ணிலா ச'],
  ['Ezhil Arasan', 'எழில் அரசன்'],
  ['Thamaraikanni', 'தாமரைக்கண்ணி'],
  ['Pranav K', 'பிரணவ் க'],
  ['Kayal Vizhi', 'கயல் விழி'],
  ['Madhan Kumar', 'மதன் குமார்'],
];

const FICTIONAL_SCHOOLS = [
  'Govt. Higher Sec. School (Demo)',
  'Bharathi Vidyalaya (Demo)',
  'Kaveri Matric School (Demo)',
  'Thiruvalluvar Model School (Demo)',
];

/**
 * Deterministic fictional demo dataset so every screen works on first run with zero real data.
 * Contains: 3 batches, 45 fictional students, ~2 months of attendance, versioned fee plans,
 * partial payments, a scholarship, sibling discount, missed-class credit, a reversal, 2 tests,
 * homework, class diary entries, and 1 student who left with settlement.
 */
export function buildDemoState(): AppState {
  const today = todayISO();
  const thisMonth = currentMonthLabel(today);
  const prevMonth = currentMonthLabel(addDaysISO(today, -32));
  const twoMonthsAgo = addDaysISO(today, -60);
  const nowIso = new Date().toISOString();

  const staff: StaffMember[] = [
    { id: 'staff_owner', name: 'Meenakshi Sundaram (Owner)', role: 'owner', assignedBatchIds: [] },
    { id: 'staff_cotutor', name: 'Senthil Nathan (Co-tutor)', role: 'co_tutor', assignedBatchIds: ['batch_8sci'] },
    { id: 'staff_acc', name: 'Lakshmi (Read-only Accountant)', role: 'accountant', assignedBatchIds: [] },
  ];

  // Fictional example fees ONLY — never real market prices as facts
  const feePlans: FeePlan[] = [
    {
      id: 'plan_c10_monthly',
      name: 'Class 10 Monthly (Example)',
      nameTa: '10-ம் வகுப்பு மாதக் கட்டணம் (மாதிரி)',
      versions: [
        {
          versionId: 'plan_c10_v1',
          planId: 'plan_c10_monthly',
          effectiveFrom: '2025-06-01',
          cadence: 'monthly',
          amountPaise: 100000, // ₹1,000 example
          dueDayOfMonth: 10,
          siblingDiscountPercent: 10,
          note: 'Fictional prior-year demo rate',
          createdAt: twoMonthsAgo + 'T09:00:00Z',
          createdBy: 'Meenakshi Sundaram',
        },
        {
          versionId: 'plan_c10_v2',
          planId: 'plan_c10_monthly',
          effectiveFrom: prevMonth + '-01',
          cadence: 'monthly',
          amountPaise: 120000, // ₹1,200 example
          dueDayOfMonth: 10,
          siblingDiscountPercent: 10,
          note: 'Fictional current demo rate',
          createdAt: prevMonth + '-01T09:00:00Z',
          createdBy: 'Meenakshi Sundaram',
        },
      ],
    },
    {
      id: 'plan_c12_monthly',
      name: 'Class 12 Monthly (Example)',
      nameTa: '12-ம் வகுப்பு மாதக் கட்டணம் (மாதிரி)',
      versions: [
        {
          versionId: 'plan_c12_v1',
          planId: 'plan_c12_monthly',
          effectiveFrom: '2025-06-01',
          cadence: 'monthly',
          amountPaise: 180000, // ₹1,800 example
          dueDayOfMonth: 5,
          siblingDiscountPercent: 10,
          note: 'Fictional demo rate',
          createdAt: twoMonthsAgo + 'T09:00:00Z',
          createdBy: 'Meenakshi Sundaram',
        },
      ],
    },
    {
      id: 'plan_c8_perclass',
      name: 'Class 8 Per-Class (Example)',
      nameTa: '8-ம் வகுப்பு வகுப்பு-வாரி (மாதிரி)',
      versions: [
        {
          versionId: 'plan_c8_v1',
          planId: 'plan_c8_perclass',
          effectiveFrom: '2025-06-01',
          cadence: 'per_class',
          amountPaise: 20000, // ₹200/class example
          dueDayOfMonth: 15,
          siblingDiscountPercent: 15,
          note: 'Fictional per-class demo rate',
          createdAt: twoMonthsAgo + 'T09:00:00Z',
          createdBy: 'Meenakshi Sundaram',
        },
      ],
    },
  ];

  const batches: Batch[] = [
    {
      id: 'batch_10math',
      name: 'Class 10 Maths – Evening',
      nameTa: '10-ம் வகுப்பு கணிதம் – மாலை',
      subject: 'Mathematics',
      subjectTa: 'கணிதம்',
      classLevel: 'Class 10',
      weeklySlots: [
        { dayOfWeek: 1, startTime: '17:30', endTime: '19:00' },
        { dayOfWeek: 3, startTime: '17:30', endTime: '19:00' },
        { dayOfWeek: 5, startTime: '17:30', endTime: '19:00' },
      ],
      venue: 'Room A',
      isOnline: false,
      capacity: 18,
      tutorId: 'staff_owner',
      tutorName: 'Meenakshi Sundaram',
      feePlanId: 'plan_c10_monthly',
      status: 'active',
      updatedAt: nowIso,
    },
    {
      id: 'batch_12phy',
      name: 'Class 12 Physics – Morning',
      nameTa: '12-ம் வகுப்பு இயற்பியல் – காலை',
      subject: 'Physics',
      subjectTa: 'இயற்பியல்',
      classLevel: 'Class 12',
      weeklySlots: [
        { dayOfWeek: 2, startTime: '06:30', endTime: '08:00' },
        { dayOfWeek: 4, startTime: '06:30', endTime: '08:00' },
        { dayOfWeek: 6, startTime: '06:30', endTime: '08:00' },
      ],
      venue: 'Room A',
      isOnline: false,
      capacity: 16,
      tutorId: 'staff_owner',
      tutorName: 'Meenakshi Sundaram',
      feePlanId: 'plan_c12_monthly',
      status: 'active',
      updatedAt: nowIso,
    },
    {
      id: 'batch_8sci',
      name: 'Class 8 Science – Weekend',
      nameTa: '8-ம் வகுப்பு அறிவியல் – வார இறுதி',
      subject: 'Science',
      subjectTa: 'அறிவியல்',
      classLevel: 'Class 8',
      weeklySlots: [
        { dayOfWeek: 0, startTime: '10:00', endTime: '11:30' },
        { dayOfWeek: 6, startTime: '10:00', endTime: '11:30' },
      ],
      venue: 'Room B',
      isOnline: false,
      capacity: 20,
      tutorId: 'staff_cotutor',
      tutorName: 'Senthil Nathan',
      feePlanId: 'plan_c8_perclass',
      status: 'active',
      updatedAt: nowIso,
    },
  ];

  const students: Student[] = FICTIONAL_NAMES.map(([nameEn, nameTa], idx) => {
    const batchIdx = Math.floor(idx / 15);
    const batch = batches[batchIdx];
    const ageBand = batchIdx === 0 ? '15-17' : batchIdx === 1 ? '15-17' : '12-14';
    const isLeft = idx === 14; // Last student in Class 10 left
    const isTrial = idx === 44; // Last student in Class 8 is a trial
    const isScholarship = idx === 3; // Priya Dharshini has 25% scholarship
    const siblingGroupId = idx === 0 || idx === 30 ? 'fam_sundaram' : undefined;
    const phoneSuffix = String(1000 + idx).padStart(4, '0');

    return {
      id: `stu_${String(idx + 1).padStart(3, '0')}`,
      nameEn,
      nameTa,
      classLevel: batch.classLevel,
      board: batchIdx === 1 ? 'CBSE' : 'TN State Board',
      school: FICTIONAL_SCHOOLS[idx % FICTIONAL_SCHOOLS.length],
      ageBand,
      guardians: [
        {
          id: `grd_${String(idx + 1).padStart(3, '0')}`,
          name: `${nameEn.split(' ')[0]}'s Parent`,
          relation: idx % 2 === 0 ? 'mother' : 'father',
          phone: `91900000${phoneSuffix}`,
          whatsappEnabled: true,
          consentGiven: idx !== 44, // trial pending consent
          consentDate: idx !== 44 ? twoMonthsAgo : undefined,
        },
      ],
      batchIds: [batch.id],
      joinDate: idx === 30 ? addDaysISO(today, -35) : twoMonthsAgo,
      leaveDate: isLeft ? addDaysISO(today, -12) : undefined,
      status: isLeft ? 'left' : isTrial ? 'trial' : 'active',
      siblingGroupId,
      scholarshipPercent: isScholarship ? 25 : undefined,
      scholarshipReason: isScholarship ? 'Merit need-based concession (demo)' : undefined,
      privateNotes: isScholarship ? 'Tutor approved 25% fee waiver for this term.' : undefined,
      updatedAt: nowIso,
    };
  });

  const scheduleExceptions: ScheduleException[] = [
    {
      id: 'ex_holiday_1',
      date: addDaysISO(today, 9),
      type: 'holiday',
      reason: 'Regional Festival Holiday (Demo)',
      createdAt: nowIso,
      createdBy: 'Meenakshi Sundaram',
    },
    {
      id: 'ex_makeup_1',
      batchId: 'batch_10math',
      date: addDaysISO(today, 4),
      type: 'makeup',
      startTime: '10:00',
      endTime: '11:30',
      replacesDate: addDaysISO(today, -7),
      reason: 'Rain cancellation make-up',
      createdAt: nowIso,
      createdBy: 'Meenakshi Sundaram',
    },
  ];

  // Expand past 60 days up to yesterday to populate realistic 2-month attendance
  const pastSessions = expandSchedule(batches, scheduleExceptions, twoMonthsAgo, addDaysISO(today, -1));
  const attendance: AttendanceRecord[] = [];
  const diaryEntries: ClassDiaryEntry[] = [];

  const sampleTopics = [
    'Quadratic equations & factorisation',
    'Triangles similarity proofs',
    'Trigonometry identities practice',
    'Electrostatics & Gauss law',
    'Current electricity circuit problems',
    'Acids, bases & indicators lab recap',
    'Cell structure & microscopy',
  ];

  pastSessions.forEach((sess, sIdx) => {
    if (sess.status !== 'scheduled') return;
    const batchStudents = students.filter((st) => st.batchIds.includes(sess.batchId) && st.status !== 'trial');
    const isRecent = sIdx >= pastSessions.length - 12;

    batchStudents.forEach((st, stIdx) => {
      if (st.leaveDate && sess.date > st.leaveDate) return;
      let status: AttendanceRecord['status'] = 'present';
      // Ensure 3 realistic students have 2+ consecutive recent absences
      if (isRecent && (st.id === 'stu_002' || st.id === 'stu_019' || st.id === 'stu_034')) {
        status = 'absent';
      } else if ((sIdx * 7 + stIdx * 13) % 19 === 0) {
        status = 'absent';
      } else if ((sIdx * 5 + stIdx * 11) % 29 === 0) {
        status = 'late';
      }
      attendance.push({
        id: `att_${sess.id}__${st.id}`,
        sessionId: sess.id,
        batchId: sess.batchId,
        studentId: st.id,
        date: sess.date,
        status,
        updatedAt: sess.date + 'T19:30:00Z',
        updatedBy: 'Meenakshi Sundaram',
      });
    });

    if (sIdx >= pastSessions.length - 9) {
      diaryEntries.push({
        id: `dia_${sess.id}`,
        sessionId: sess.id,
        batchId: sess.batchId,
        date: sess.date,
        topicsCovered: sampleTopics[sIdx % sampleTopics.length],
        homeworkGiven: `Practice worksheet #${(sIdx % 6) + 1} (5 questions)`,
        catchupNote: 'Review worked examples 1–3 in your notebook before next class.',
        materialLinks: [],
        updatedAt: sess.date + 'T19:40:00Z',
        updatedBy: 'Meenakshi Sundaram',
      });
    }
  });

  // Ledger entries in integer paise
  const ledger: LedgerEntry[] = [];
  let receiptSeq = 1;
  for (const st of students) {
    if (st.status === 'trial') continue;
    const batch = batches.find((b) => st.batchIds.includes(b.id));
    if (!batch) continue;
    const plan = feePlans.find((p) => p.id === batch.feePlanId);
    if (!plan) continue;
    const version = plan.versions[plan.versions.length - 1];
    const monthlyPaise = version.cadence === 'per_class' ? version.amountPaise * 8 : version.amountPaise;

    // Previous month charge
    ledger.push({
      id: `led_chg_p_${st.id}`,
      studentId: st.id,
      batchId: batch.id,
      type: 'charge',
      amountPaise: monthlyPaise,
      effectiveDate: addDaysISO(today, -35),
      periodLabel: prevMonth,
      feePlanVersionId: version.versionId,
      reason: `${batch.name} fee (${prevMonth})`,
      createdAt: addDaysISO(today, -35) + 'T09:00:00Z',
      createdBy: 'Meenakshi Sundaram',
    });

    // Most paid previous month (except 4 students with older dues for ageing)
    const idxNum = Number(st.id.slice(-3));
    if (idxNum % 11 !== 0) {
      ledger.push({
        id: `led_pay_p_${st.id}`,
        studentId: st.id,
        batchId: batch.id,
        type: 'payment',
        amountPaise: monthlyPaise,
        effectiveDate: addDaysISO(today, -28),
        periodLabel: prevMonth,
        mode: idxNum % 2 === 0 ? 'upi' : 'cash',
        reference: idxNum % 2 === 0 ? `UPI-DEMO-${idxNum}` : undefined,
        receiptNumber: `PK-${today.slice(0, 4)}-${String(receiptSeq++).padStart(4, '0')}`,
        reason: `Fee received for ${prevMonth}`,
        createdAt: addDaysISO(today, -28) + 'T17:00:00Z',
        createdBy: 'Meenakshi Sundaram',
      });
    }

    // Current month charge (except left student)
    if (st.status === 'active') {
      ledger.push({
        id: `led_chg_c_${st.id}`,
        studentId: st.id,
        batchId: batch.id,
        type: 'charge',
        amountPaise: monthlyPaise,
        effectiveDate: `${thisMonth}-01`,
        periodLabel: thisMonth,
        feePlanVersionId: version.versionId,
        reason: `${batch.name} fee (${thisMonth})`,
        createdAt: `${thisMonth}-01T09:00:00Z`,
        createdBy: 'Meenakshi Sundaram',
      });

      // Partial payments & paid examples
      if (idxNum <= 10) {
        ledger.push({
          id: `led_pay_c_${st.id}`,
          studentId: st.id,
          batchId: batch.id,
          type: 'payment',
          amountPaise: idxNum === 2 ? Math.round(monthlyPaise / 2) : monthlyPaise,
          effectiveDate: addDaysISO(today, -3),
          periodLabel: thisMonth,
          mode: idxNum % 3 === 0 ? 'upi' : 'cash',
          receiptNumber: `PK-${today.slice(0, 4)}-${String(receiptSeq++).padStart(4, '0')}`,
          reason: idxNum === 2 ? `Part payment for ${thisMonth}` : `Fee received for ${thisMonth}`,
          createdAt: addDaysISO(today, -3) + 'T18:10:00Z',
          createdBy: 'Meenakshi Sundaram',
        });
      }
    }
  }

  // Scholarship waiver for Priya (stu_004)
  ledger.push({
    id: 'led_waiver_sch',
    studentId: 'stu_004',
    batchId: 'batch_10math',
    type: 'waiver',
    amountPaise: 30000, // ₹300
    effectiveDate: `${thisMonth}-02`,
    periodLabel: thisMonth,
    reason: 'Scholarship 25% waiver approved by tutor',
    createdAt: `${thisMonth}-02T10:00:00Z`,
    createdBy: 'Meenakshi Sundaram',
  });

  // Missed-class manual credit decision for Vigneshwaran (stu_005)
  const missedCreditEntry: LedgerEntry = {
    id: 'led_credit_missed',
    studentId: 'stu_005',
    batchId: 'batch_10math',
    type: 'credit',
    amountPaise: 15000, // ₹150
    effectiveDate: addDaysISO(today, -4),
    periodLabel: thisMonth,
    reason: 'Missed class credit (tutor decision: medical absence)',
    createdAt: addDaysISO(today, -4) + 'T19:00:00Z',
    createdBy: 'Meenakshi Sundaram',
  };
  ledger.push(missedCreditEntry);

  const missedClassDecisions: MissedClassDecision[] = [
    {
      id: 'mcd_demo_1',
      studentId: 'stu_005',
      batchId: 'batch_10math',
      sessionId: `batch_10math__${addDaysISO(today, -6)}__17:30`,
      date: addDaysISO(today, -6),
      decision: 'credit_next_month',
      creditPaise: 15000,
      ledgerEntryId: missedCreditEntry.id,
      reason: 'Medical absence — parent informed beforehand; manual credit granted.',
      decidedBy: 'Meenakshi Sundaram',
      decidedAt: addDaysISO(today, -4) + 'T19:00:00Z',
    },
  ];

  // Sample visible reversal demonstration (duplicate entry corrected)
  const dupCharge: LedgerEntry = {
    id: 'led_dup_demo',
    studentId: 'stu_001',
    batchId: 'batch_10math',
    type: 'charge',
    amountPaise: 20000,
    effectiveDate: addDaysISO(today, -15),
    reason: 'Material fee (entered twice by mistake)',
    createdAt: addDaysISO(today, -15) + 'T11:00:00Z',
    createdBy: 'Meenakshi Sundaram',
  };
  const dupReversal: LedgerEntry = {
    id: 'led_rev_demo',
    studentId: 'stu_001',
    batchId: 'batch_10math',
    type: 'reversal',
    amountPaise: 20000,
    effectiveDate: addDaysISO(today, -14),
    reversesEntryId: dupCharge.id,
    reason: 'Reversal: duplicate material fee corrected',
    createdAt: addDaysISO(today, -14) + 'T09:15:00Z',
    createdBy: 'Meenakshi Sundaram',
  };
  ledger.push(dupCharge, dupReversal);

  const exitSettlements: ExitSettlement[] = [
    {
      id: 'exit_demo_1',
      studentId: 'stu_015',
      leaveDate: addDaysISO(today, -12),
      balancePaise: 0,
      decision: 'settled_zero',
      note: 'Family relocated; previous month cleared in full.',
      decidedBy: 'Meenakshi Sundaram',
      decidedAt: addDaysISO(today, -12) + 'T18:00:00Z',
    },
  ];

  // Two tests with topic tags (NO leaderboards!)
  const tests: TestAssessment[] = [
    {
      id: 'test_10m_1',
      batchId: 'batch_10math',
      title: 'Unit Test 1: Algebra & Trigonometry',
      date: addDaysISO(today, -14),
      totalMarks: 50,
      topics: ['Quadratic Equations', 'AP/GP', 'Trigonometry'],
      sections: [
        { id: 'sec_1', label: 'Part A', topic: 'Quadratic Equations', maxMarks: 20 },
        { id: 'sec_2', label: 'Part B', topic: 'AP/GP', maxMarks: 15 },
        { id: 'sec_3', label: 'Part C', topic: 'Trigonometry', maxMarks: 15 },
      ],
      createdAt: addDaysISO(today, -14) + 'T10:00:00Z',
      createdBy: 'Meenakshi Sundaram',
    },
    {
      id: 'test_12p_1',
      batchId: 'batch_12phy',
      title: 'Chapter Test: Electrostatics',
      date: addDaysISO(today, -10),
      totalMarks: 30,
      topics: ['Coulomb Law', 'Gauss Law'],
      createdAt: addDaysISO(today, -10) + 'T08:00:00Z',
      createdBy: 'Meenakshi Sundaram',
    },
  ];

  const marks: StudentMark[] = [];
  students
    .filter((s) => s.batchIds.includes('batch_10math') && s.status === 'active')
    .forEach((s, i) => {
      if (i === 1) {
        marks.push({
          id: `mk_t1_${s.id}`,
          testId: 'test_10m_1',
          studentId: s.id,
          status: 'absent',
          updatedAt: addDaysISO(today, -13) + 'T18:00:00Z',
          updatedBy: 'Meenakshi Sundaram',
        });
        return;
      }
      const s1 = 12 + ((i * 5) % 9);
      const s2 = 8 + ((i * 3) % 8);
      const s3 = 6 + ((i * 7) % 9);
      marks.push({
        id: `mk_t1_${s.id}`,
        testId: 'test_10m_1',
        studentId: s.id,
        status: 'graded',
        marks: Math.min(50, s1 + s2 + s3),
        sectionMarks: { sec_1: s1, sec_2: s2, sec_3: s3 },
        comment: s3 < 9 ? 'Revise basic sin/cos identities gently.' : 'Steady working steps.',
        updatedAt: addDaysISO(today, -13) + 'T18:00:00Z',
        updatedBy: 'Meenakshi Sundaram',
      });
    });

  students
    .filter((s) => s.batchIds.includes('batch_12phy') && s.status === 'active')
    .forEach((s, i) => {
      marks.push({
        id: `mk_t2_${s.id}`,
        testId: 'test_12p_1',
        studentId: s.id,
        status: i === 4 ? 'exempt' : 'graded',
        marks: i === 4 ? undefined : 16 + ((i * 4) % 14),
        updatedAt: addDaysISO(today, -9) + 'T09:00:00Z',
        updatedBy: 'Meenakshi Sundaram',
      });
    });

  const homework: HomeworkItem[] = [
    {
      id: 'hw_1',
      batchId: 'batch_10math',
      title: 'Ex 3.6 Quadratic word problems (Q1–Q6)',
      assignedDate: addDaysISO(today, -3),
      dueDate: addDaysISO(today, 1),
      description: 'Write complete steps in homework notebook.',
      createdAt: addDaysISO(today, -3) + 'T19:00:00Z',
      createdBy: 'Meenakshi Sundaram',
    },
  ];

  const homeworkSubmissions: HomeworkSubmission[] = students
    .filter((s) => s.batchIds.includes('batch_10math') && s.status === 'active')
    .map((s, i) => ({
      id: `hws_hw1_${s.id}`,
      homeworkId: 'hw_1',
      studentId: s.id,
      status: i % 5 === 0 ? 'partial' : i % 7 === 0 ? 'not_done' : 'done',
      updatedAt: today + 'T09:00:00Z',
      updatedBy: 'Meenakshi Sundaram',
    }));

  const parentLinks = [
    createParentShareLink({
      studentId: 'stu_001',
      includeFees: true,
      expiryDays: 30,
      tutorComment: 'Karthik asks thoughtful questions in algebra. Daily 15-min revision helps!',
      createdBy: 'Meenakshi Sundaram',
    }),
  ];

  const notices: NoticeBoardItem[] = [
    {
      id: 'not_1',
      title: 'Upcoming Holiday Notice (Demo)',
      body: `No classes on ${addDaysISO(today, 9)} due to regional festival holiday. Regular classes resume the next scheduled day.`,
      date: today,
      publicShareCode: 'PUB-HOLIDAY-01',
      createdAt: nowIso,
      createdBy: 'Meenakshi Sundaram',
    },
  ];

  const editLog: FieldEditLog[] = [
    {
      id: 'aud_demo_1',
      entityType: 'ledger',
      entityId: dupCharge.id,
      field: 'reversal',
      previousValue: 'Charge ₹200',
      newValue: 'Reversed via led_rev_demo',
      reason: 'Duplicate material fee corrected transparently',
      editedBy: 'Meenakshi Sundaram',
      editedAt: addDaysISO(today, -14) + 'T09:15:00Z',
    },
  ];

  return {
    schemaVersion: 1,
    settings: {
      centreName: 'Kurinji Tuition (Demo)',
      centreNameTa: 'குறிஞ்சி பயிற்சி மையம் (மாதிரி)',
      tutorName: 'Meenakshi Sundaram',
      phone: '919000000000',
      address: '12 Bharathi Street, Madurai (Demo Address)',
      upiId: 'demo.tutor@upi',
      upiPayeeName: 'Kurinji Tuition Demo',
      receiptPrefix: 'PK',
      retentionMonthsAfterExit: APP_CONFIG.defaultRetentionMonthsAfterExit,
      quietHoursStart: APP_CONFIG.defaultMessageQuietHours.startHour,
      quietHoursEnd: APP_CONFIG.defaultMessageQuietHours.endHour,
      maxMessagesPerParentPerDay: APP_CONFIG.defaultMessageCapPerParentPerDay,
      locale: APP_CONFIG.defaultLocale,
      excludeFromCloudBackup: true,
      voiceProvider: 'offline',
      aiAssistEnabled: false,
      aiMode: 'local_only',
      syncEnabled: false,
      activeStaffId: 'staff_owner',
    },
    staff,
    students,
    batches,
    feePlans,
    scheduleExceptions,
    attendance,
    diaryEntries,
    ledger,
    missedClassDecisions,
    exitSettlements,
    tests,
    marks,
    homework,
    homeworkSubmissions,
    messageTemplates: defaultMessageTemplates(),
    messageLog: [],
    parentLinks,
    notices,
    complianceDocs: [
      {
        id: 'doc_gst_reminder',
        category: 'gst_note',
        title: 'Annual turnover & GST review with CA',
        reminderDate: addDaysISO(today, 90),
        note: 'Confirm current SAC 999293 and registration threshold rules with your qualified CA. Do not rely on static figures.',
        createdAt: nowIso,
      },
      {
        id: 'doc_dpdp_review',
        category: 'privacy_notice',
        title: 'DPDP Act & Rules compliance check',
        reminderDate: '2027-04-15',
        note: 'Review verifiable parental consent records and privacy notice before DPDP Rules 2025 Section 9 enforcement (13 May 2027).',
        createdAt: nowIso,
      },
    ],
    editLog,
    isDemoData: true,
  };
}
