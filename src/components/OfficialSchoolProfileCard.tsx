import React from 'react';
import {
  Building2,
  CheckCircle2,
  Hash,
  MapPin,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  getLocalizedHeadteacherName,
  getLocalizedSchoolName,
  getOfficialPrintableMeta,
  stripRangpurFromAddress,
  toBanglaDigits,
} from '../lib/utils';

interface OfficialSchoolProfileCardProps {
  variant?: 'full' | 'compact';
  embedded?: boolean;
}

export const OfficialSchoolProfileCard: React.FC<OfficialSchoolProfileCardProps> = ({
  variant = 'full',
  embedded = false,
}) => {
  const { language, settings, schoolLogoUrl } = useSchool();
  const isBn = language === 'bn';

  const fmtNum = (val: string | number | undefined) => {
    const str = String(val ?? '0');
    return isBn ? toBanglaDigits(str) : str;
  };

  const primaryName = getLocalizedSchoolName(settings);
  const officialMeta = getOfficialPrintableMeta(settings);

  const eiin = settings.eiin || '108452';
  const schoolCode = settings.schoolCode || '491957';
  const emisCode = settings.emisCode || '00702040143';
  const isActive = settings.isActiveStatus !== false;
  const teachingApproved = settings.teachingApproved !== false;

  const district = stripRangpurFromAddress(
    isBn ? settings.districtBn || 'ঠাকুরগাঁও' : settings.district || 'Thakurgaon'
  );
  const upazila = stripRangpurFromAddress(
    isBn ? settings.upazilaBn || 'রানীসংকৈল' : settings.upazila || 'Ranishankail'
  );
  const cluster = stripRangpurFromAddress(
    isBn ? settings.clusterBn || 'কাদিহাট' : settings.cluster || 'Kadihat'
  );
  const unionWard = stripRangpurFromAddress(
    isBn ? settings.unionWardBn || '১নং ধর্মগড়' : settings.unionWard || 'No. 1 Dharmagarh'
  );
  const schoolType = isBn
    ? settings.schoolTypeBn || 'কিন্ডারগার্টেন'
    : settings.schoolType || 'Kindergarten';
  const schoolGrade = isBn
    ? settings.schoolGradeBn || 'প্রযোজ্য নয়'
    : settings.schoolGrade || 'Not Applicable';

  const approvedPosts = settings.approvedPosts ?? 8;
  const vacantPosts = settings.vacantPosts ?? 0;
  const reservedPosts = settings.reservedPosts ?? 0;
  const isModelSchool = Boolean(settings.isModelSchool);
  const modelSchoolText = isBn
    ? isModelSchool
      ? 'হ্যাঁ'
      : 'না'
    : isModelSchool
      ? 'Yes'
      : 'No';
  const headteacherDisplay = getLocalizedHeadteacherName(settings);

  const infoItems: Array<{ label: string; value: string; mono?: boolean }> = [
    {
      label: isBn ? 'ইআইআইএন (EIIN)' : 'EIIN',
      value: fmtNum(eiin),
      mono: true,
    },
    {
      label: isBn ? 'স্কুল কোড' : 'School Code',
      value: fmtNum(schoolCode),
      mono: true,
    },
    {
      label: isBn ? 'ইএমআইএস কোড' : 'EMIS Code',
      value: fmtNum(emisCode),
      mono: true,
    },
    {
      label: isBn ? 'স্থাপিত' : 'Established',
      value: officialMeta.estdLabel,
      mono: true,
    },
    {
      label: isBn ? 'জেলা' : 'District',
      value: district,
    },
    {
      label: isBn ? 'উপজেলা/থানা' : 'Upazila/Thana',
      value: upazila,
    },
    {
      label: isBn ? 'ক্লাস্টার' : 'Cluster',
      value: cluster,
    },
    {
      label: isBn ? 'ইউনিয়ন/ওয়ার্ড' : 'Union/Ward',
      value: unionWard,
    },
    {
      label: isBn ? 'বিদ্যালয়ের ধরন' : 'School Type',
      value: schoolType,
    },
    {
      label: isBn ? 'বিদ্যালয়ের গ্রেড' : 'School Grade',
      value: schoolGrade,
    },
    {
      label: isBn ? 'মডেল বিদ্যালয়' : 'Model School',
      value: modelSchoolText,
    },
  ];

  if (variant === 'compact') {
    const statusParts: string[] = [];
    if (isActive) statusParts.push(isBn ? 'সক্রিয়' : 'Active');
    if (teachingApproved) statusParts.push(isBn ? 'পাঠদান অনুমোদিত' : 'Teaching Approved');

    return (
      <section
        aria-label={isBn ? 'বিদ্যালয়ের অফিসিয়াল তথ্য' : 'Official School Information'}
        className="w-full max-w-md bg-white rounded-2xl border border-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.04)] px-4 py-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#E4E6EB]">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#1877F2]">
              {isBn ? 'অফিসিয়াল বিদ্যালয়ের তথ্য' : 'Official School Information'}
            </p>
            <h2 className="text-sm font-extrabold text-[#050505] leading-snug mt-0.5">
              {primaryName}
            </h2>
            <p className="text-[11px] font-medium text-[#475569] font-mono-num mt-0.5">
              {officialMeta.compactHeaderMetaLine}
            </p>
          </div>
          {statusParts.length > 0 && (
            <span className="text-[11px] font-semibold text-emerald-700 shrink-0 text-right leading-tight">
              {statusParts.join(' · ')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div>
            <p className="text-[11px] font-medium text-[#65676B]">
              {isBn ? 'স্কুল কোড' : 'School Code'}
            </p>
            <p className="font-mono-num tabular-nums font-bold text-[#0B3B8C]">
              {fmtNum(schoolCode)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#65676B]">
              {isBn ? 'ইএমআইএস কোড' : 'EMIS Code'}
            </p>
            <p className="font-mono-num tabular-nums font-bold text-[#0B3B8C]">
              {fmtNum(emisCode)}
            </p>
          </div>
          <div className="col-span-2 pt-1.5 border-t border-[#E4E6EB]/70">
            <p className="text-[11px] font-medium text-[#65676B]">
              {isBn ? 'অবস্থান (ইউনিয়ন, ক্লাস্টার, উপজেলা, জেলা)' : 'Location'}
            </p>
            <p className="font-semibold text-[#050505] leading-snug mt-0.5">
              {[unionWard, cluster, upazila, district].filter(Boolean).join(', ')}
            </p>
          </div>
          <div className="pt-1.5 border-t border-[#E4E6EB]/70">
            <p className="text-[11px] font-medium text-[#65676B]">
              {isBn ? 'প্রধান শিক্ষক' : 'Headteacher'}
            </p>
            <p className="font-bold text-[#050505] leading-snug mt-0.5">
              {headteacherDisplay}
            </p>
          </div>
          <div className="pt-1.5 border-t border-[#E4E6EB]/70">
            <p className="text-[11px] font-medium text-[#65676B]">
              {isBn ? 'অনুমোদিত পদ' : 'Sanctioned Posts'}
            </p>
            <p className="font-mono-num tabular-nums font-bold text-[#050505] leading-snug mt-0.5">
              {isBn ? 'অনুমোদিত' : 'Appr.'} {fmtNum(approvedPosts)} · {isBn ? 'শূন্য' : 'Vac.'}{' '}
              {fmtNum(vacantPosts)} · {isBn ? 'সংরক্ষিত' : 'Res.'} {fmtNum(reservedPosts)}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label={isBn ? 'বিদ্যালয়ের অফিসিয়াল তথ্য' : 'Official School Information'}
      className={
        embedded
          ? 'bg-white overflow-hidden'
          : 'bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] overflow-hidden'
      }
    >
      {/* Card Header */}
      <div className="px-4 py-3.5 border-b border-[#E4E6EB] flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-12 h-12 rounded-full bg-white p-0.5 border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
            <img
              src={schoolLogoUrl}
              alt={settings.schoolName}
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full object-contain"
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[#1877F2]">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span>{isBn ? 'অফিসিয়াল বিদ্যালয় প্রোফাইল' : 'Official School Information'}</span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#050505] leading-snug mt-0.5">
              {primaryName}
            </h2>
            <p className="text-[11px] sm:text-xs font-medium text-[#475569] font-mono-num mt-0.5 leading-snug">
              {officialMeta.estdLabel} · {officialMeta.codesLine}
            </p>
          </div>
        </div>

        {/* Status Indicators */}
        <div className="flex items-center gap-3 flex-wrap text-xs font-semibold">
          {isActive && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isBn ? 'সক্রিয়' : 'Active'}
            </span>
          )}
          {teachingApproved && (
            <span className="inline-flex items-center gap-1 text-[#1877F2]">
              <ShieldCheck className="w-3.5 h-3.5" />
              {isBn ? 'পাঠদান অনুমোদিত' : 'Teaching Approved'}
            </span>
          )}
        </div>
      </div>

      {/* Body Grid */}
      <div className="p-4 space-y-3.5">
        {/* Official Identity & Location Grid */}
        <div
          className={
            embedded
              ? 'grid grid-cols-2 sm:grid-cols-3 gap-2'
              : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2'
          }
        >
          {infoItems.map((item) => (
            <div
              key={item.label}
              className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]/70 px-3 py-2"
            >
              <p className="text-[11px] font-semibold text-[#65676B] leading-tight">
                {item.label}
              </p>
              <p
                className={`text-xs sm:text-sm font-bold text-[#050505] mt-0.5 break-words ${
                  item.mono ? 'font-mono-num tabular-nums text-[#0B3B8C]' : ''
                }`}
              >
                {item.value}
              </p>
            </div>
          ))}
        </div>

        {/* Posts & Headteacher Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#65676B]">
                  {isBn ? 'শিক্ষক ও পদের বিবরণ' : 'Sanctioned Posts'}
                </p>
                <div className="flex items-center gap-2.5 flex-wrap text-xs font-bold text-[#050505] mt-0.5">
                  <span>
                    {isBn ? 'অনুমোদিত:' : 'Approved:'}{' '}
                    <span className="font-mono-num tabular-nums text-[#0B3B8C]">
                      {fmtNum(approvedPosts)}
                    </span>
                  </span>
                  <span className="text-[#CED0D4]">|</span>
                  <span>
                    {isBn ? 'শূন্যপদ:' : 'Vacant:'}{' '}
                    <span className="font-mono-num tabular-nums text-emerald-700">
                      {fmtNum(vacantPosts)}
                    </span>
                  </span>
                  <span className="text-[#CED0D4]">|</span>
                  <span>
                    {isBn ? 'সংরক্ষিত:' : 'Reserved:'}{' '}
                    <span className="font-mono-num tabular-nums text-[#65676B]">
                      {fmtNum(reservedPosts)}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E6EB]/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#65676B]">
                  {isBn ? 'প্রধান শিক্ষক' : 'Headteacher'}
                </p>
                <p className="text-sm font-extrabold text-[#050505] truncate">
                  {headteacherDisplay}
                </p>
              </div>
            </div>
            <div className="text-right text-[11px] text-[#65676B] hidden sm:block shrink-0">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Hash className="w-3 h-3" />
                {officialMeta.estdLabel}
              </span>
              <span className="flex items-center justify-end gap-1 mt-0.5">
                <MapPin className="w-3 h-3" />
                {upazila}, {district}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
