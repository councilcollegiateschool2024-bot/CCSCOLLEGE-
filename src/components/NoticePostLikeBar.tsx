import React, { useState } from 'react';
import { ThumbsUp } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { fmtDigits, tx } from '../lib/i18n';

interface NoticePostLikeBarProps {
  postType: 'notice' | 'exam_routine';
  postId: string;
  likedBy?: string[];
  likesCount?: number;
  rightSlot?: React.ReactNode;
}

export const NoticePostLikeBar: React.FC<NoticePostLikeBarProps> = ({
  postType,
  postId,
  likedBy,
  likesCount,
  rightSlot,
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

  return (
    <div className="px-3 py-1.5 border-t border-[#E4E6EB] flex items-center justify-between gap-2 bg-white">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          disabled={busy || !actorUid}
          onClick={() => void handleToggle()}
          aria-pressed={isLiked}
          className={`min-h-[36px] px-3 rounded-lg text-xs inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
            isLiked
              ? 'bg-[#E7F3FF] text-[#1877F2] font-bold hover:bg-[#DBEAFE]'
              : 'text-[#65676B] font-semibold hover:bg-[#F0F2F5]'
          }`}
        >
          <ThumbsUp className={`w-4 h-4 shrink-0 ${isLiked ? 'fill-current' : ''}`} />
          <span>{tx(language, isLiked ? 'Liked' : 'Like', 'লাইক')}</span>
        </button>

        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#65676B] font-mono-num">
          {count > 0 && (
            <span
              className="w-4 h-4 rounded-full bg-[#1877F2] text-white inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <ThumbsUp className="w-2.5 h-2.5 fill-current" />
            </span>
          )}
          <span className={isLiked ? 'text-[#1877F2]' : 'text-[#65676B]'}>{countLabel}</span>
        </div>
      </div>

      {rightSlot && <div className="flex items-center gap-1.5 shrink-0">{rightSlot}</div>}
    </div>
  );
};
