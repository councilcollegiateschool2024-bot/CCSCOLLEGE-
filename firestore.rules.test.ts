/**
 * Phase 0 Security Rules Verification Spec — Dirty Dozen Payloads
 * Documents expected PERMISSION_DENIED outcomes for adversarial operations against firestore.rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  actor: {
    uid: string;
    email?: string;
    email_verified?: boolean;
    role?: string;
  } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation on User Create',
    collection: 'users/attacker_uid',
    operation: 'create',
    actor: { uid: 'attacker_uid', email: 'evil@example.com', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      fullName: 'Attacker',
      email: 'evil@example.com',
      role: 'headteacher',
      status: 'approved',
      schoolId: 'ccs_main',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self Role Upgrade on User Update',
    collection: 'users/teacher_1',
    operation: 'update',
    actor: { uid: 'teacher_1', email: 'teacher@ccs.edu', email_verified: true, role: 'teacher' },
    payload: { role: 'headteacher' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Admin Attempting Headteacher-Only Fee Collection',
    collection: 'fees/fee_001',
    operation: 'create',
    actor: { uid: 'admin_1', email: 'admin@ccs.edu', email_verified: true, role: 'admin' },
    payload: {
      receiptNo: 'CCS-001',
      studentId: 'stu_1',
      studentName: 'Rahim',
      className: 'Class 10',
      feeType: 'Monthly Tuition',
      amount: 1500,
      paymentMethod: 'Cash',
      collectedBy: 'admin_1',
      collectedByName: 'Admin User',
      schoolId: 'ccs_main',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field Injection on Notice',
    collection: 'notices/notice_1',
    operation: 'create',
    actor: { uid: 'ht_1', email: 'councilcollegiateschool2024@gmail.com', email_verified: true },
    payload: {
      title: 'Holiday',
      body: 'School closed',
      category: 'General',
      priority: 'normal',
      status: 'published',
      authorName: 'Headteacher',
      authorRole: 'headteacher',
      authorId: 'ht_1',
      schoolId: 'ccs_main',
      isVerifiedGhostField: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Email Spoofing of Headteacher',
    collection: 'schoolSettings/main',
    operation: 'update',
    actor: { uid: 'spoof_1', email: 'councilcollegiateschool2024@gmail.com', email_verified: false },
    payload: { geofenceRadiusMeters: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'ID Poisoning Attack',
    collection: 'students/invalid$id!with/slashes',
    operation: 'create',
    actor: { uid: 'ht_1', email: 'councilcollegiateschool2024@gmail.com', email_verified: true },
    payload: { fullName: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Oversized String Denial of Wallet',
    collection: 'students/stu_big',
    operation: 'create',
    actor: { uid: 'ht_1', email: 'councilcollegiateschool2024@gmail.com', email_verified: true },
    payload: { fullName: 'A'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-User PII Read',
    collection: 'users/other_uid',
    operation: 'get',
    actor: { uid: 'student_1', email: 'student@ccs.edu', email_verified: true, role: 'student' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdAt Tampering',
    collection: 'students/stu_1',
    operation: 'update',
    actor: { uid: 'teacher_1', email: 'teacher@ccs.edu', email_verified: true, role: 'teacher' },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Client-Forged Server Timestamp',
    collection: 'notices/notice_fake_ts',
    operation: 'create',
    actor: { uid: 'ht_1', email: 'councilcollegiateschool2024@gmail.com', email_verified: true },
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Mutation on Approved Leave',
    collection: 'leaves/leave_1',
    operation: 'update',
    actor: { uid: 'teacher_1', email: 'teacher@ccs.edu', email_verified: true, role: 'teacher' },
    payload: { status: 'pending', days: 10 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthenticated Read of Fees',
    collection: 'fees/fee_001',
    operation: 'get',
    actor: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Student Attempting to Forge Atomic Subject Mark',
    collection: 'marks/marks_2026_annual_Five_stu1_101',
    operation: 'create',
    actor: { uid: 'student_1', email: 'student@ccs.edu', email_verified: true, role: 'student' },
    payload: {
      session: '2026',
      examKey: 'annual',
      examName: 'Annual Examination',
      className: 'Five',
      studentId: 'stu1',
      studentName: 'Student One',
      rollNumber: '01',
      subjectKey: '101',
      subject: 'Bangla',
      fullMarks: 100,
      passMarks: 33,
      obtainedMarks: 100,
      grade: 'A+',
      gpa: 5,
      enteredBy: 'student_1',
      schoolId: 'ccs_main',
    },
    expected: 'PERMISSION_DENIED',
  },
];
