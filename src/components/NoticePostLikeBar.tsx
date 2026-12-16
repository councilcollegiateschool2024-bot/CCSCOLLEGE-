import React, { useState } from 'react';
import { ThumbsUp } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';

export interface NoticeFooterAction {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  active?: boolean;
}

interface NoticePostLikeBarProps {
  postType: 'notice' | 'exam_routine';
  postId: string;
  likedBy?: string[];
  likesCount?: number;
  /** Optional additional action buttons (rendered alongside Like in an evenly spaced bottom bar). */
  actions?: NoticeFooterAction[];
  /** Optional secondary stat displayed on the right side of the top stats row. */
  statsRightText?: string;
}

export const NoticePostLikeBar: React.FC<NoticePostLikeBarProps> = ({
  postType,
  postId,
  likedBy,
  likesCount,
  actions = [],
  statsRightText,
}) => {
  const { authUser, currentProfile, language, togglePostLike } = useSchool();
  const [busy, setBusy] = useState(false);

  const actorUid = String(authUser?.uid || currentProfile?.uid || currentProfile?.id || '').trim();
  const safeLikedBy = Array.isArray(likedBy)
    ? likedBy.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  const isLiked = Boolean(actorUid && safeLikedBy.includes(actorUid));
  const count =
    typeof likesCount === 'number' && Number.isFinite(likesCount)
      ? Math.max(likesCount, safeLikedBy.length)
      : safeLikedBy.length;

  const countLabel =
    language === 'bn'
      ? `${fmtDigits(count, 'bn')} লাইক`
      : count === 1
        ? '1 Like'
        : `${count} Likes`;

  const handleToggle = async () => {
    if (busy || !actorUid) return;
    setBusy(true);
    try {
      await togglePostLike(postType, postId);
    } finally {
      setBusy(false);
    }
  };

  const totalColumns = 1 + actions.length;
  const gridColsClass =
    totalColumns === 3
      ? 'grid-cols-3'
      : totalColumns === 2
        ? 'grid-cols-2'
        : 'grid-cols-1';

  return (
    <div className="no-print px-4 pt-2 pb-2 bg-white border-t border-gray-100 rounded-b-2xl">
      {/* Top thin stats row: reaction counter strictly separated from action buttons */}
      <div className="border-b border-gray-100 pb-2 mb-2 flex items-center justify-between gap-2 text-xs text-gray-500">
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono-num">
          <span
            className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${
              count > 0 || isLiked
                ? 'bg-[#1877F2] text-white'
                : 'bg-gray-200 text-gray-500'
            }`}
            aria-hidden="true"
          >
            <ThumbsUp className="w-2.5 h-2.5 fill-current" />
          </span>
          <span className={`whitespace-nowrap ${isLiked ? 'text-[#1877F2] font-semibold' : 'text-gray-500 font-medium'}`}>
            {countLabel}
          </span>
        </div>
        {statsRightText && (
          <span className="text-[11px] text-gray-400 font-medium whitespace-nowrap truncate">
            {statsRightText}
          </span>
        )}
      </div>

      {/* Bottom evenly spaced action bar */}
      <div className={`grid ${gridColsClass} gap-1 text-xs font-medium`}>
        <button
          type="button"
          disabled={busy || !actorUid}
          onClick={() => void handleToggle()}
          aria-pressed={isLiked}
          className={`min-h-[36px] px-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 ${
            isLiked
              ? 'bg-[#E7F3FF] text-[#1877F2] font-semibold hover:bg-[#DBEAFE]'
              : 'text-[#65676B] hover:bg-[#F0F2F5]'
          }`}
        >
          <ThumbsUp className={`w-4 h-4 shrink-0 ${isLiked ? 'fill-current' : ''}`} />
          <span className="whitespace-nowrap">{tx(language, isLiked ? 'Liked' : 'Like', 'লাইক')}</span>
        </button>

        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            disabled={action.disabled}
            onClick={() => void action.onClick()}
            className={`min-h-[36px] px-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-60 ${
              action.active
                ? 'bg-[#E7F3FF] text-[#1877F2] font-semibold hover:bg-[#DBEAFE]'
                : 'text-[#65676B] hover:bg-[#F0F2F5]'
            }`}
          >
            <span className="shrink-0 inline-flex items-center justify-center">{action.icon}</span>
            <span className="whitespace-nowrap">{action.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
