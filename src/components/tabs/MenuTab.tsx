import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  FileBadge,
  FileSpreadsheet,
  GraduationCap,
  LogOut,
  Megaphone,
  QrCode,
  RefreshCw,
  Settings,
  UserPlus,
  Users,
} from 'lucide-react';
import { useSchool } from '../../context/SchoolContext';
import { fmtDigits, tx } from '../../lib/i18n';
import { canAccessShortcut, getUiText } from '../../lib/utils';
import { type SubPageId, type TabId } from '../../types';
import { ConfirmModal } from '../ConfirmModal';
import { OfficialSchoolProfileCard } from '../OfficialSchoolProfileCard';
import {
  SettingsDrilldownView,
  type SettingsPageKey,
} from '../settings/SettingsDrilldownView';

interface MenuTabProps {
  onNavigateTab?: (tab: TabId) => void;
  onOpenSubPage: (page: SubPageId) => void;
  openChangePasswordNonce?: number;
  openPersonalInfoNonce?: number;
  onConsumeSettingsJump?: () => void;
  onSettingsActiveChange?: (active: boolean) => void;
}

interface SettingsHistoryState {
  ccsSettingsView?: 'home' | 'page';
  page?: SettingsPageKey;
}

export const MenuTab: React.FC<MenuTabProps> = ({
  onNavigateTab,
  onOpenSubPage,
  openChangePasswordNonce = 0,
  openPersonalInfoNonce = 0,
  onConsumeSettingsJump,
  onSettingsActiveChange,
}) => {
  const {
    authUser,
    authSigningIn,
    currentProfile,
    effectiveRole,
    language,
    users,
    siblingAccounts,
    switchSiblingAccount,
    appUpdateStatus,
    checkAndApplyAppUpdate,
    logout,
  } = useSchool();

  const t = getUiText(language);
  const [aboutSchoolOpen, setAboutSchoolOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeSettingsPage, setActiveSettingsPage] = useState<SettingsPageKey | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const aboutPanelRef = useRef<HTMLDivElement | null>(null);
  const settingsOpenRef = useRef(settingsOpen);
  const activeSettingsPageRef = useRef(activeSettingsPage);

  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
    activeSettingsPageRef.current = activeSettingsPage;
  }, [settingsOpen, activeSettingsPage]);

  // Notify App shell so Settings renders as a true full-page drill-down without stacked headers
  useEffect(() => {
    onSettingsActiveChange?.(settingsOpen);
    return () => {
      onSettingsActiveChange?.(false);
    };
  }, [settingsOpen, onSettingsActiveChange]);

  const scrollTopInstant = () => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  // Level 1: Open Settings Home (Menu -> Settings Home)
  const openSettingsHome = useCallback(() => {
    setAboutSchoolOpen(false);
    if (!settingsOpenRef.current) {
      try {
        window.history.pushState({ ccsSettingsView: 'home' } satisfies SettingsHistoryState, '');
      } catch {
        // ignore restricted history environments
      }
    }
    setSettingsOpen(true);
    setActiveSettingsPage(null);
    scrollTopInstant();
  }, []);

  // Level 2: Open Specific Setting Screen (Settings Home -> Page)
  const openSettingsPage = useCallback((page: SettingsPageKey) => {
    setAboutSchoolOpen(false);
    try {
      if (!settingsOpenRef.current) {
        window.history.pushState({ ccsSettingsView: 'home' } satisfies SettingsHistoryState, '');
      }
      if (activeSettingsPageRef.current !== page) {
        window.history.pushState(
          { ccsSettingsView: 'page', page } satisfies SettingsHistoryState,
          ''
        );
      }
    } catch {
      // ignore restricted history environments
    }
    setSettingsOpen(true);
    setActiveSettingsPage(page);
    scrollTopInstant();
  }, []);

  // Back from Level 2 Specific Setting -> Level 1 Settings Home
  const handleBackFromSettingsPage = useCallback(() => {
    const state = window.history.state as SettingsHistoryState | null;
    if (state?.ccsSettingsView === 'page') {
      window.history.back();
      return;
    }
    setActiveSettingsPage(null);
    scrollTopInstant();
  }, []);

  // Back from Level 1 Settings Home -> Main Menu
  const handleBackToMenu = useCallback(() => {
    const state = window.history.state as SettingsHistoryState | null;
    if (state?.ccsSettingsView === 'home') {
      window.history.back();
      return;
    }
    setActiveSettingsPage(null);
    setSettingsOpen(false);
    scrollTopInstant();
  }, []);

  // Browser / Android hardware & gesture Back button integration (popstate)
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as SettingsHistoryState | null;
      if (state?.ccsSettingsView === 'page' && state.page) {
        setAboutSchoolOpen(false);
        setSettingsOpen(true);
        setActiveSettingsPage(state.page);
        scrollTopInstant();
      } else if (state?.ccsSettingsView === 'home') {
        setAboutSchoolOpen(false);
        setSettingsOpen(true);
        setActiveSettingsPage(null);
        scrollTopInstant();
      } else if (settingsOpenRef.current) {
        setActiveSettingsPage(null);
        setSettingsOpen(false);
        scrollTopInstant();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const onConsumeSettingsJumpRef = useRef(onConsumeSettingsJump);
  onConsumeSettingsJumpRef.current = onConsumeSettingsJump;
  const lastConsumedPasswordNonceRef = useRef(0);
  const lastConsumedPersonalNonceRef = useRef(0);

  // Direct jump shortcuts from Profile or Default Password banner
  useEffect(() => {
    if (openChangePasswordNonce === 0) {
      lastConsumedPasswordNonceRef.current = 0;
      return;
    }
    if (lastConsumedPasswordNonceRef.current !== openChangePasswordNonce) {
      lastConsumedPasswordNonceRef.current = openChangePasswordNonce;
      openSettingsPage('password_security');
      onConsumeSettingsJumpRef.current?.();
    }
  }, [openChangePasswordNonce, openSettingsPage]);

  useEffect(() => {
    if (openPersonalInfoNonce === 0) {
      lastConsumedPersonalNonceRef.current = 0;
      return;
    }
    if (lastConsumedPersonalNonceRef.current !== openPersonalInfoNonce) {
      lastConsumedPersonalNonceRef.current = openPersonalInfoNonce;
      openSettingsPage('personal_info');
      onConsumeSettingsJumpRef.current?.();
    }
  }, [openPersonalInfoNonce, openSettingsPage]);

  const canEditSettings = effectiveRole === 'headteacher' || effectiveRole === 'admin';
  const pendingUsersCount = users.filter((u) => u.status === 'pending').length;

  const handleToggleAboutSchool = () => {
    setAboutSchoolOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => {
          aboutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
      return next;
    });
  };

  // STRICT SINGLE-VIEW DRILL-DOWN: When Settings is open, hide the Menu grid completely
  // and render ONLY Settings Home (activeSettingsPage === null) or the selected Setting screen
  if (settingsOpen) {
    return (
      <SettingsDrilldownView
        activePage={activeSettingsPage}
        onSelectPage={openSettingsPage}
        onBackFromPage={handleBackFromSettingsPage}
        onBackToMenu={handleBackToMenu}
        onOpenSubPage={(page) => {
          setActiveSettingsPage(null);
          setSettingsOpen(false);
          onOpenSubPage(page);
        }}
      />
    );
  }

  // Single Unified Menu Grid — ordered by daily usage frequency (top to bottom), strictly role-filtered
  const unifiedMenuItems: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    visible: boolean;
    active?: boolean;
    badgeCount?: number;
  }> = [
    {
      id: 'attendance',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Attendance', 'আমার হাজিরা')
          : t.takeAttendance,
      icon: <CalendarCheck className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: () => onNavigateTab?.('attendance'),
      visible: true,
    },
    {
      id: 'qr_scanner',
      label: tx(language, 'QR Scanner', 'QR স্ক্যানার'),
      icon: <QrCode className="w-5 h-5 text-sky-600 shrink-0" />,
      onClick: () =>
        onNavigateTab ? onNavigateTab('qr_scanner') : onOpenSubPage('qr_scanner'),
      visible: canAccessShortcut(effectiveRole, 'qr_scanner'),
    },
    {
      id: 'notices',
      label: ['headteacher', 'assistant_headteacher', 'admin', 'teacher'].includes(effectiveRole)
        ? t.postNotice
        : tx(language, 'Notice Board', 'নোটিশ বোর্ড'),
      icon: <Megaphone className="w-5 h-5 text-amber-600 shrink-0" />,
      onClick: () => onOpenSubPage('notices'),
      visible: canAccessShortcut(effectiveRole, 'notices'),
    },
    {
      id: 'leaves',
      label: tx(language, 'Leave Applications', 'ছুটির আবেদন'),
      icon: <CalendarClock className="w-5 h-5 text-pink-600 shrink-0" />,
      onClick: () => onOpenSubPage('leaves'),
      visible: canAccessShortcut(effectiveRole, 'leaves'),
    },
    {
      id: 'govt_holidays',
      label: tx(language, 'Gov. Holiday List', 'সরকারি ছুটির তালিকা'),
      icon: <CalendarDays className="w-5 h-5 text-emerald-600 shrink-0" />,
      onClick: () => onOpenSubPage('govt_holidays'),
      visible: canAccessShortcut(effectiveRole, 'govt_holidays'),
    },
    {
      id: 'results',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Results', 'আমার ফলাফল')
          : tx(language, 'Results & Marksheet', 'ফলাফল ও মার্কশিট'),
      icon: <FileSpreadsheet className="w-5 h-5 text-amber-600 shrink-0" />,
      onClick: () => onOpenSubPage('results'),
      visible: canAccessShortcut(effectiveRole, 'results'),
    },
    {
      id: 'admission',
      label:
        effectiveRole === 'student'
          ? tx(language, 'New Admission', 'নতুন ভর্তি')
          : tx(language, 'Admission', 'ভর্তি'),
      icon: <UserPlus className="w-5 h-5 text-rose-600 shrink-0" />,
      onClick: () => onOpenSubPage('admission'),
      visible: canAccessShortcut(effectiveRole, 'admission'),
    },
    {
      id: 'exam_routine',
      label:
        effectiveRole === 'student'
          ? tx(language, 'Exam Routine', 'পরীক্ষার রুটিন')
          : tx(language, 'Exam Schedule', 'পরীক্ষার সময়সূচি'),
      icon: <CalendarDays className="w-5 h-5 text-violet-600 shrink-0" />,
      onClick: () => onOpenSubPage('exam_routine'),
      visible: canAccessShortcut(effectiveRole, 'exam_routine'),
    },
    {
      id: 'admit_card',
      label:
        effectiveRole === 'student'
          ? tx(language, 'My Admit Card', 'আমার প্রবেশপত্র')
          : t.admitCard,
      icon: <FileBadge className="w-5 h-5 text-indigo-600 shrink-0" />,
      onClick: () => onOpenSubPage('admit_card'),
      visible: canAccessShortcut(effectiveRole, 'admit_card'),
    },
    {
      id: 'students',
      label: tx(language, 'Students', 'শিক্ষার্থী'),
      icon: <GraduationCap className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: () => onOpenSubPage('students'),
      visible: canAccessShortcut(effectiveRole, 'students'),
    },
    {
      id: 'staff',
      label: tx(language, 'Teachers & Staff', 'শিক্ষক ও কর্মচারী'),
      icon: <Users className="w-5 h-5 text-emerald-600 shrink-0" />,
      onClick: () => onOpenSubPage('staff'),
      visible: canAccessShortcut(effectiveRole, 'staff'),
    },
    {
      id: 'certificates',
      label: tx(language, 'Certificates', 'সনদপত্র'),
      icon: <Award className="w-5 h-5 text-orange-600 shrink-0" />,
      onClick: () => onOpenSubPage('certificates'),
      visible: canAccessShortcut(effectiveRole, 'certificates'),
    },
    {
      id: 'about_school',
      label: tx(language, 'About School', 'প্রতিষ্ঠানের তথ্য'),
      icon: <Building2 className="w-5 h-5 text-amber-700 shrink-0" />,
      onClick: handleToggleAboutSchool,
      visible: true,
      active: aboutSchoolOpen,
    },
    {
      id: 'settings',
      label: tx(language, 'Settings', 'সেটিংস'),
      icon: <Settings className="w-5 h-5 text-[#1877F2] shrink-0" />,
      onClick: openSettingsHome,
      visible: true,
      badgeCount: canEditSettings && pendingUsersCount > 0 ? pendingUsersCount : 0,
    },
    {
      id: 'app_update',
      label:
        appUpdateStatus === 'checking'
          ? tx(language, 'Checking for updates...', 'আপডেট খোঁজা হচ্ছে...')
          : appUpdateStatus === 'updated'
            ? tx(language, 'Updated to latest', 'সর্বশেষ সংস্করণে আপডেট')
            : tx(language, 'Update App', 'অ্যাপ আপডেট'),
      icon:
        appUpdateStatus === 'updated' ? (
          <Check className="w-5 h-5 text-emerald-600 shrink-0" />
        ) : (
          <RefreshCw
            className={`w-5 h-5 text-[#1877F2] shrink-0 ${
              appUpdateStatus === 'checking' ? 'animate-spin' : ''
            }`}
          />
        ),
      onClick: () => void checkAndApplyAppUpdate(),
      visible: true,
      active: appUpdateStatus !== 'idle',
    },
  ].filter((item) => item.visible);

  return (
    <div className="space-y-4 pb-28 w-full max-w-full">
      {/* Quick One-Tap Sibling / Linked Account Switcher (Siblings or Teacher + Children Sharing One Mobile) */}
      {siblingAccounts.length > 1 && (
        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3.5 space-y-2.5 border border-blue-100">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-[#E7F3FF] text-[#1877F2] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-xs font-extrabold text-[#050505]">
                  {tx(
                    language,
                    'Switch Sibling / Linked Account',
                    'ভাই-বোন / যুক্ত অ্যাকাউন্ট পরিবর্তন'
                  )}
                </h3>
                <p className="text-[11px] text-[#65676B]">
                  {tx(
                    language,
                    'Tap a profile to switch dashboards without logging out',
                    'লগআউট না করেই অন্য যুক্ত প্রোফাইলের ড্যাশবোর্ডে যান'
                  )}
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {siblingAccounts.map((sib) => {
              const isActive = sib.uid === currentProfile?.uid;
              const isNonStudent = Boolean(sib.role && sib.role !== 'student');
              const roleTag =
                sib.role === 'headteacher'
                  ? tx(language, 'Headteacher', 'প্রধান শিক্ষক')
                  : sib.role === 'assistant_headteacher'
                    ? tx(language, 'Asst. Headteacher', 'সহকারী প্রধান শিক্ষক')
                    : sib.role === 'admin'
                      ? tx(language, 'Admin', 'অ্যাডমিন')
                      : sib.role === 'accountant'
                        ? tx(language, 'Accountant', 'হিসাবরক্ষক')
                        : sib.role === 'staff'
                          ? tx(language, 'Staff', 'কর্মচারী')
                          : sib.role === 'teacher'
                            ? tx(language, 'Teacher', 'শিক্ষক')
                            : tx(language, 'Student', 'শিক্ষার্থী');
              const detailLine = isNonStudent
                ? sib.designation || roleTag
                : [
                    sib.className ? `${tx(language, 'Class', 'শ্রেণি')} ${sib.className}` : '',
                    sib.rollNumber
                      ? `${tx(language, 'Roll', 'রোল')} ${fmtDigits(sib.rollNumber, language)}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || roleTag;
              return (
                <button
                  key={sib.uid}
                  type="button"
                  disabled={authSigningIn || isActive}
                  onClick={() => {
                    if (!isActive) void switchSiblingAccount(sib.uid);
                  }}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-all ${
                    isActive
                      ? 'bg-[#E7F3FF] border-[#1877F2] text-[#1877F2]'
                      : 'bg-[#F8FAFC] hover:bg-[#F0F2F5] border-[#E4E6EB] text-[#050505]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {sib.avatarUrl ? (
                      <img
                        src={sib.avatarUrl}
                        alt={sib.fullName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover border border-[#CBD5E1] shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        {sib.fullName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-bold truncate">{sib.fullName}</p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                            isNonStudent
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-blue-100 text-[#0B3B8C]'
                          }`}
                        >
                          {roleTag}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#65676B] truncate">{detailLine}</p>
                    </div>
                  </div>
                  {isActive ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-[#1877F2] shrink-0">
                      <Check className="w-3.5 h-3.5" />
                      {tx(language, 'Active', 'সক্রিয়')}
                    </span>
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#65676B] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Unified 2-Column Menu Grid */}
      <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)] p-3">
        <div className="grid grid-cols-2 gap-2.5">
          {unifiedMenuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-expanded={item.id === 'about_school' ? aboutSchoolOpen : undefined}
              className={`w-full min-w-0 min-h-[52px] px-3.5 py-3 rounded-xl border active:scale-[0.98] transition-all flex items-center gap-2.5 text-left ${
                item.active
                  ? 'bg-[#E7F3FF] border-[#1877F2]/40 ring-1 ring-[#1877F2]'
                  : 'bg-gray-100/90 border-gray-200/80 hover:bg-gray-200/70'
              }`}
            >
              {item.icon}
              <span className="text-[13.5px] sm:text-[14px] font-semibold text-[#050505] leading-snug break-words flex-1">
                {item.label}
              </span>
              {item.badgeCount ? (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold inline-flex items-center justify-center shrink-0">
                  {fmtDigits(item.badgeCount, language)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Expandable Inline Panel: About School */}
      {aboutSchoolOpen && (
        <div
          ref={aboutPanelRef}
          className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
        >
          <div className="px-4 py-3 border-b border-[#E4E6EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </span>
              <p className="text-sm font-bold text-[#050505] truncate">
                {tx(language, 'About School', 'প্রতিষ্ঠানের তথ্য')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAboutSchoolOpen(false)}
              className="text-xs font-bold text-[#1877F2] hover:underline shrink-0"
            >
              {tx(language, 'Close', 'বন্ধ করুন')}
            </button>
          </div>
          <OfficialSchoolProfileCard embedded />
        </div>
      )}

      {/* Economic Account — Placed Right Above Logout (Admin & Headteacher Only) */}
      {authUser && canAccessShortcut(effectiveRole, 'economic_account') && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onOpenSubPage('economic_account')}
            className="w-full min-h-[56px] px-4 py-3 rounded-xl bg-gradient-to-r from-[#0B3B8C] to-[#1252B8] hover:from-[#092F70] hover:to-[#0E4399] active:scale-[0.99] text-white border border-[#0B3B8C]/20 font-semibold text-[14px] flex items-center justify-between gap-3 transition-all shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5 text-amber-300" />
              </div>
              <div className="text-left min-w-0">
                <p className="font-bold text-[14.5px] leading-tight truncate">
                  {tx(language, 'Economic Account', 'অর্থনৈতিক হিসাব (Economic Account)')}
                </p>
                <p className="text-[11px] text-blue-100/90 truncate">
                  {tx(
                    language,
                    'Student Fees, School Expenses & Net Balance',
                    'শিক্ষার্থী ফি, স্কুল খরচ ও নিট হিসাব'
                  )}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-white/80 shrink-0" />
          </button>
        </div>
      )}

      {/* Full-Width Logout Button at the Very Bottom */}
      {authUser && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-red-50 hover:bg-red-100/80 active:scale-[0.99] text-red-600 border border-red-100 font-semibold text-[14px] flex items-center justify-center gap-2 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            <span>{t.logOut}</span>
          </button>
        </div>
      )}

      {/* Log Out Confirmation Modal */}
      <ConfirmModal
        open={logoutConfirmOpen}
        title={tx(language, 'Log Out', 'লগ আউট')}
        message={tx(
          language,
          'Are you sure you want to log out? Your saved school records will remain safely stored.',
          'আপনি কি নিশ্চিতভাবে লগ আউট করতে চান? আপনার সংরক্ষিত বিদ্যালয়ের তথ্য নিরাপদে সংরক্ষিত থাকবে।'
        )}
        confirmLabel={tx(language, 'Log Out', 'লগ আউট')}
        destructive={true}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={async () => {
          setLogoutConfirmOpen(false);
          await logout();
        }}
      />
    </div>
  );
};
