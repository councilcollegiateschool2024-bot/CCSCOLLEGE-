import React, { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Download, Loader2, Megaphone, Paperclip, Pin, Send, Share2 } from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, tx } from '../../lib/i18n';
import { formatTimestamp, getOfficialPrintableMeta, getRoleLabel } from '../../lib/utils';
import { NoticePostLikeBar } from '../NoticePostLikeBar';
import {
  exportOfficialNoticePdf,
  NoticePostOptionsMenu,
  shareOrCopyNoticeText,
} from '../NoticePostOptionsMenu';
import type { NoticeRecord } from '../../types';

export const NoticesTab: React.FC = () => {
  const {
    effectiveRole,
    language,
    settings,
    schoolLogoUrl,
    notices,
    createNotice,
    toggleArchiveNotice,
    pushToast,
  } = useSchool();
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('General');
  const [priority, setPriority] = useState<NoticeRecord['priority']>('normal');
  const [attachmentLabel, setAttachmentLabel] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingNoticeId, setDownloadingNoticeId] = useState('');
  const [filter, setFilter] = useState<string>('All');
  const [visibleCount, setVisibleCount] = useState<number>(20);

  const canPost = ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole);
  const canManage = ['headteacher', 'admin'].includes(effectiveRole);

  const categoryLabel = (cat: string) => {
    const map: Record<string, string> = {
      All: 'সকল',
      General: 'সাধারণ',
      Examination: 'পরীক্ষা',
      Administration: 'প্রশাসন',
      Holiday: 'ছুটি',
      Admission: 'ভর্তি',
      Archived: 'আর্কাইভ',
    };
    return language === 'bn' ? map[cat] || cat : cat;
  };

  const priorityLabel = (p: NoticeRecord['priority']) => {
    if (p === 'urgent') return tx(language, 'Urgent Notice', 'জরুরি নোটিশ');
    if (p === 'important') return tx(language, 'Important', 'গুরুত্বপূর্ণ');
    return tx(language, 'Standard', 'সাধারণ');
  };

  const filteredNotices = useMemo(() => {
    const toIso = (ts: unknown): string => {
      if (!ts) return '';
      if (typeof ts === 'string') return ts;
      if (typeof ts === 'object') {
        const anyTs = ts as { toDate?: () => Date; seconds?: number };
        if (typeof anyTs.toDate === 'function') {
          try {
            return anyTs.toDate().toISOString();
          } catch {
            return '';
          }
        }
        if (typeof anyTs.seconds === 'number') {
          return new Date(anyTs.seconds * 1000).toISOString();
        }
      }
      return '';
    };
    return notices
      .filter((n) => {
        if (filter === 'Archived') return n.status === 'archived';
        if (n.status !== 'published') return false;
        if (filter === 'All') return true;
        return n.category === filter;
      })
      .sort((a, b) => {
        const aPin = a.isPinned ? 1 : 0;
        const bPin = b.isPinned ? 1 : 0;
        if (aPin !== bPin) return bPin - aPin;
        const at = toIso(a.updatedAt) || toIso(a.createdAt);
        const bt = toIso(b.updatedAt) || toIso(b.createdAt);
        return bt.localeCompare(at);
      });
  }, [filter, notices]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSubmitting(true);
    try {
      await createNotice({
        title,
        body,
        category,
        attachmentLabel,
        priority,
        isPinned,
      });
      setTitle('');
      setBody('');
      setAttachmentLabel('');
      setPriority('normal');
      setIsPinned(false);
      setComposerOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 pb-28">
      {/* Notice Composer */}
      {canPost && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-4">
          {!composerOpen ? (
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-white p-[1px] border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                <img
                  src={schoolLogoUrl}
                  alt={getOfficialPrintableMeta(settings).primaryName}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-contain"
                />
              </span>
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="flex-1 min-h-[42px] px-4 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] text-left text-sm text-[#65676B] transition-colors"
              >
                {tx(
                  language,
                  'Post an official notice for Council Collegiate School & College...',
                  'কাউন্সিল কলেজিয়েট স্কুল এন্ড কলেজের জন্য একটি অফিসিয়াল নোটিশ লিখুন...'
                )}
              </button>
            </div>
          ) : (
            <form onSubmit={handlePublish} className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#050505] flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-[#1877F2]" />
                  {tx(language, 'Publish Official Notice', 'অফিসিয়াল নোটিশ প্রকাশ করুন')}
                </h3>
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="text-xs font-semibold text-[#65676B] hover:text-[#050505]"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Notice Title', 'নোটিশের শিরোনাম')}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder=""
                  maxLength={200}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Notice Details', 'নোটিশের বিস্তারিত')}
                </label>
                <textarea
                  required
                  rows={4}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder=""
                  maxLength={4000}
                  className="w-full p-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] placeholder:text-[#65676B] focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Category', 'বিভাগ')}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
                  >
                    <option value="General">{categoryLabel('General')}</option>
                    <option value="Examination">{categoryLabel('Examination')}</option>
                    <option value="Administration">{categoryLabel('Administration')}</option>
                    <option value="Holiday">{categoryLabel('Holiday')}</option>
                    <option value="Admission">{categoryLabel('Admission')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Priority', 'গুরুত্ব')}
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as NoticeRecord['priority'])}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
                  >
                    <option value="normal">{tx(language, 'Standard Priority', 'সাধারণ গুরুত্ব')}</option>
                    <option value="important">{tx(language, 'Important', 'গুরুত্বপূর্ণ')}</option>
                    <option value="urgent">{tx(language, 'Urgent Notice', 'জরুরি নোটিশ')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Attachment Label (Optional)', 'সংযুক্তির বিবরণ (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={attachmentLabel}
                    onChange={(e) => setAttachmentLabel(e.target.value)}
                    placeholder=""
                    maxLength={160}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs text-[#050505] placeholder:text-[#65676B]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#050505] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPinned}
                    onChange={(e) => setIsPinned(e.target.checked)}
                    className="rounded border-[#CED0D4] text-[#1877F2] focus:ring-[#1877F2]"
                  />
                  {tx(language, 'Pin to top of Notice Board', 'নোটিশ বোর্ডের শীর্ষে পিন করুন')}
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  {submitting
                    ? tx(language, 'Publishing...', 'প্রকাশ হচ্ছে...')
                    : tx(language, 'Post Notice', 'নোটিশ প্রকাশ করুন')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Interactive Category Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        {['All', 'Examination', 'Administration', 'Holiday', 'Admission', 'General', 'Archived'].map(
          (cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setFilter(cat);
                setVisibleCount(20);
              }}
              className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                filter === cat
                  ? 'bg-[#1877F2] text-white'
                  : 'bg-white text-[#65676B] hover:bg-[#E4E6EB] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
              }`}
            >
              {categoryLabel(cat)}
            </button>
          )
        )}
      </div>

      {/* Notice Feed */}
      <div className="space-y-3">
        {filteredNotices.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-8 text-center text-sm text-[#65676B]">
            {tx(
              language,
              `No notices in ${filter}.`,
              `"${categoryLabel(filter)}" বিভাগে কোনো নোটিশ নেই।`
            )}
          </div>
        ) : (
          <>
            {filteredNotices.slice(0, visibleCount).map((notice) => {
            const cardId = `notice-card-${notice.id}`;
            const schoolMeta = getOfficialPrintableMeta(settings);
            const handleDownloadNoticePdf = async () => {
              setDownloadingNoticeId(notice.id);
              try {
                await exportOfficialNoticePdf({
                  elementId: cardId,
                  notice,
                  language,
                  pushToast,
                });
              } finally {
                setDownloadingNoticeId('');
              }
            };

            return (
              <article
                key={notice.id}
                id={cardId}
                className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
              >
                <div className="px-4 pt-4 pb-2 flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-white p-[1px] border border-[#D4A017] overflow-hidden inline-flex items-center justify-center shrink-0">
                    <img
                      src={schoolLogoUrl}
                      alt={schoolMeta.primaryName}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-contain"
                    />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold text-[#050505]">
                        {schoolMeta.primaryName}
                      </span>
                      {notice.isPinned && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1877F2]">
                          <Pin className="w-3.5 h-3.5 shrink-0" />
                          <span>{tx(language, 'Pinned', 'পিনকৃত')}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-medium text-[#475569] leading-snug mt-0.5">
                      {schoolMeta.locationLine}
                    </p>
                    <p className="text-[11px] font-medium font-mono-num text-[#65676B] leading-snug">
                      {schoolMeta.codesLine}
                    </p>
                    <p className="text-xs text-[#65676B] mt-0.5">
                      {notice.authorName} · {getRoleLabel(notice.authorRole as any, language)} ·{' '}
                      {formatTimestamp(notice.createdAt, language)}
                    </p>
                  </div>
                  <NoticePostOptionsMenu
                    notice={notice}
                    cardElementId={cardId}
                    downloading={downloadingNoticeId === notice.id}
                    onDownloadPdf={handleDownloadNoticePdf}
                  />
                </div>

                <div className="px-4 py-2 space-y-2">
                  <h3 className="text-base font-bold text-[#050505] leading-snug">{notice.title}</h3>
                  <p className="text-sm text-[#050505]/90 leading-relaxed whitespace-pre-line">
                    {notice.body}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-[#65676B] flex-wrap pt-1">
                    <span className="font-semibold text-[#1877F2]">
                      {categoryLabel(notice.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {notice.status === 'archived'
                        ? tx(language, 'Archived', 'আর্কাইভকৃত')
                        : priorityLabel(notice.priority)}
                    </span>
                    {notice.attachmentLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#050505] font-medium">
                          <Paperclip className="w-3.5 h-3.5 text-[#65676B]" />
                          {notice.attachmentLabel}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-1">
                  <NoticePostLikeBar
                    postType="notice"
                    postId={notice.id}
                    likedBy={notice.likedBy}
                    likesCount={notice.likesCount}
                    actions={[
                      {
                        key: 'download-pdf',
                        label:
                          downloadingNoticeId === notice.id
                            ? tx(language, 'Generating...', 'তৈরি হচ্ছে...')
                            : tx(language, 'Download PDF', 'PDF ডাউনলোড'),
                        icon:
                          downloadingNoticeId === notice.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          ),
                        disabled: downloadingNoticeId === notice.id,
                        onClick: handleDownloadNoticePdf,
                      },
                      canManage
                        ? {
                            key: 'archive',
                            label:
                              notice.status === 'published'
                                ? tx(language, 'Archive', 'আর্কাইভ')
                                : tx(language, 'Restore', 'পুনরুদ্ধার'),
                            icon:
                              notice.status === 'published' ? (
                                <Archive className="w-4 h-4" />
                              ) : (
                                <ArchiveRestore className="w-4 h-4" />
                              ),
                            onClick: () => void toggleArchiveNotice(notice),
                          }
                        : {
                            key: 'share',
                            label: tx(language, 'Share', 'শেয়ার'),
                            icon: <Share2 className="w-4 h-4" />,
                            onClick: () =>
                              void shareOrCopyNoticeText({
                                notice,
                                schoolName: schoolMeta.primaryName,
                                language,
                                pushToast,
                                preferNativeShare: true,
                              }),
                          },
                    ]}
                  />
                </div>
              </article>
            );
          })}
            {filteredNotices.length > visibleCount && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 20)}
                  className="min-h-[40px] px-5 rounded-xl bg-white hover:bg-[#F0F2F5] border border-[#CED0D4] text-xs font-extrabold text-[#1877F2] shadow-xs transition-colors cursor-pointer"
                >
                  {tx(
                    language,
                    `Load More (${filteredNotices.length - visibleCount} remaining)`,
                    `আরও দেখুন (বাকি ${fmtDigits(filteredNotices.length - visibleCount, 'bn')}টি)`
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
