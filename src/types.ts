import type { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'headteacher'
  | 'assistant_headteacher'
  | 'admin'
  | 'teacher'
  | 'staff'
  | 'accountant'
  | 'student';

export type ApprovalStatus = 'approved' | 'pending';

export type TabId = 'home' | 'profile' | 'attendance' | 'qr_scanner' | 'notifications' | 'menu';

export type SubPageId =
  | 'profile'
  | 'notices'
  | 'students'
  | 'staff'
  | 'admission'
  | 'admit_card'
  | 'exam_routine'
  | 'results'
  | 'economic_account'
  | 'qr_scanner'
  | 'certificates'
  | 'leaves'
  | 'govt_holidays';

export type IdentityDocType = 'nid' | 'birth_certificate';

export interface StructuredAddress {
  division: string;
  district: string;
  upazila: string;
  postOffice: string;
  village: string;
}

export interface UploadedDocumentFile {
  id: string;
  name: string;
  category?: string;
  categoryLabel?: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes?: number;
  uploadedAt: string;
}

export interface DocumentCategoryOption {
  value: string;
  labelEn: string;
  labelBn: string;
}

export const STAFF_DOCUMENT_TYPES: DocumentCategoryOption[] = [
  { value: 'nid', labelEn: 'NID', labelBn: 'এনআইডি' },
  { value: 'birth_certificate', labelEn: 'Birth Certificate', labelBn: 'জন্ম নিবন্ধন সনদ' },
  { value: 'ssc_certificate', labelEn: 'SSC Certificate', labelBn: 'এসএসসি সনদ' },
  { value: 'hsc_certificate', labelEn: 'HSC Certificate', labelBn: 'এইচএসসি সনদ' },
  { value: 'honours_certificate', labelEn: 'Honours Certificate', labelBn: 'অনার্স সনদ' },
  { value: 'masters_certificate', labelEn: 'Masters Certificate', labelBn: 'মাস্টার্স সনদ' },
  { value: 'computer_certificate', labelEn: 'Computer Certificate', labelBn: 'কম্পিউটার সনদ' },
  {
    value: 'other_education_certificate',
    labelEn: 'Other Education-Related Certificate',
    labelBn: 'অন্যান্য শিক্ষা সংক্রান্ত সনদ',
  },
];

export const STUDENT_DOCUMENT_TYPES: DocumentCategoryOption[] = [
  {
    value: 'student_birth_certificate',
    labelEn: "Student's Birth Certificate",
    labelBn: 'শিক্ষার্থীর জন্ম নিবন্ধন সনদ',
  },
  { value: 'father_nid', labelEn: "Father's NID", labelBn: 'পিতার এনআইডি' },
  { value: 'mother_nid', labelEn: "Mother's NID", labelBn: 'মাতার এনআইডি' },
];

export const ACADEMIC_CERTIFICATE_TYPES: DocumentCategoryOption[] = [
  { value: 'ssc_certificate', labelEn: 'SSC Certificate', labelBn: 'এসএসসি সনদ' },
  { value: 'hsc_certificate', labelEn: 'HSC Certificate', labelBn: 'এইচএসসি সনদ' },
  { value: 'honours_certificate', labelEn: 'Honours Certificate', labelBn: 'অনার্স সনদ' },
  { value: 'masters_certificate', labelEn: 'Masters Certificate', labelBn: 'মাস্টার্স সনদ' },
  { value: 'computer_certificate', labelEn: 'Computer Certificate', labelBn: 'কম্পিউটার সনদ' },
  {
    value: 'other_education_certificate',
    labelEn: 'Other Education-Related Certificate',
    labelBn: 'অন্যান্য শিক্ষা সংক্রান্ত সনদ',
  },
  { value: 'academic_certificate', labelEn: 'Academic Certificate', labelBn: 'শিক্ষাগত সনদ' },
  { value: 'training_certificate', labelEn: 'Training Certificate', labelBn: 'প্রশিক্ষণ সনদ' },
  { value: 'ssc_dakhil', labelEn: 'SSC / Dakhil Certificate', labelBn: 'এসএসসি / দাখিল সনদ' },
  { value: 'hsc_alim', labelEn: 'HSC / Alim Certificate', labelBn: 'এইচএসসি / আলিম সনদ' },
  { value: 'honours_degree', labelEn: 'Honours / Degree Certificate', labelBn: 'অনার্স / ডিগ্রি সনদ' },
  { value: 'masters_kamil', labelEn: 'Masters / Kamil Certificate', labelBn: 'মাস্টার্স / কামিল সনদ' },
  { value: 'bed_med_training', labelEn: 'B.Ed / M.Ed / Training Certificate', labelBn: 'বি.এড / এম.এড / প্রশিক্ষণ সনদ' },
  { value: 'other_academic', labelEn: 'Other Academic Certificate', labelBn: 'অন্যান্য শিক্ষাগত সনদ' },
];

export const NID_CATEGORY_TYPES: DocumentCategoryOption[] = [
  { value: 'nid', labelEn: 'NID', labelBn: 'এনআইডি' },
  { value: 'birth_certificate', labelEn: 'Birth Certificate', labelBn: 'জন্ম নিবন্ধন সনদ' },
  {
    value: 'student_birth_certificate',
    labelEn: "Student's Birth Certificate",
    labelBn: 'শিক্ষার্থীর জন্ম নিবন্ধন সনদ',
  },
  { value: 'father_nid', labelEn: "Father's NID", labelBn: 'পিতার এনআইডি' },
  { value: 'mother_nid', labelEn: "Mother's NID", labelBn: 'মাতার এনআইডি' },
  { value: 'nid_or_birth', labelEn: 'NID or Birth Certificate', labelBn: 'এনআইডি বা জন্ম নিবন্ধন সনদ' },
  { value: 'parents_nid', labelEn: 'Parents NID', labelBn: 'পিতা-মাতার এনআইডি' },
  { value: 'own_nid', labelEn: 'Own NID (Applicant / Teacher / Staff)', labelBn: 'নিজস্ব এনআইডি (আবেদনকারী / শিক্ষক / কর্মচারী)' },
  { value: 'guardian_nid', labelEn: "Guardian's NID", labelBn: 'অভিভাবকের এনআইডি' },
  { value: 'smart_birth', labelEn: 'Smart Card / Birth Certificate', labelBn: 'স্মার্ট কার্ড / জন্ম নিবন্ধন সনদ' },
];

export type EntityProfileTarget =
  | { kind: 'staff'; staffId?: string; userId?: string }
  | { kind: 'student'; studentId: string };

export interface TeacherClassSubjectAssignment {
  className: string;
  subjectName: string;
}

export interface UserProfile {
  id: string;
  uid: string;
  fullName: string;
  fullNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  email: string;
  role: UserRole;
  status: ApprovalStatus;
  phoneCode?: string;
  phoneNumber?: string;
  normalizedPhone?: string;
  designation?: string;
  qualification?: string;
  subjects?: string[];
  assignedClasses?: string[];
  assignedClassSubjects?: TeacherClassSubjectAssignment[];
  bio?: string;
  bloodGroup?: string;
  dateOfBirth?: string;
  gender?: string;
  nidNumber?: string;
  joiningDate?: string;
  address?: string;
  guardianName?: string;
  guardianNameBn?: string;
  guardianType?: GuardianType;
  guardianRelation?: string;
  studentClass?: string;
  studentRoll?: string;
  linkedStudentId?: string;
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  identityDocType?: IdentityDocType;
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
  avatarUrl?: string;
  photoDataUrl?: string;
  signatureDataUrl?: string;
  securityPin?: string;
  isProtected?: boolean;
  usingDefaultPassword?: boolean;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SiblingAccountSummary {
  uid: string;
  studentId?: string;
  role?: UserRole;
  designation?: string;
  fullName: string;
  fullNameBn?: string;
  className?: string;
  section?: string;
  rollNumber?: string;
  gender?: string;
  avatarUrl?: string;
  photoDataUrl?: string;
  fatherName?: string;
  motherName?: string;
  normalizedPhone?: string;
  status?: string;
}

export type ExamRoutineSheetStatus = 'draft' | 'pending_headteacher' | 'published';

export interface ExamRoutineDateRow {
  id: string;
  examDate: string; // YYYY-MM-DD (rendered strictly as DD/MM/YYYY)
  dayName: string; // Auto-detected weekday name (Sunday..Saturday)
  subjects: Record<string, string>; // className ('Play'..'Five') -> subject name or '' (No Exam -> ❌)
}

export interface MasterExamRoutineRecord {
  id: string;
  examKey: string;
  examName: string;
  session: string;
  startTime: string;
  endTime: string;
  status: ExamRoutineSheetStatus;
  rows: ExamRoutineDateRow[];
  createdBy: string;
  createdByName?: string;
  submittedAt?: string;
  headteacherApprovedBy?: string;
  headteacherApprovedByName?: string;
  headteacherApprovedAt?: string;
  likedBy?: string[];
  likesCount?: number;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SchoolSettings {
  schoolName: string;
  schoolNameBn: string;
  eiin: string;
  schoolCode?: string;
  emisCode?: string;
  isActiveStatus?: boolean;
  teachingApproved?: boolean;
  division?: string;
  divisionBn?: string;
  district?: string;
  districtBn?: string;
  upazila?: string;
  upazilaBn?: string;
  cluster?: string;
  clusterBn?: string;
  unionWard?: string;
  unionWardBn?: string;
  schoolType?: string;
  schoolTypeBn?: string;
  schoolGrade?: string;
  schoolGradeBn?: string;
  approvedPosts?: number;
  vacantPosts?: number;
  reservedPosts?: number;
  isModelSchool?: boolean;
  establishedYear: string;
  address: string;
  schoolLogoUrl: string;
  language: 'en' | 'bn';
  academicSession: string;
  defaultMonthlyFee: number;
  defaultExamFee: number;
  schoolLat: number;
  schoolLng: number;
  geofenceRadiusMeters: number;
  campusMapUrl?: string;
  attendanceStartTime: string;
  lateThresholdTime: string;
  standardOutTime: string;
  attendanceCutoffTime?: string;
  attendanceCutoffEnabled?: boolean;
  schoolHolidays?: string[];
  governmentHolidays?: GovernmentHolidayEntry[];
  governmentHolidaysCustomizedYears?: string[];
  resultPublications?: ResultPublicationRule[];
  overtimeEnabled: boolean;
  headteacherName: string;
  headteacherNameBn?: string;
  headteacherSignature: string;
  smsProvider: string;
  smsSenderId: string;
  smsApiUrl: string;
  smsAutoAttendance: boolean;
  smsAutoFees: boolean;
  smsAutoNotice: boolean;
  markSystem?: MarkSystemConfig;
  feeStructure?: FeeStructureByYear;
  classTeachers?: Record<string, ClassTeacherAssignment>;
  googleDriveBackupUrl?: string;
  googleDriveLastSyncAt?: string;
  schoolId: string;
  updatedBy?: string;
  updatedAt?: Timestamp | string;
}

export type ResultPublicationStatus = 'published' | 'unpublished';

export interface ResultPublicationRule {
  id: string;
  session: string;
  examKey: string;
  examName: string;
  /** 'ALL' for All Classes, or specific class name ('Play' | 'Nursery' | 'One' | 'Two' | 'Three' | 'Four' | 'Five') */
  className: string;
  status: ResultPublicationStatus;
  /** YYYY-MM-DD in Bangladesh Standard Time (Asia/Dhaka, UTC+06:00) */
  publishDate: string;
  /** HH:MM (24-hour) in Bangladesh Standard Time (Asia/Dhaka, UTC+06:00) */
  publishTime: string;
  /** Exact UTC ISO timestamp derived from publishDate + publishTime (+06:00) */
  publishAtIso: string;
  updatedAt: string;
  updatedBy?: string;
  updatedByName?: string;
}

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export type GovernmentHolidayType = 'National' | 'Religious' | 'Institutional';

export interface GovernmentHolidayEntry {
  id: string;
  title: string;
  titleBn?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  holidayType: GovernmentHolidayType;
  academicYear: string; // YYYY
  note?: string;
}

export interface ClassTeacherAssignment {
  staffId: string;
  userId?: string;
  name: string;
  nameBn?: string;
  phone?: string;
  section?: string;
}

export type StudentAdmissionType = 'new_admission' | 'regular';

export interface StudentExtraDueItem {
  id: string;
  amount: number;
  note: string;
  educationYear?: string;
  addedBy?: string;
  addedByName?: string;
  addedAt: string;
}

export type GuardianType = '' | 'father' | 'mother' | 'other';
export type AdmissionFeeStatus = 'paid' | 'unpaid' | 'partial';

export interface StudentRecord {
  id: string;
  fullName: string;
  fullNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  birthCertificateNo?: string;
  fatherNidNo?: string;
  motherNidNo?: string;
  className: string;
  section?: string;
  rollNumber: string;
  session?: string;
  guardianName: string;
  guardianNameBn?: string;
  guardianType?: GuardianType;
  guardianRelation?: string;
  guardianPhoneCode?: string;
  guardianPhoneNumber?: string;
  guardianNormalizedPhone?: string;
  phoneCode?: string;
  phoneNumber?: string;
  normalizedPhone: string;
  previousSchool?: string;
  previousClass?: string;
  previousRoll?: string;
  address?: string;
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  avatarUrl?: string;
  photoDataUrl?: string;
  siblingIds?: string[];
  identityDocType?: IdentityDocType;
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  bloodGroup?: string;
  dateOfBirth?: string;
  gender?: string;
  status: 'active' | 'promoted' | 'alumni' | 'left';
  leftDate?: string; // YYYY-MM-DD leaving date (freezes automatic monthly tuition from this month onward)
  leftReason?: string;
  admissionType?: StudentAdmissionType;
  admissionYear?: string;
  admissionFeeAmount?: number;
  admissionFeeDiscount?: number;
  admissionFeePaidAmount?: number;
  admissionFeeStatus?: AdmissionFeeStatus;
  admissionFeePaymentMethod?: FeeReceiptRecord['paymentMethod'];
  admissionFeeReceiptNo?: string;
  dafEnabled?: boolean;
  customAdmissionFee?: number | null;
  dmfEnabled?: boolean;
  customMonthlyFee?: number | null;
  monthlyDiscountType?: MonthlyDiscountType;
  monthlyDiscountValue?: number | null;
  monthlyDiscountNote?: string;
  includeAdmissionFee?: boolean;
  extraDues?: StudentExtraDueItem[];
  qrCodeValue?: string;
  schoolId: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type MonthlyDiscountType = 'none' | 'fixed' | 'percent';

export interface StaffMember {
  id: string;
  fullName: string;
  fullNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  guardianName?: string;
  guardianNameBn?: string;
  guardianType?: GuardianType;
  guardianRelation?: string;
  roleType: 'headteacher' | 'assistant_headteacher' | 'admin' | 'teacher' | 'staff' | 'accountant';
  designation?: string;
  qualification?: string;
  subjects?: string[];
  assignedClasses?: string[];
  assignedClassSubjects?: TeacherClassSubjectAssignment[];
  bio?: string;
  bloodGroup?: string;
  nidNumber?: string;
  avatarUrl?: string;
  photoDataUrl?: string;
  signatureDataUrl?: string;
  address?: string;
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  identityDocType?: IdentityDocType;
  identityDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  academicCertificates?: UploadedDocumentFile[];
  trainingCertificates?: UploadedDocumentFile[];
  phoneCode?: string;
  phoneNumber?: string;
  normalizedPhone: string;
  email?: string;
  joiningDate?: string;
  monthlySalary?: number;
  salaryStartMonth?: string; // YYYY-MM when monthly salary was first configured
  resignationDate?: string; // YYYY-MM-DD when teacher resigned (freezes salary accrual)
  resignationReason?: string;
  status: 'active' | 'inactive';
  qrCodeValue?: string;
  schoolId: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type SalaryTransactionType =
  | 'salary_payment'
  | 'advance'
  | 'advance_refund'
  | 'due_entry'
  | 'due_payment';

export interface TeacherSalaryTransaction {
  id: string;
  staffId: string;
  staffName: string;
  staffNameBn?: string;
  staffDesignation?: string;
  staffNormalizedPhone?: string;
  staffUserId?: string;
  type: SalaryTransactionType;
  salaryMonth: string; // YYYY-MM or 'previous'
  amount: number; // Cash/Bank/bKash paid, advance issued, or due entry amount
  advanceAdjusted?: number; // Portion settled from teacher's outstanding advance balance
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  paymentDate: string; // YYYY-MM-DD
  notes?: string;
  recordedBy: string;
  recordedByName: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  targetType: 'student' | 'staff';
  targetId: string;
  targetName: string;
  className?: string;
  rollNumber?: string;
  roleType?: string;
  status: 'present' | 'absent' | 'late' | 'leave';
  inTime?: string;
  outTime?: string;
  workMinutes?: number;
  overtimeMinutes?: number;
  lat?: number;
  lng?: number;
  distanceMeters?: number;
  withinGeofence?: boolean;
  isBypassPresent?: boolean;
  bypassReason?: string;
  bypassMarkedByName?: string;
  isAutoAbsent?: boolean;
  markedBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface NoticeRecord {
  id: string;
  title: string;
  body: string;
  category: string;
  attachmentLabel?: string;
  priority: 'normal' | 'important' | 'urgent';
  status: 'published' | 'archived';
  authorName: string;
  authorRole: string;
  authorId: string;
  isPinned?: boolean;
  likedBy?: string[];
  likesCount?: number;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AdmissionFieldMismatch {
  field: string;
  labelEn: string;
  labelBn: string;
  typedValue: string;
  documentValue: string;
  documentSource: string;
  issueEn: string;
  issueBn: string;
  severity: 'error' | 'warning';
  resolved?: boolean;
}

export interface AdmissionRecord {
  id: string;
  applicantName: string;
  applicantNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  birthCertificateNo?: string;
  fatherNidNo?: string;
  motherNidNo?: string;
  studentPhotoUrl?: string;
  appliedClass: string;
  guardianName: string;
  guardianNameBn?: string;
  guardianType?: GuardianType;
  guardianRelation?: string;
  guardianPhoneCode?: string;
  guardianPhoneNumber?: string;
  guardianNormalizedPhone?: string;
  phoneCode?: string;
  phoneNumber?: string;
  normalizedPhone: string;
  previousSchool?: string;
  previousClass?: string;
  previousRoll?: string;
  dateOfBirth?: string;
  gender?: string;
  address?: string;
  presentAddress?: StructuredAddress;
  permanentAddress?: StructuredAddress;
  sameAsPresentAddress?: boolean;
  identityDocType?: IdentityDocType;
  identityDoc?: UploadedDocumentFile | null;
  fatherNidDoc?: UploadedDocumentFile | null;
  motherNidDoc?: UploadedDocumentFile | null;
  nidDocuments?: UploadedDocumentFile[];
  admissionType?: StudentAdmissionType;
  admissionYear?: string;
  admissionFeeAmount?: number;
  admissionFeeDiscount?: number;
  admissionFeePaidAmount?: number;
  admissionFeeStatus?: AdmissionFeeStatus;
  admissionFeePaymentMethod?: FeeReceiptRecord['paymentMethod'];
  admissionFeeReceiptNo?: string;
  dafEnabled?: boolean;
  customAdmissionFee?: number | null;
  dmfEnabled?: boolean;
  customMonthlyFee?: number | null;
  verificationStatus?: 'verified' | 'mismatch' | 'unverified';
  verificationMismatches?: AdmissionFieldMismatch[];
  verificationSummary?: string;
  verificationCheckedAt?: string;
  verificationResolvedAt?: string;
  verificationResolvedBy?: string;
  approvalOverrideReason?: string;
  approvalOverrideBy?: string;
  approvalOverrideAt?: string;
  status: 'pending' | 'approved';
  submittedBy: string;
  reviewedBy?: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface MarksheetVerificationRecord {
  id: string;
  examName: string;
  session: string;
  className: string;
  studentId: string;
  studentName: string;
  studentNameBn?: string;
  fatherName?: string;
  fatherNameBn?: string;
  motherName?: string;
  motherNameBn?: string;
  rollNumber: string;
  section?: string;
  studentAvatarUrl?: string;
  subjects: SubjectMark[];
  totalMarks: number;
  obtainedTotal: number;
  gpa: number;
  letterGrade: string;
  meritRank?: number;
  classTotalStudents?: number;
  schoolName: string;
  schoolNameBn?: string;
  eiin?: string;
  schoolCode?: string;
  emisCode?: string;
  establishedYear?: string;
  address?: string;
  schoolLogoUrl?: string;
  headteacherName?: string;
  headteacherNameBn?: string;
  headteacherSignature?: string;
  classTeacherName?: string;
  classTeacherNameBn?: string;
  classTeacherSignature?: string;
  issuedAt?: string;
  schoolId: string;
  updatedAt?: Timestamp | string;
}

export interface ExamRoutineRecord {
  id: string;
  examName: string;
  className: string;
  session?: string;
  subjectCode?: string;
  subject: string;
  examDate: string;
  startTime: string;
  endTime: string;
  roomNumber?: string;
  createdBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface ExamScheduleDates {
  examStartDate: string;
  examEndDate: string;
  markEntryDate: string;
  markEntryLastDate: string;
  resultPrepareDate: string;
  resultPublishedDate: string;
}

export type ExamScheduleStatus =
  | 'pending_headteacher'
  | 'published'
  | 'pending_admin';

export interface ExamScheduleRecord {
  id: string;
  examKey: string;
  examName: string;
  session: string;
  status: ExamScheduleStatus;
  publishedDates?: ExamScheduleDates | null;
  pendingDates?: ExamScheduleDates | null;
  createdBy: string;
  createdByName?: string;
  headteacherApprovedBy?: string;
  headteacherApprovedByName?: string;
  headteacherApprovedAt?: string;
  changeRequestedBy?: string;
  changeRequestedByName?: string;
  changeRequestedAt?: string;
  adminApprovedBy?: string;
  adminApprovedByName?: string;
  adminApprovedAt?: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export const EXAM_SCHEDULE_DATE_FIELDS: ReadonlyArray<{
  key: keyof ExamScheduleDates;
  labelEn: string;
  labelBn: string;
}> = [
  { key: 'examStartDate', labelEn: 'Exam Start Date', labelBn: 'পরীক্ষা শুরুর তারিখ' },
  { key: 'examEndDate', labelEn: 'Exam End Date', labelBn: 'পরীক্ষা শেষের তারিখ' },
  { key: 'markEntryDate', labelEn: 'Mark Entry Date', labelBn: 'নম্বর এন্ট্রি শুরুর তারিখ' },
  { key: 'markEntryLastDate', labelEn: 'Mark Entry Last Date', labelBn: 'নম্বর এন্ট্রির শেষ তারিখ' },
  { key: 'resultPrepareDate', labelEn: 'Result Prepare Date', labelBn: 'ফলাফল প্রস্তুতের তারিখ' },
  { key: 'resultPublishedDate', labelEn: 'Result Published Date', labelBn: 'ফলাফল প্রকাশের তারিখ' },
] as const;

export interface SubjectMark {
  subjectId?: string;
  subjectCode?: string;
  subject: string;
  fullMarks: number;
  passMarks?: number;
  writtenMarks?: number;
  oralMarks?: number;
  practicalMarks?: number;
  writtenFull?: number;
  oralFull?: number;
  practicalFull?: number;
  obtainedMarks: number;
  grade: string;
  gpa: number;
  absent?: boolean;
}

export interface TabulationSubjectColumn {
  key: string;
  code: string;
  name: string;
  fullMarks: number;
  passMarks?: number;
  writtenFull?: number;
  oralFull?: number;
  practicalFull?: number;
  isReligion?: boolean;
}

export interface OfficialSubjectDef {
  code: string;
  name: string;
  shortName?: string;
  isReligion?: boolean;
}

export interface ClassSubjectMarkRule {
  code: string;
  name: string;
  enabled: boolean;
  fullMarks: number;
  passMarks: number;
  writtenMarks: number;
  oralMarks: number;
  practicalMarks: number;
  isReligion?: boolean;
}

export interface GradeBandRule {
  grade: string;
  minPercent: number;
  gpa: number;
}

export interface ExamSubjectMarkOverride {
  fullMarks: number;
  passMarks: number;
  writtenMarks?: number;
  oralMarks?: number;
  practicalMarks?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MarkSystemConfig {
  version: number;
  updatedAt?: string;
  updatedBy?: string;
  gradeScale: GradeBandRule[];
  classes: Record<string, ClassSubjectMarkRule[]>;
  examOverrides?: Record<string, ExamSubjectMarkOverride>;
}

export interface ExamResultRecord {
  id: string;
  examName: string;
  session?: string;
  className: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  subjects: SubjectMark[];
  clearedSubjectKeys?: string[];
  totalMarks: number;
  obtainedTotal: number;
  gpa: number;
  letterGrade: string;
  published?: boolean;
  enteredBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type ExamFeeKey = 'first_terminal' | 'second_terminal' | 'pre_test' | 'annual';

export interface ClassFeeStructure {
  monthlyFee: number;
  admissionFee: number;
  examFees: {
    first_terminal: number;
    second_terminal: number;
    pre_test: number;
    annual: number;
  };
  sessionFee: number;
  othersFee: number;
}

export type FeeStructureByYear = Record<string, Record<string, ClassFeeStructure>>;

export interface FeeReceiptRecord {
  id: string;
  receiptNo: string;
  studentId: string;
  studentName: string;
  studentOwnerPhone?: string;
  className: string;
  rollNumber?: string;
  feeType: string;
  month?: string;
  session?: string;
  amount: number;
  discountApplied?: number;
  discountNote?: string;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  notes?: string;
  collectedBy: string;
  collectedByName: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type SchoolExpenseCategory = 'teacher_salary' | 'voucher' | 'school_rent';

export interface SchoolExpenseRecord {
  id: string;
  category: SchoolExpenseCategory;
  title: string;
  recipientName?: string;
  staffId?: string;
  periodMonth?: string;
  expenseDate: string;
  amount: number;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  notes?: string;
  linkedSalaryId?: string;
  recordedBy: string;
  recordedByName: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface EconomicReceiptItem {
  label: string;
  amount: number;
  month?: string;
}

export interface ReceiptPaymentHistoryEntry {
  receiptNo?: string;
  date: string;
  amount: number;
  paymentMethod?: string;
  label?: string;
  isCurrent?: boolean;
}

export interface EconomicMoneyReceiptData {
  receiptNo: string;
  receiptId?: string;
  date: string;
  studentId: string;
  studentName: string;
  studentNameBn?: string;
  className: string;
  rollNumber?: string;
  session: string;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Bank';
  items: EconomicReceiptItem[];
  totalPaid: number;
  payableAmount?: number;
  discountApplied?: number;
  cumulativeTotalPaid: number;
  totalPayable: number;
  currentYearTotalFee?: number;
  carriedForward2026Due?: number;
  previousDue: number;
  remainingDue: number;
  accruedPayable?: number;
  accruedDueAmount?: number;
  advanceAmount?: number;
  balanceStatus?: 'due' | 'paid' | 'advance' | 'not_set' | 'no_due_added';
  elapsedMonths?: number;
  paymentHistory?: ReceiptPaymentHistoryEntry[];
  notes?: string;
  collectedByName: string;
}

export interface LeaveRecord {
  id: string;
  applicantId: string;
  applicantName: string;
  applicantRole: string;
  leaveMode: 'full_day' | 'half_day' | 'hourly';
  startDate: string;
  endDate: string;
  days: number;
  hours: number;
  reason: string;
  status: 'pending' | 'approved';
  approvedBy?: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface CertificateRecord {
  id: string;
  certificateNo: string;
  certType: 'transfer' | 'character' | 'testimonial' | 'study';
  studentId: string;
  studentName: string;
  studentNameBn?: string;
  fatherName?: string;
  motherName?: string;
  guardianName?: string;
  studentGender?: 'Male' | 'Female' | 'Other';
  className: string;
  rollNumber?: string;
  session?: string;
  issueDate: string;
  includeResult?: boolean;
  gpa?: string;
  examName?: string;
  remarks?: string;
  issuedBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type NotificationCategory =
  | 'notice'
  | 'admission'
  | 'leave'
  | 'fee'
  | 'attendance'
  | 'account'
  | 'exam_schedule'
  | 'exam_routine'
  | 'result'
  | 'profile';

export type NotificationActionTab =
  | 'home'
  | 'profile'
  | 'attendance'
  | 'notices'
  | 'students'
  | 'staff'
  | 'admission'
  | 'admit_card'
  | 'exam_routine'
  | 'results'
  | 'fees'
  | 'economic_account'
  | 'teacher_salary'
  | 'certificates'
  | 'leaves'
  | 'notifications';

export interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  type?: NotificationCategory;
  targetUid: string;
  targetRoles?: UserRole[];
  targetUserIds?: string[];
  targetPhones?: string[];
  seenByUserIds?: string[];
  actionTab?: NotificationActionTab;
  referenceId?: string;
  isRead: boolean;
  relatedEntityType?:
    | 'admission'
    | 'leave'
    | 'user'
    | 'notice'
    | 'fee'
    | 'attendance'
    | 'exam_schedule'
    | 'exam_routine'
    | 'result'
    | 'profile';
  relatedEntityId?: string;
  alarmType?: 'consecutive_late_person' | 'consecutive_late_management';
  senderName?: string;
  senderNameBn?: string;
  lateTargetType?: 'student' | 'staff';
  lateTargetId?: string;
  lateTargetName?: string;
  lateTargetClass?: string;
  lateTargetPhone?: string;
  lateDates?: string[];
  assignedClassTeacherUid?: string;
  linkedPersonNotifId?: string;
  requiresReasonReply?: boolean;
  lateReasonReply?: string;
  lateReasonRepliedAt?: string;
  lateReasonRepliedBy?: string;
  createdBy: string;
  schoolId: string;
  createdAt?: Timestamp | string;
}

export interface PhoneRegistryRecord {
  id: string;
  normalizedPhone: string;
  entityType: 'user' | 'student' | 'staff' | 'admission';
  entityId: string;
  ownerId: string;
  schoolId: string;
}

export const COUNTRY_CODES = [
  { code: '+880', short: 'BD', label: 'BD +880' },
  { code: '+91', short: 'IN', label: 'IN +91' },
  { code: '+966', short: 'SA', label: 'SA +966' },
  { code: '+971', short: 'AE', label: 'AE +971' },
  { code: '+1', short: 'US', label: 'US +1' },
  { code: '+44', short: 'UK', label: 'UK +44' },
  { code: '+60', short: 'MY', label: 'MY +60' },
  { code: '+92', short: 'PK', label: 'PK +92' },
];

export const CLASS_LIST = [
  'Play',
  'Nursery',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
] as const;

export const GRADUATED_CLASS_LABEL = 'Graduated/Passed Out';

export function getNextPromotionTarget(currentClass: string): string {
  const idx = CLASS_LIST.indexOf(currentClass as (typeof CLASS_LIST)[number]);
  if (idx < 0) return CLASS_LIST[0];
  if (idx === CLASS_LIST.length - 1) return GRADUATED_CLASS_LABEL;
  return CLASS_LIST[idx + 1];
}

export function getPreviousDemotionTarget(currentClass: string): string | null {
  if (currentClass === GRADUATED_CLASS_LABEL) {
    return CLASS_LIST[CLASS_LIST.length - 1];
  }
  const idx = CLASS_LIST.indexOf(currentClass as (typeof CLASS_LIST)[number]);
  if (idx <= 0) return null;
  return CLASS_LIST[idx - 1];
}

export interface StudentPromotionTransferItem {
  studentId: string;
  targetClass: string;
  targetSession: string;
  newRollNumber: string;
  action: 'promoted' | 'retained' | 'demoted';
}

export const OFFICIAL_EXAMINATIONS = [
  { key: 'tutorial', nameEn: 'Tutorial Examination', nameBn: 'টিউটোরিয়াল পরীক্ষা' },
  { key: 'first_terminal', nameEn: 'First Terminal Examination', nameBn: 'প্রথম সাময়িক পরীক্ষা' },
  { key: 'second_terminal', nameEn: 'Second Terminal Examination', nameBn: 'দ্বিতীয় সাময়িক পরীক্ষা' },
  { key: 'pre_test', nameEn: 'Pre-Test Examination', nameBn: 'প্রাক-নির্বাচনী পরীক্ষা' },
  { key: 'annual', nameEn: 'Annual Examination', nameBn: 'বার্ষিক পরীক্ষা' },
] as const;

export const EXAM_FEE_OPTIONS: ReadonlyArray<{
  key: ExamFeeKey;
  nameEn: string;
  nameBn: string;
  receiptFeeType: string;
  dueMonth: number;
}> = [
  {
    key: 'first_terminal',
    nameEn: 'First Terminal Examination',
    nameBn: 'প্রথম সাময়িক পরীক্ষা',
    receiptFeeType: 'First Terminal Exam Fee',
    dueMonth: 4,
  },
  {
    key: 'second_terminal',
    nameEn: 'Second Terminal Examination',
    nameBn: 'দ্বিতীয় সাময়িক পরীক্ষা',
    receiptFeeType: 'Second Terminal Exam Fee',
    dueMonth: 8,
  },
  {
    key: 'pre_test',
    nameEn: 'Pre-Annual / Pre-Test Examination',
    nameBn: 'প্রাক-বার্ষিক / প্রাক-নির্বাচনী পরীক্ষা',
    receiptFeeType: 'Pre-Annual Exam Fee',
    dueMonth: 10,
  },
  {
    key: 'annual',
    nameEn: 'Annual Examination',
    nameBn: 'বার্ষিক পরীক্ষা',
    receiptFeeType: 'Annual Exam Fee',
    dueMonth: 11,
  },
] as const;

export const CALENDAR_MONTHS: ReadonlyArray<{ index: number; en: string; shortEn: string; bn: string }> = [
  { index: 1, en: 'January', shortEn: 'Jan', bn: 'জানুয়ারি' },
  { index: 2, en: 'February', shortEn: 'Feb', bn: 'ফেব্রুয়ারি' },
  { index: 3, en: 'March', shortEn: 'Mar', bn: 'মার্চ' },
  { index: 4, en: 'April', shortEn: 'Apr', bn: 'এপ্রিল' },
  { index: 5, en: 'May', shortEn: 'May', bn: 'মে' },
  { index: 6, en: 'June', shortEn: 'Jun', bn: 'জুন' },
  { index: 7, en: 'July', shortEn: 'Jul', bn: 'জুলাই' },
  { index: 8, en: 'August', shortEn: 'Aug', bn: 'আগস্ট' },
  { index: 9, en: 'September', shortEn: 'Sep', bn: 'সেপ্টেম্বর' },
  { index: 10, en: 'October', shortEn: 'Oct', bn: 'অক্টোবর' },
  { index: 11, en: 'November', shortEn: 'Nov', bn: 'নভেম্বর' },
  { index: 12, en: 'December', shortEn: 'Dec', bn: 'ডিসেম্বর' },
] as const;

export const OFFICIAL_SUBJECTS: readonly OfficialSubjectDef[] = [
  { code: '101', name: 'Bangla' },
  { code: '107', name: 'English' },
  { code: '109', name: 'Mathematics' },
  { code: '127', name: 'Science' },
  { code: '150', name: 'Bangladesh and Global Studies' },
  { code: '111', name: 'Islam and Moral Education', isReligion: true },
  { code: '112', name: 'Hindu Religion', isReligion: true },
  {
    code: '114',
    name: 'Christian Religion and Moral Education',
    shortName: 'Christian Religion',
    isReligion: true,
  },
  { code: '155', name: 'General Knowledge' },
  { code: '139', name: 'Arabic' },
  { code: '148', name: 'Drawing' },
  { code: '154', name: 'Computer' },
] as const;

export const DEFAULT_GRADE_SCALE: GradeBandRule[] = [
  { grade: 'A+', minPercent: 80, gpa: 5.0 },
  { grade: 'A', minPercent: 70, gpa: 4.0 },
  { grade: 'A-', minPercent: 60, gpa: 3.5 },
  { grade: 'B', minPercent: 50, gpa: 3.0 },
  { grade: 'C', minPercent: 40, gpa: 2.0 },
  { grade: 'D', minPercent: 33, gpa: 1.0 },
  { grade: 'F', minPercent: 0, gpa: 0.0 },
];

export function createDefaultMarkSystem(): MarkSystemConfig {
  const classes: Record<string, ClassSubjectMarkRule[]> = {};
  for (const cls of CLASS_LIST) {
    const isEarly = cls === 'Play' || cls === 'Nursery';
    const isPrimaryLower = cls === 'One' || cls === 'Two';
    classes[cls] = OFFICIAL_SUBJECTS.map((sub) => {
      const isCoreLangMath = ['101', '107', '109'].includes(sub.code);
      const isUpperCore = ['127', '150'].includes(sub.code);
      const isReligion = Boolean(sub.isReligion);
      const isDrawing = sub.code === '148';
      const isComputer = sub.code === '154';
      const isGkOrArabic = sub.code === '155' || sub.code === '139';

      let enabled = true;
      if (isEarly) {
        enabled = isCoreLangMath || isGkOrArabic || isDrawing;
      } else if (isPrimaryLower) {
        enabled = !isUpperCore;
      }

      let fullMarks = 100;
      let passMarks = 33;
      let writtenMarks = 100;
      let oralMarks = 0;
      let practicalMarks = 0;

      if (isEarly) {
        if (isCoreLangMath) {
          fullMarks = 100;
          passMarks = 33;
          writtenMarks = 70;
          oralMarks = 30;
        } else if (isDrawing) {
          fullMarks = 50;
          passMarks = 17;
          writtenMarks = 0;
          oralMarks = 0;
          practicalMarks = 50;
        } else {
          fullMarks = 50;
          passMarks = 17;
          writtenMarks = 25;
          oralMarks = 25;
        }
      } else if (isDrawing) {
        fullMarks = 50;
        passMarks = 17;
        writtenMarks = 0;
        oralMarks = 0;
        practicalMarks = 50;
      } else if (isComputer) {
        fullMarks = 50;
        passMarks = 17;
        writtenMarks = 30;
        oralMarks = 0;
        practicalMarks = 20;
      } else if (isGkOrArabic) {
        fullMarks = 50;
        passMarks = 17;
        writtenMarks = 40;
        oralMarks = 10;
      } else {
        fullMarks = 100;
        passMarks = 33;
        writtenMarks = 100;
        oralMarks = 0;
      }

      return {
        code: sub.code,
        name: sub.name,
        enabled,
        fullMarks,
        passMarks,
        writtenMarks,
        oralMarks,
        practicalMarks,
        ...(isReligion ? { isReligion: true } : {}),
      };
    });
  }
  return {
    version: 1,
    gradeScale: DEFAULT_GRADE_SCALE.map((g) => ({ ...g })),
    classes,
  };
}
