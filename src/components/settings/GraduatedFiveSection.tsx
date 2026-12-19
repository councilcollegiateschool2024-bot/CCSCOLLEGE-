import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  ChevronDown,
  ChevronUp,
  Eye,
  FileBadge,
  FileSpreadsheet,
  GraduationCap,
  Phone,
  Search,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, localizeClassName, tx } from '../../lib/i18n';
import {
  compareRollAsc,
  extractEducationYear,
  formatDateDMY,
  formatDisplayMobile,
  isStudentGraduated,
} from '../../lib/utils';
import type { CertificateRecord, ExamResultRecord, StudentRecord, SubPageId } from '../../types';

interface GraduatedFiveSectionProps {
  onOpenSubPage?: (page: SubPageId) => void;
}

interface GraduatedStudentCardData {
  student: StudentRecord;
  passingYear: string;
  marksheets: ExamResultRecord[];
  primaryResult: ExamResultRecord | null;
  certificates: CertificateRecord[];
  phoneDisplay: string;
}

function pickPrimaryClassFiveResult(studentResults: ExamResultRecord[]): ExamResultRecord | null {
  if (studentResults.length === 0) return null;
  const scorePriority = (r: ExamResultRecord) => {
    const cls = String(r.className || '').trim().toLowerCase();
    const exam = String(r.examName || '').trim().toLowerCase();
    const isFive = cls === 'five' || cls === '5' || cls === 'class 5';
    const isAnnual =
      exam.includes('annual') ||
      exam.includes('final') ||
      exam.includes('বার্ষিক') ||
      exam.includes('test');
    const yearNum = Number(extractEducationYear(r.session || '')) || 0;
    return (isFive ? 100000 : 0) + (isAnnual ? 10000 : 0) + yearNum;
  };
  return studentResults.slice().sort((a, b) => scorePriority(b) - scorePriority(a))[0] || null;
}

export const GraduatedFiveSection: React.FC<GraduatedFiveSectionProps> = ({ onOpenSubPage }) => {
  const {
    language,
    settings,
    students,
    results,
    certificates,
    openEntityProfile,
  } = useSchool();

  const [searchText, setSearchText] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('All');
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);

  const graduatedCards = useMemo<GraduatedStudentCardData[]>(() => {
    const resultsByStudent = new Map<string, ExamResultRecord[]>();
    for (const r of results) {
      if (!r?.studentId) continue;
      const list = resultsByStudent.get(r.studentId);
      if (list) list.push(r);
      else resultsByStudent.set(r.studentId, [r]);
    }

    const certsByStudent = new Map<string, CertificateRecord[]>();
    for (const c of certificates) {
      if (!c?.studentId) continue;
      const list = certsByStudent.get(c.studentId);
      if (list) list.push(c);
      else certsByStudent.set(c.studentId, [c]);
    }

    return students
      .filter((s) => isStudentGraduated(s))
      .map((s) => {
        const studentMarksheets = (resultsByStudent.get(s.id) || [])
          .slice()
          .sort((a, b) => String(b.session || '').localeCompare(String(a.session || '')));
        const primaryResult = pickPrimaryClassFiveResult(studentMarksheets);
        const studentCerts = (certsByStudent.get(s.id) || [])
          .slice()
          .sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')));

        const passingYear =
          extractEducationYear(primaryResult?.session || s.session || s.admissionYear || '') ||
          extractEducationYear(settings.academicSession) ||
          '2026';

        return {
          student: s,
          passingYear,
          marksheets: studentMarksheets,
          primaryResult,
          certificates: studentCerts,
          phoneDisplay: formatDisplayMobile(s.normalizedPhone, s.phoneNumber),
        };
      })
      .sort(
        (a, b) =>
          b.passingYear.localeCompare(a.passingYear) ||
          compareRollAsc(a.student.rollNumber, b.student.rollNumber)
      );
  }, [certificates, results, settings.academicSession, students]);

  const passingYearOptions = useMemo(() => {
    const years = Array.from(new Set(graduatedCards.map((c) => c.passingYear).filter(Boolean)));
    return years.sort((a, b) => Number(b) - Number(a));
  }, [graduatedCards]);

  const filteredCards = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return graduatedCards.filter((card) => {
      if (selectedYear !== 'All' && card.passingYear !== selectedYear) return false;
      if (!q) return true;
      return [
        card.student.fullName,
        card.student.fullNameBn,
        card.student.fatherName,
        card.student.motherName,
        card.student.rollNumber,
        card.passingYear,
        card.phoneDisplay,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [graduatedCards, searchText, selectedYear]);

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-[#050505]">
                {tx(language, 'Graduated - 5 (Alumni Academic Archive)', 'উত্তীর্ণ - পঞ্চম শ্রেণি (প্রাক্তন শিক্ষার্থী আর্কাইভ)')}
              </h2>
              <p className="text-xs text-[#65676B] mt-0.5 leading-relaxed">
                {tx(
                  language,
                  'Passed Class Five (5) graduates are permanently preserved here with their passing year, roll number, GPA, marksheets, and certificates. Excluded from active Students and Total Students.',
                  'পঞ্চম শ্রেণি উত্তীর্ণ শিক্ষার্থীদের পাসের বছর, রোল নম্বর, জিপিএ, মার্কশিট ও সনদপত্র এখানে স্থায়ীভাবে সংরক্ষিত থাকে। এগুলো সক্রিয় শিক্ষার্থী তালিকা ও মোট শিক্ষার্থীর হিসাব থেকে বাদ থাকে।'
                )}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-extrabold font-mono-num text-amber-900">
            {fmtDigits(graduatedCards.length, language)} {tx(language, 'Graduated', 'উত্তীর্ণ')}
          </span>
        </div>

        {/* Filter & Search Controls */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#65676B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={tx(
                language,
                'Search by student name, roll, passing year, or phone...',
                'নাম, রোল, পাসের বছর বা মোবাইল নম্বর দিয়ে খুঁজুন...'
              )}
              className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
          </div>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label={tx(language, 'Filter by Passing Year', 'পাসের বছর নির্বাচন করুন')}
            className="h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs font-bold font-mono-num text-[#050505] shrink-0"
          >
            <option value="All">{tx(language, 'All Passing Years', 'সকল পাসের বছর')}</option>
            {passingYearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {tx(language, `Passed ${yr}`, `পাস ${fmtDigits(yr, 'bn')}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Graduated - 5 Student Records */}
      {filteredCards.length === 0 ? (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center space-y-2">
          <GraduationCap className="w-8 h-8 text-[#BCC0C4] mx-auto" />
          <p className="text-sm font-bold text-[#050505]">
            {tx(language, 'No Graduated Class Five students yet', 'এখনো কোনো উত্তীর্ণ পঞ্চম শ্রেণির শিক্ষার্থী নেই')}
          </p>
          <p className="text-xs text-[#65676B] max-w-md mx-auto">
            {tx(
              language,
              'When Class Five (5) students pass and are graduated out of the school via Promotion, their complete academic record automatically moves here.',
              'পঞ্চম শ্রেণির শিক্ষার্থীরা পাস করে প্রমোশনের মাধ্যমে বিদ্যালয় থেকে উত্তীর্ণ হলে তাদের সম্পূর্ণ একাডেমিক রেকর্ড স্বয়ংক্রিয়ভাবে এখানে সংরক্ষিত হবে।'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredCards.map((card) => {
            const { student, passingYear, primaryResult, marksheets, certificates: studentCerts, phoneDisplay } = card;
            const primaryName = student.fullNameBn || student.fullName;
            const secondaryName = student.fullNameBn && student.fullName ? student.fullName : '';
            const isExpanded = expandedStudentId === student.id;
            const gpaText =
              primaryResult && typeof primaryResult.gpa === 'number'
                ? primaryResult.gpa.toFixed(2)
                : '—';
            const gradeText = primaryResult?.letterGrade || '—';

            return (
              <div
                key={student.id}
                className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] border border-[#E4E6EB] overflow-hidden"
              >
                <div className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    {student.avatarUrl ? (
                      <img
                        src={student.avatarUrl}
                        alt={primaryName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover border border-amber-200 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center text-base font-extrabold shrink-0">
                        {primaryName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#050505] truncate">
                            {primaryName}
                          </p>
                          {secondaryName && (
                            <p className="text-xs font-semibold text-[#65676B] truncate">
                              {secondaryName}
                            </p>
                          )}
                        </div>
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                          {tx(language, `Passed ${passingYear}`, `উত্তীর্ণ ${fmtDigits(passingYear, 'bn')}`)}
                        </span>
                      </div>

                      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-[#65676B]">
                        <span className="font-bold text-[#050505] font-mono-num">
                          {tx(language, 'Class Five · Roll', 'পঞ্চম শ্রেণি · রোল')}{' '}
                          {fmtDigits(student.rollNumber, language)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-[#1877F2] font-mono-num">
                          <Award className="w-3.5 h-3.5" />
                          {tx(language, 'GPA:', 'জিপিএ:')} {fmtDigits(gpaText, language)} ({gradeText})
                        </span>
                        {phoneDisplay && (
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Phone className="w-3 h-3" />
                            {fmtDigits(phoneDisplay, language)}
                          </span>
                        )}
                      </div>

                      {(student.fatherName || student.motherName) && (
                        <p className="text-[11px] text-[#65676B]">
                          {student.fatherName ? `${tx(language, 'Father:', 'পিতা:')} ${student.fatherName}` : ''}
                          {student.fatherName && student.motherName ? ' · ' : ''}
                          {student.motherName ? `${tx(language, 'Mother:', 'মাতা:')} ${student.motherName}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Academic Summary Metrics Strip */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E6EB] px-2.5 py-2 text-center">
                      <p className="text-[10px] font-semibold text-[#65676B]">
                        {tx(language, 'Passing Year', 'পাসের বছর')}
                      </p>
                      <p className="text-xs font-extrabold font-mono-num text-[#050505] mt-0.5">
                        {fmtDigits(passingYear, language)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E6EB] px-2.5 py-2 text-center">
                      <p className="text-[10px] font-semibold text-[#65676B]">
                        {tx(language, 'Marksheets', 'মার্কশিট')}
                      </p>
                      <p className="text-xs font-extrabold font-mono-num text-[#1877F2] mt-0.5">
                        {fmtDigits(marksheets.length, language)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E6EB] px-2.5 py-2 text-center">
                      <p className="text-[10px] font-semibold text-[#65676B]">
                        {tx(language, 'Certificates', 'সনদপত্র')}
                      </p>
                      <p className="text-xs font-extrabold font-mono-num text-emerald-700 mt-0.5">
                        {fmtDigits(studentCerts.length, language)}
                      </p>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    <button
                      type="button"
                      onClick={() => openEntityProfile({ kind: 'student', studentId: student.id })}
                      className="min-h-[36px] px-3 rounded-xl bg-[#E7F3FF] hover:bg-[#D8EAFF] text-[#1877F2] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {tx(language, 'Full Academic Profile', 'সম্পূর্ণ একাডেমিক প্রোফাইল')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedStudentId(isExpanded ? null : student.id)}
                      className="min-h-[36px] px-3 rounded-xl bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      {tx(language, 'Marksheets & Certificates', 'মার্কশিট ও সনদপত্র')}
                    </button>
                    {onOpenSubPage && (
                      <button
                        type="button"
                        onClick={() => onOpenSubPage('certificates')}
                        className="min-h-[36px] px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <FileBadge className="w-3.5 h-3.5" />
                        {tx(language, 'Certificates', 'সনদপত্র')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Preserved Marksheets & Certificates Drawer */}
                {isExpanded && (
                  <div className="border-t border-[#E4E6EB] bg-[#FAFBFD] p-4 space-y-3">
                    {/* Preserved Marksheets */}
                    <div className="space-y-1.5">
                      <p className="text-xs font-extrabold text-[#050505] inline-flex items-center gap-1.5">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-[#1877F2]" />
                        {tx(language, 'Preserved Marksheets & Exam Results', 'সংরক্ষিত মার্কশিট ও ফলাফল')}
                      </p>
                      {marksheets.length === 0 ? (
                        <p className="text-xs text-[#65676B]">
                          {tx(language, 'No saved exam results recorded.', 'কোনো পরীক্ষার ফলাফল সংরক্ষিত নেই।')}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {marksheets.map((res) => (
                            <div
                              key={res.id}
                              className="rounded-xl bg-white border border-[#E4E6EB] px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-xs"
                            >
                              <div>
                                <p className="font-bold text-[#050505]">
                                  {res.examName} · {localizeClassName(res.className, language)}
                                </p>
                                <p className="text-[11px] text-[#65676B] font-mono-num">
                                  {tx(language, 'Session', 'সেশন')}{' '}
                                  {fmtDigits(res.session || passingYear, language)} ·{' '}
                                  {tx(language, 'Total:', 'মোট:')}{' '}
                                  {fmtDigits(res.obtainedTotal, language)} / {fmtDigits(res.totalMarks, language)}
                                </p>
                              </div>
                              <div className="text-right font-mono-num">
                                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-extrabold">
                                  GPA {fmtDigits(Number(res.gpa || 0).toFixed(2), language)} · {res.letterGrade}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Preserved Certificates */}
                    <div className="space-y-1.5">
                      <p className="text-xs font-extrabold text-[#050505] inline-flex items-center gap-1.5">
                        <FileBadge className="w-3.5 h-3.5 text-emerald-600" />
                        {tx(language, 'Issued Certificates', 'ইস্যুকৃত সনদপত্র')}
                      </p>
                      {studentCerts.length === 0 ? (
                        <p className="text-xs text-[#65676B]">
                          {tx(language, 'No certificates issued yet.', 'এখনো কোনো সনদপত্র ইস্যু করা হয়নি।')}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {studentCerts.map((cert) => (
                            <div
                              key={cert.id}
                              className="rounded-xl bg-white border border-[#E4E6EB] px-3 py-2 flex items-center justify-between gap-2 flex-wrap text-xs"
                            >
                              <div>
                                <p className="font-bold text-[#050505] capitalize">
                                  {cert.certType.replace(/_/g, ' ')}
                                  {cert.certificateNo ? ` · #${cert.certificateNo}` : ''}
                                </p>
                                {cert.remarks && (
                                  <p className="text-[11px] text-[#65676B]">{cert.remarks}</p>
                                )}
                              </div>
                              <span className="text-[11px] text-[#65676B] font-mono-num inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {cert.issueDate ? formatDateDMY(cert.issueDate, language) : '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
