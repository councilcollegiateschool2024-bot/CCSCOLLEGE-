import React from 'react';
import { ArrowLeftRight, ChevronRight, Users } from 'lucide-react';
import { fmtDigits, localizeClassName, tx, type AppLang } from '../lib/i18n';
import type { LinkedSiblingInfo } from '../lib/siblings';

interface SiblingBadgeProps {
  count: number;
  language: AppLang;
  compact?: boolean;
}

export const SiblingBadge: React.FC<SiblingBadgeProps> = ({
  count,
  language,
  compact = false,
}) => {
  if (!count || count <= 0) return null;
  const label =
    count === 1
      ? tx(language, 'Sibling · ভাই-বোন', 'ভাই-বোন (Sibling)')
      : tx(
          language,
          `${count} Siblings · ভাই-বোন`,
          `${fmtDigits(count, 'bn')} জন ভাই-বোন (Sibling)`
        );

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 text-indigo-800 font-bold shrink-0 ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      }`}
      title={tx(
        language,
        'Linked siblings sharing the same guardian mobile number',
        'একই অভিভাবকের মোবাইল নম্বরে যুক্ত আপন ভাই-বোন'
      )}
    >
      <Users className={compact ? 'w-3 h-3 text-indigo-600' : 'w-3.5 h-3.5 text-indigo-600'} />
      <span>{label}</span>
    </span>
  );
};

interface SiblingsInSchoolCardProps {
  siblings: LinkedSiblingInfo[];
  language: AppLang;
  titleOverride?: string;
  noteText?: string;
  compact?: boolean;
  onOpenSibling?: (sibling: LinkedSiblingInfo) => void;
  onSwitchSibling?: (uid: string) => void;
  switchingUid?: string | null;
}

export const SiblingsInSchoolCard: React.FC<SiblingsInSchoolCardProps> = ({
  siblings,
  language,
  titleOverride,
  noteText,
  compact = false,
  onOpenSibling,
  onSwitchSibling,
  switchingUid = null,
}) => {
  if (!siblings || siblings.length === 0) return null;

  const heading =
    titleOverride ||
    tx(
      language,
      'Siblings in School (আপন ভাই-বোন)',
      'বিদ্যালয়ে আপন ভাই-বোন (Siblings in School)'
    );

  return (
    <div
      className={`rounded-2xl border border-indigo-200 bg-indigo-50/50 ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-extrabold text-indigo-950 truncate">
              {heading}
            </h4>
            <p className="text-[11px] text-indigo-800/85">
              {noteText ||
                tx(
                  language,
                  'Linked by shared guardian mobile number · Each sibling has a separate Student ID & record.',
                  'একই অভিভাবকের মোবাইল নম্বরে যুক্ত · প্রতিটি শিক্ষার্থীর আইডি, ফলাফল, হাজিরা ও ফি সম্পূর্ণ আলাদা।'
                )}
            </p>
          </div>
        </div>
        <SiblingBadge count={siblings.length} language={language} compact />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {siblings.map((sib) => {
          const canOpen = Boolean(onOpenSibling);
          const canSwitch = Boolean(onSwitchSibling && sib.uid);
          const isSwitching = Boolean(switchingUid && sib.uid && switchingUid === sib.uid);
          const relationLabel =
            language === 'bn'
              ? `${sib.relationBn} (${sib.relationEn})`
              : `${sib.relationEn} (${sib.relationBn})`;

          return (
            <div
              key={sib.id}
              onClick={canOpen ? () => onOpenSibling?.(sib) : undefined}
              role={canOpen ? 'button' : undefined}
              tabIndex={canOpen ? 0 : undefined}
              onKeyDown={
                canOpen
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenSibling?.(sib);
                      }
                    }
                  : undefined
              }
              className={`rounded-xl bg-white border border-indigo-200/80 p-2.5 flex items-center gap-2.5 transition-colors ${
                canOpen ? 'cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/40' : ''
              }`}
            >
              {(() => {
                const sibPhoto = sib.photoDataUrl || sib.avatarUrl || '';
                return sibPhoto ? (
                  <img
                    key={`sib-avatar-${sib.id}`}
                    src={sibPhoto}
                    alt={sib.fullNameBn || sib.fullName}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-xl object-cover border border-indigo-200 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm font-extrabold shrink-0">
                    {(sib.fullNameBn || sib.fullName || 'S').charAt(0).toUpperCase()}
                  </div>
                );
              })()}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-xs font-extrabold text-[#050505] truncate">
                    {language === 'bn'
                      ? sib.fullNameBn || sib.fullName
                      : sib.fullName || sib.fullNameBn}
                  </p>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold shrink-0">
                    {relationLabel}
                  </span>
                </div>
                {sib.fullNameBn && sib.fullName && (
                  <p className="text-[11px] font-semibold text-[#65676B] truncate">
                    {language === 'bn' ? sib.fullName : sib.fullNameBn}
                  </p>
                )}
                <p className="text-[11px] font-semibold text-[#1877F2] mt-0.5">
                  {sib.className ? localizeClassName(sib.className, language) : '—'}
                  {sib.section ? ` (${sib.section})` : ''} · {tx(language, 'Roll', 'রোল')}{' '}
                  <span className="font-mono-num">
                    {fmtDigits(sib.rollNumber || '—', language)}
                  </span>
                </p>
              </div>

              {canSwitch ? (
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (sib.uid) onSwitchSibling?.(sib.uid);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  {isSwitching
                    ? tx(language, 'Switching...', 'যাচ্ছে...')
                    : tx(language, 'Switch', 'পরিবর্তন')}
                </button>
              ) : canOpen ? (
                <ChevronRight className="w-4 h-4 text-indigo-500 shrink-0" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
