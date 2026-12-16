import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  Loader2,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { tx } from '../lib/i18n';
import { copyTextToClipboard } from '../lib/moneyReceiptExport';
import { downloadPDF } from '../lib/universalDownload';
import { getOfficialPrintableMeta } from '../lib/utils';
import { ConfirmModal } from './ConfirmModal';
import type { NoticeRecord } from '../types';

export async function exportOfficialNoticePdf(params: {
  elementId: string;
  notice: NoticeRecord;
  language: 'en' | 'bn';
  pushToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}): Promise<void> {
  const { elementId, notice, language, pushToast } = params;
  try {
    const safeTitle = (notice.title || 'Notice').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const outcome = await downloadPDF(elementId, `Notice_${safeTitle.slice(0, 48)}.pdf`, {
      orientation: 'portrait',
      marginMm: 12,
      minCaptureWidth: 680,
      dialogTitle: 'Open or Save Notice PDF',
    });
    if (outcome !== 'cancelled') {
      pushToast('success', tx(language, 'Downloaded successfully!', 'সফলভাবে ডাউনলোড হয়েছে!'));
    }
  } catch {
    pushToast(
      'error',
      tx(language, 'Could not generate Notice PDF.', 'নোটিশ PDF তৈরি করা যায়নি।')
    );
  }
}

export async function shareOrCopyNoticeText(params: {
  notice: NoticeRecord;
  schoolName: string;
  language: 'en' | 'bn';
  pushToast: (type: 'success' | 'error' | 'info', msg: string) => void;
  preferNativeShare?: boolean;
}): Promise<void> {
  const { notice, schoolName, language, pushToast, preferNativeShare = false } = params;
  const formatted = [
    schoolName,
    `Notice: ${notice.title}`,
    '',
    notice.body,
    notice.attachmentLabel ? `\nAttachment: ${notice.attachmentLabel}` : '',
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim();

  if (preferNativeShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `${schoolName} — ${notice.title}`,
        text: formatted,
      });
      return;
    } catch {
      // Fall back to clipboard copy when share sheet is dismissed or blocked
    }
  }

  const copied = await copyTextToClipboard(formatted);
  if (copied) {
    pushToast(
      'success',
      tx(language, 'Notice text copied to clipboard!', 'নোটিশের লেখা কপি করা হয়েছে!')
    );
  } else {
    pushToast(
      'error',
      tx(language, 'Could not copy notice text.', 'নোটিশের লেখা কপি করা যায়নি।')
    );
  }
}

interface NoticePostOptionsMenuProps {
  notice: NoticeRecord;
  cardElementId: string;
  downloading?: boolean;
  onDownloadPdf: () => void | Promise<void>;
}

export const NoticePostOptionsMenu: React.FC<NoticePostOptionsMenuProps> = ({
  notice,
  downloading = false,
  onDownloadPdf,
}) => {
  const {
    authUser,
    currentProfile,
    effectiveRole,
    language,
    settings,
    updateNotice,
    togglePinNotice,
    toggleArchiveNotice,
    deleteNotice,
    pushToast,
  } = useSchool();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyAction, setBusyAction] = useState<string>('');

  const [editTitle, setEditTitle] = useState(notice.title);
  const [editCategory, setEditCategory] = useState(notice.category || 'General');
  const [editPriority, setEditPriority] = useState<NoticeRecord['priority']>(
    notice.priority || 'normal'
  );
  const [editAttachment, setEditAttachment] = useState(notice.attachmentLabel || '');
  const [editBody, setEditBody] = useState(notice.body);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const currentUid = String(authUser?.uid || currentProfile?.uid || '').trim();
  const isAuthor = Boolean(currentUid && notice.authorId && notice.authorId === currentUid);
  const isAdminOrHeadteacher = ['headteacher', 'admin'].includes(effectiveRole);
  const canEditOrManage = isAdminOrHeadteacher || isAuthor;
  const schoolName = getOfficialPrintableMeta(settings).primaryName;

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [menuOpen]);

  const openEditModal = () => {
    setEditTitle(notice.title);
    setEditCategory(notice.category || 'General');
    setEditPriority(notice.priority || 'normal');
    setEditAttachment(notice.attachmentLabel || '');
    setEditBody(notice.body);
    setMenuOpen(false);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || !editBody.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await updateNotice(notice.id, {
        title: editTitle.trim(),
        category: editCategory,
        priority: editPriority,
        attachmentLabel: editAttachment.trim(),
        body: editBody.trim(),
      });
      setEditOpen(false);
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePinToggle = async () => {
    setBusyAction('pin');
    try {
      await togglePinNotice(notice);
      setMenuOpen(false);
    } finally {
      setBusyAction('');
    }
  };

  const handleArchiveToggle = async () => {
    setBusyAction('archive');
    try {
      await toggleArchiveNotice(notice);
      setMenuOpen(false);
    } finally {
      setBusyAction('');
    }
  };

  const handleCopyText = async () => {
    setMenuOpen(false);
    await shareOrCopyNoticeText({
      notice,
      schoolName,
      language,
      pushToast,
      preferNativeShare: false,
    });
  };

  const handleDownload = async () => {
    setMenuOpen(false);
    await onDownloadPdf();
  };

  const handleConfirmDelete = async () => {
    setBusyAction('delete');
    try {
      await deleteNotice(notice.id);
      setDeleteConfirmOpen(false);
    } finally {
      setBusyAction('');
    }
  };

  const categoryLabel = (cat: string) => {
    const map: Record<string, string> = {
      General: 'সাধারণ',
      Examination: 'পরীক্ষা',
      Administration: 'প্রশাসন',
      Holiday: 'ছুটি',
      Admission: 'ভর্তি',
    };
    return language === 'bn' ? map[cat] || cat : cat;
  };

  const renderMenuItems = () => (
    <div className="py-1.5 divide-y divide-gray-100">
      <div className="py-1 space-y-0.5">
        {canEditOrManage && (
          <button
            type="button"
            onClick={openEditModal}
            className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#050505] hover:bg-[#F0F2F5] rounded-xl flex items-center gap-3 transition-colors"
          >
            <span className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#050505] inline-flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">
                {tx(language, 'Edit Notice', 'নোটিশ সম্পাদনা করুন')}
              </span>
              <span className="block text-[11px] text-[#65676B]">
                {tx(language, 'Update title, category, or message', 'শিরোনাম, বিভাগ বা বিস্তারিত পরিবর্তন করুন')}
              </span>
            </span>
          </button>
        )}

        {canEditOrManage && (
          <button
            type="button"
            disabled={busyAction === 'pin'}
            onClick={() => void handlePinToggle()}
            className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#050505] hover:bg-[#F0F2F5] rounded-xl flex items-center gap-3 transition-colors disabled:opacity-60"
          >
            <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] inline-flex items-center justify-center shrink-0">
              {notice.isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">
                {notice.isPinned
                  ? tx(language, 'Unpin from Top', 'শীর্ষ থেকে আনপিন করুন')
                  : tx(language, 'Pin to Top', 'শীর্ষে পিন করুন')}
              </span>
              <span className="block text-[11px] text-[#65676B]">
                {notice.isPinned
                  ? tx(language, 'Remove from top of feed', 'ফিডের শীর্ষ থেকে সরান')
                  : tx(language, 'Keep this notice at the top of the feed', 'গুরুত্বপূর্ণ নোটিশ সবার উপরে রাখুন')}
              </span>
            </span>
          </button>
        )}

        {canEditOrManage && (
          <button
            type="button"
            disabled={busyAction === 'archive'}
            onClick={() => void handleArchiveToggle()}
            className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#050505] hover:bg-[#F0F2F5] rounded-xl flex items-center gap-3 transition-colors disabled:opacity-60"
          >
            <span className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#050505] inline-flex items-center justify-center shrink-0">
              {notice.status === 'archived' ? (
                <ArchiveRestore className="w-4 h-4" />
              ) : (
                <Archive className="w-4 h-4" />
              )}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">
                {notice.status === 'archived'
                  ? tx(language, 'Unarchive Notice', 'আর্কাইভ থেকে পুনরুদ্ধার')
                  : tx(language, 'Archive Notice', 'আর্কাইভ করুন')}
              </span>
              <span className="block text-[11px] text-[#65676B]">
                {notice.status === 'archived'
                  ? tx(language, 'Restore to active Notice Board', 'সক্রিয় নোটিশ বোর্ডে ফিরিয়ে আনুন')
                  : tx(language, 'Move to Archived notices', 'আর্কাইভ তালিকায় সংরক্ষণ করুন')}
              </span>
            </span>
          </button>
        )}

        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleDownload()}
          className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#050505] hover:bg-[#F0F2F5] rounded-xl flex items-center gap-3 transition-colors disabled:opacity-60"
        >
          <span className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#050505] inline-flex items-center justify-center shrink-0">
            {downloading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block font-semibold leading-tight">
              {tx(language, 'Download Official Notice PDF', 'অফিসিয়াল নোটিশ PDF ডাউনলোড')}
            </span>
            <span className="block text-[11px] text-[#65676B]">
              {tx(language, 'Save or print a printable PDF copy', 'প্রিন্টযোগ্য PDF কপি সংরক্ষণ করুন')}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyText()}
          className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#050505] hover:bg-[#F0F2F5] rounded-xl flex items-center gap-3 transition-colors"
        >
          <span className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#050505] inline-flex items-center justify-center shrink-0">
            <Copy className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold leading-tight">
              {tx(language, 'Copy Notice Text', 'নোটিশের লেখা কপি করুন')}
            </span>
            <span className="block text-[11px] text-[#65676B]">
              {tx(language, 'Copy title and message to clipboard', 'শিরোনাম ও মূল বার্তা ক্লিপবোর্ডে কপি করুন')}
            </span>
          </span>
        </button>
      </div>

      {canEditOrManage && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setDeleteConfirmOpen(true);
            }}
            className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#E41E3F] hover:bg-rose-50 rounded-xl flex items-center gap-3 transition-colors"
          >
            <span className="w-8 h-8 rounded-full bg-rose-50 text-[#E41E3F] inline-flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">
                {tx(language, 'Delete Notice', 'নোটিশ মুছে ফেলুন')}
              </span>
              <span className="block text-[11px] text-rose-500">
                {tx(language, 'Permanently remove this notice', 'এই নোটিশটি স্থায়ীভাবে মুছে ফেলুন')}
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div ref={menuContainerRef} className="no-print relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-label={tx(language, 'Post options', 'পোস্ট অপশন')}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] active:bg-[#E4E6EB] text-[#65676B] hover:text-[#050505] inline-flex items-center justify-center transition-colors"
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {/* Desktop Dropdown Menu (sm and up) */}
      {menuOpen && (
        <div
          role="menu"
          className="hidden sm:block absolute right-0 top-10 z-50 w-72 bg-white rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.16)] border border-gray-100 px-2 py-1"
        >
          {renderMenuItems()}
        </div>
      )}

      {/* Mobile Bottom Sheet Menu (below sm) */}
      {menuOpen && (
        <div
          className="sm:hidden fixed inset-0 z-[70] bg-black/45 flex items-end justify-center"
          onClick={() => setMenuOpen(false)}
        >
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-t-3xl shadow-2xl px-3 pt-2.5 pb-6 max-h-[82vh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-gray-300 mx-auto mb-2.5" />
            <div className="flex items-center justify-between px-2 pb-2 border-b border-gray-100">
              <span className="text-xs font-bold uppercase tracking-wider text-[#65676B]">
                {tx(language, 'Notice Options', 'নোটিশ অপশন')}
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label={tx(language, 'Close', 'বন্ধ করুন')}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] text-[#65676B] inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderMenuItems()}
          </div>
        </div>
      )}

      {/* Edit Notice Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#050505] flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#1877F2]" />
                {tx(language, 'Edit Notice', 'নোটিশ সম্পাদনা করুন')}
              </h3>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditOpen(false)}
                aria-label={tx(language, 'Close', 'বন্ধ করুন')}
                className="w-8 h-8 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] text-[#65676B] inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-4 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Notice Title', 'নোটিশের শিরোনাম')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F0F2F5] text-sm font-semibold text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                    {tx(language, 'Category', 'বিভাগ')}
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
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
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as NoticeRecord['priority'])}
                    className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs font-semibold text-[#050505]"
                  >
                    <option value="normal">{tx(language, 'Standard', 'সাধারণ')}</option>
                    <option value="important">{tx(language, 'Important', 'গুরুত্বপূর্ণ')}</option>
                    <option value="urgent">{tx(language, 'Urgent Notice', 'জরুরি নোটিশ')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Attachment Label (Optional)', 'সংযুক্তির বিবরণ (ঐচ্ছিক)')}
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={editAttachment}
                  onChange={(e) => setEditAttachment(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F0F2F5] text-xs text-[#050505]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#65676B] mb-1">
                  {tx(language, 'Notice Details', 'নোটিশের বিস্তারিত')}
                </label>
                <textarea
                  required
                  rows={5}
                  maxLength={4000}
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-[#F0F2F5] text-sm text-[#050505] focus:outline-none focus:ring-2 focus:ring-[#1877F2] resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditOpen(false)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] text-sm font-semibold transition-colors"
                >
                  {tx(language, 'Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || !editTitle.trim() || !editBody.trim()}
                  className="min-h-[40px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                >
                  {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                  {savingEdit
                    ? tx(language, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(language, 'Save Changes', 'পরিবর্তন সংরক্ষণ')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      <ConfirmModal
        open={deleteConfirmOpen}
        title={tx(language, 'Delete Notice Permanently?', 'নোটিশটি স্থায়ীভাবে মুছে ফেলবেন?')}
        message={tx(
          language,
          `Are you sure you want to permanently delete "${notice.title}"? This action cannot be undone.`,
          `আপনি কি নিশ্চিত যে "${notice.title}" নোটিশটি স্থায়ীভাবে মুছে ফেলতে চান? এটি আর পুনরুদ্ধার করা যাবে না।`
        )}
        confirmLabel={
          busyAction === 'delete'
            ? tx(language, 'Deleting...', 'মুছে ফেলা হচ্ছে...')
            : tx(language, 'Delete Permanently', 'স্থায়ীভাবে মুছুন')
        }
        cancelLabel={tx(language, 'Cancel', 'বাতিল')}
        onCancel={() => busyAction !== 'delete' && setDeleteConfirmOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
