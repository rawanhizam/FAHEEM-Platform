import React, { useEffect, useState } from 'react';
import {
  Home,
  BookOpen,
  ClipboardCheck,
  Sparkles,
  CalendarDays,
  BarChart3,
  Users,
  Settings,
  Bell,
  BellOff,
  ChevronDown,
  ChevronLeft,
  LogOut,
  Menu,
  X,
  ArrowRightLeft,
  MessageSquare,
  Library,
  Scissors,
  User,
  LayoutDashboard,
  Layers,
  CreditCard,
  Activity,
  Sliders,
  Workflow,
  Bot,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Award,
  TrendingUp,
  ListChecks,
  FileText,
  Box,
} from 'lucide-react';
import {
  AppNotification,
  AuthUser,
  BreadcrumbItem,
  LinkedStudent,
  SyncState,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmDialog } from './ConfirmDialog';
import { BrandLogo } from './BrandLogo';

export type NavSection =
  | 'admin_dashboard'
  | 'admin_assistant'
  | 'admin_certificates'
  | 'admin_reports'
  | 'admin_classes'
  | 'admin_curriculum'
  | 'admin_subscriptions'
  | 'admin_activity'
  | 'admin_system'
  | 'content_dashboard'
  | 'content_pipeline'
  | 'ai_agent'
  | 'workspace'
  | 'subjects'
  | 'library_3d'
  | 'manage_3d_library'
  | 'textbook_studio'
  | 'library'
  | 'assessments'
  | 'schedule'
  | 'analytics'
  | 'certificates'
  | 'student_reports'
  | 'profile'
  | 'guardian'
  | 'guardian_schedule'
  | 'guardian_exams'
  | 'guardian_grades'
  | 'guardian_evaluations'
  | 'guardian_progress'
  | 'guardian_reports'
  | 'guardian_analytics'
  | 'support'
  | 'users'
  | 'settings';

const SIDEBAR_COLLAPSE_KEY = 'faheem_sidebar_collapsed_v1';

interface SidebarNavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface SidebarNavGroup {
  title: string;
  items: SidebarNavItem[];
}

interface SidebarAndHeaderProps {
  user: AuthUser;
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  breadcrumbs?: BreadcrumbItem[];
  syncState?: SyncState;
  onRetrySync?: () => void;
  notifications: AppNotification[];
  onMarkNotificationRead: (id: number) => void;
  onMarkAllNotificationsRead: () => void;
  onNavigateFromNotification: (notif: AppNotification) => void;
  linkedStudents: LinkedStudent[];
  selectedGuardianChildId?: number | null;
  onSelectGuardianChild?: (studentId: number) => void;
  onSwitchStudent: (studentId: number, pin?: string) => Promise<void>;
  onExitStudentMode: () => Promise<void>;
  onLogout: () => Promise<void> | void;
  children: React.ReactNode;
}

export const SidebarAndHeader: React.FC<SidebarAndHeaderProps> = ({
  user,
  activeNav,
  onSelectNav,
  breadcrumbs,
  syncState,
  onRetrySync,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNavigateFromNotification,
  linkedStudents,
  selectedGuardianChildId,
  onSelectGuardianChild,
  onSwitchStudent,
  onExitStudentMode,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [pinPromptStudent, setPinPromptStudent] = useState<LinkedStudent | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [collapsed]);

  const isAdmin = user.roles.includes('admin');
  const isContentManager = user.roles.includes('content_manager');
  const isEditor = isAdmin || isContentManager;
  const isGuardian = user.roles.includes('guardian');
  const isLearner = user.roles.includes('learner');
  const isGuardianOnly = isGuardian && !isAdmin && !isContentManager && !isLearner;
  const isActingAsStudent = !isGuardianOnly && isGuardian && user.activeStudentId !== null;
  const hasStudentProfile = !isGuardianOnly && user.activeStudentId !== null;
  const notificationsEnabled = user.notificationsEnabled !== false;

  const activeChild = linkedStudents.find((s) => s.id === user.activeStudentId);
  const unreadCount = notificationsEnabled
    ? notifications.filter((n) => !n.isRead).length
    : 0;
  const urgentAlerts =
    notificationsEnabled && !isEditor && user.activeStudentId !== null
      ? notifications
          .filter((n) => !n.isRead && (n.type === 'schedule' || n.type === 'assessment'))
          .sort((a, b) => {
            const aTimed = a.dedupeKey ? 1 : 0;
            const bTimed = b.dedupeKey ? 1 : 0;
            if (aTimed !== bTimed) return bTimed - aTimed;
            const aScore = a.type === 'assessment' ? 2 : 1;
            const bScore = b.type === 'assessment' ? 2 : 1;
            return bScore - aScore;
          })
          .slice(0, 2)
      : [];

  // Role-structured navigation groups
  const navGroups: SidebarNavGroup[] = [];

  if (isAdmin && !isActingAsStudent) {
    navGroups.push({
      title: 'إدارة المنصة',
      items: [
        { id: 'admin_dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
        { id: 'admin_assistant', label: 'المساعد الإداري الذكي', icon: Sparkles },
        { id: 'admin_certificates', label: 'إدارة الشهادات', icon: Award },
        { id: 'admin_reports', label: 'التقارير والتحليلات', icon: BarChart3 },
        { id: 'users', label: 'المستخدمون والأدوار', icon: Users },
        { id: 'admin_classes', label: 'الصفوف والفصول', icon: Layers },
        { id: 'admin_curriculum', label: 'المناهج والمواد', icon: BookOpen },
        { id: 'admin_subscriptions', label: 'الاشتراكات والخطط', icon: CreditCard },
        { id: 'admin_activity', label: 'النشاط والسجلات', icon: Activity },
        { id: 'admin_system', label: 'إعدادات النظام', icon: Sliders },
      ],
    });
    navGroups.push({
      title: 'إنتاج المحتوى الذكي',
      items: [
        { id: 'content_pipeline', label: 'خط إنتاج المحتوى', icon: Workflow },
        { id: 'manage_3d_library', label: 'مكتبة النماذج 3D', icon: Box },
        { id: 'assessments', label: 'الاختبارات الذكية', icon: ClipboardCheck },
        { id: 'schedule', label: 'جداول الحصص الذكية', icon: CalendarDays },
        { id: 'ai_agent', label: 'وكيل الإدارة الذكي', icon: Bot },
      ],
    });
  } else if (isContentManager && !isActingAsStudent) {
    navGroups.push({
      title: 'مساحة مدير المحتوى',
      items: [
        { id: 'content_dashboard', label: 'لوحة مدير المحتوى', icon: LayoutDashboard },
        { id: 'content_pipeline', label: 'خط إنتاج المحتوى', icon: Workflow },
        { id: 'textbook_studio', label: 'تقسيم الكتب الذكي', icon: Scissors },
        { id: 'library', label: 'المكتبة التعليمية', icon: Library },
        { id: 'manage_3d_library', label: 'مكتبة النماذج 3D', icon: Box },
        { id: 'assessments', label: 'الاختبارات والبنك', icon: ClipboardCheck },
        { id: 'ai_agent', label: 'وكيل الإدارة الذكي', icon: Bot },
      ],
    });
    navGroups.push({
      title: 'المتابعة والإعدادات',
      items: [
        { id: 'schedule', label: 'الجداول والحصص', icon: CalendarDays },
        { id: 'analytics', label: 'التحليلات والأداء', icon: BarChart3 },
        { id: 'support', label: 'رسائل أولياء الأمور', icon: MessageSquare },
        { id: 'settings', label: 'الإعدادات', icon: Settings },
      ],
    });
  } else if (isGuardianOnly) {
    // Dedicated Guardian Monitoring Navigation (strictly read-only monitoring, zero student learning tools)
    navGroups.push({
      title: 'متابعة الأبناء',
      items: [
        { id: 'guardian', label: 'أبنائي وبياناتهم', icon: Users },
        { id: 'guardian_schedule', label: 'الجداول الدراسية', icon: CalendarDays },
        { id: 'guardian_exams', label: 'مواعيد الاختبارات', icon: Clock },
        { id: 'guardian_grades', label: 'الدرجات والنتائج', icon: Award },
      ],
    });
    navGroups.push({
      title: 'الأداء والتقارير',
      items: [
        { id: 'guardian_evaluations', label: 'التقييمات والمستوى', icon: TrendingUp },
        { id: 'guardian_progress', label: 'الواجبات والإنجاز', icon: ListChecks },
        { id: 'guardian_analytics', label: 'التقارير والتحليلات', icon: BarChart3 },
        { id: 'guardian_reports', label: 'التقارير والإشعارات', icon: FileText },
      ],
    });
    navGroups.push({
      title: 'الحساب والتواصل',
      items: [
        { id: 'support', label: 'التواصل مع الإدارة', icon: MessageSquare },
        { id: 'settings', label: 'الإعدادات', icon: Settings },
      ],
    });
  } else {
    // Student preserved navigation (100% unchanged + dedicated Reports & Analytics)
    const items: SidebarNavItem[] = [
      { id: 'workspace', label: 'المساعد الذكي', icon: Sparkles },
      { id: 'subjects', label: 'المواد والدروس', icon: BookOpen },
      { id: 'library_3d', label: 'المكتبة ثلاثية الأبعاد', icon: Box },
      { id: 'assessments', label: 'الاختبارات', icon: ClipboardCheck },
      { id: 'schedule', label: 'الجدول والحصص', icon: CalendarDays },
    ];
    if (!isGuardian || isActingAsStudent) {
      items.push({ id: 'analytics', label: 'تقدمي وإنجازاتي', icon: BarChart3 });
      items.push({ id: 'certificates', label: 'شهاداتي', icon: Award });
      items.push({ id: 'student_reports', label: 'التقارير والتحليلات', icon: FileText });
    }
    if (hasStudentProfile) {
      items.push({ id: 'profile', label: 'ملفي الشخصي', icon: User });
    }
    if (isGuardian) {
      items.push({ id: 'guardian', label: 'لوحة ولي الأمر', icon: Home });
    }
    if (isGuardian && !isActingAsStudent) {
      items.push({ id: 'support', label: 'التواصل مع الإدارة', icon: MessageSquare });
    }
    items.push({ id: 'settings', label: 'الإعدادات', icon: Settings });
    navGroups.push({ title: 'التنقل الرئيسي', items });
  }

  const roleLabel = isActingAsStudent
    ? `طالب · ${activeChild?.displayName || ''}`
    : isAdmin
      ? 'مسؤول المنصة'
      : isContentManager
        ? 'مدير المحتوى'
        : isGuardian
          ? 'ولي أمر'
          : 'طالب';

  const settingsTarget: NavSection = isAdmin && !isActingAsStudent ? 'admin_system' : 'settings';

  const handleChildClick = async (child: LinkedStudent) => {
    setSwitchError(null);
    if (child.hasPin) {
      setPinPromptStudent(child);
      setPinInput('');
      return;
    }
    try {
      await onSwitchStudent(child.id);
      setProfileMenuOpen(false);
    } catch (err: unknown) {
      setSwitchError(err instanceof Error ? err.message : 'تعذر التبديل.');
    }
  };

  const navigateAndCloseMenus = (section: NavSection) => {
    onSelectNav(section);
    setMobileOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  const formattedLastSync = syncState?.lastSyncedAt
    ? new Date(syncState.lastSyncedAt).toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col lg:flex-row" dir="rtl">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Right-aligned Collapsible RTL Sidebar */}
      <aside
        data-testid="app-sidebar"
        data-collapsed={collapsed ? 'true' : 'false'}
        className={`fixed lg:sticky top-0 right-0 z-50 h-screen bg-white border-l border-slate-200 flex-col justify-between py-4 transition-[width,transform] duration-200 overflow-y-auto shrink-0 ${
          collapsed ? 'lg:w-[74px] px-2.5' : 'w-[248px] px-3.5'
        } ${mobileOpen ? 'flex translate-x-0 w-[256px] px-3.5' : 'hidden lg:flex'}`}
      >
        <div className="space-y-4">
          {/* Brand + Collapse Control */}
          <div
            className={`flex items-center pb-4 border-b border-slate-100 ${
              collapsed && !mobileOpen ? 'justify-center px-0' : 'justify-between px-1.5'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo size="md" />
              {(!collapsed || mobileOpen) && (
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 leading-tight truncate">فَهيم</div>
                  <div className="text-[11px] text-slate-400 font-mono-tabular truncate">FAHEEM AI</div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="إغلاق القائمة"
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {!collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="طي القائمة الجانبية"
                title="طي القائمة الجانبية"
                data-testid="sidebar-collapse-btn"
                className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {collapsed && !mobileOpen && (
            <div className="hidden lg:flex justify-center">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="توسيع القائمة الجانبية"
                title="توسيع القائمة الجانبية"
                data-testid="sidebar-expand-btn"
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <PanelRightOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Grouped Navigation */}
          <nav className="space-y-4" aria-label="التنقل الرئيسي">
            {navGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                {(!collapsed || mobileOpen) && (
                  <div className="px-2.5 pb-1 text-[11px] font-bold text-slate-400">
                    {group.title}
                  </div>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-${item.id}`}
                      title={collapsed && !mobileOpen ? item.label : undefined}
                      onClick={() => navigateAndCloseMenus(item.id)}
                      className={`w-full flex items-center rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        collapsed && !mobileOpen
                          ? 'justify-center px-2 py-2.5'
                          : 'gap-3 px-3 py-2.5'
                      } ${
                        active
                          ? 'bg-teal-50 text-teal-950 font-semibold border border-teal-200/80'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-teal-700' : 'text-slate-500'
                        }`}
                      />
                      {(!collapsed || mobileOpen) && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-100 space-y-1.5">
          {isActingAsStudent && (
            <button
              type="button"
              onClick={() => onExitStudentMode()}
              title={collapsed && !mobileOpen ? 'العودة لحساب ولي الأمر' : undefined}
              className={`w-full flex items-center rounded-xl text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 transition-colors cursor-pointer ${
                collapsed && !mobileOpen ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
              {(!collapsed || mobileOpen) && <span>العودة لحساب ولي الأمر</span>}
            </button>
          )}
          <button
            type="button"
            data-testid="sidebar-logout-btn"
            title={collapsed && !mobileOpen ? 'تسجيل الخروج' : undefined}
            onClick={() => setLogoutConfirmOpen(true)}
            className={`w-full flex items-center rounded-xl text-xs font-medium text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer ${
              collapsed && !mobileOpen ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {(!collapsed || mobileOpen) && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-7 py-3">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="فتح القائمة"
                data-testid="mobile-menu-button"
                className="lg:hidden p-2 rounded-xl bg-white border border-slate-200 text-slate-700 cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <BrandLogo size="sm" className="lg:hidden shrink-0" />
              <div className="min-w-0">
                {breadcrumbs && breadcrumbs.length > 0 ? (
                  <nav
                    aria-label="مسار التنقل"
                    data-testid="header-breadcrumbs"
                    className="flex items-center gap-1.5 text-xs text-slate-500 flex-nowrap overflow-hidden"
                  >
                    {breadcrumbs.map((crumb, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <React.Fragment key={`${crumb.label}-${idx}`}>
                          {idx > 0 && (
                            <ChevronLeft className="hidden sm:inline-block w-3.5 h-3.5 text-slate-300 shrink-0" />
                          )}
                          {crumb.onClick && !isLast ? (
                            <button
                              type="button"
                              onClick={crumb.onClick}
                              className="hidden sm:inline-block hover:text-teal-700 transition-colors cursor-pointer truncate max-w-[160px]"
                            >
                              {crumb.label}
                            </button>
                          ) : (
                            <span
                              className={`truncate max-w-[160px] sm:max-w-[240px] ${
                                isLast ? 'font-bold text-slate-900' : 'hidden sm:inline-block text-slate-500'
                              }`}
                            >
                              {crumb.label}
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </nav>
                ) : (
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                    أهلاً بعودتك، {isActingAsStudent ? activeChild?.displayName : user.displayName}
                  </h1>
                )}
                <div className="text-[11px] text-slate-500 truncate mt-0.5">
                  {isActingAsStudent ? activeChild?.displayName : user.displayName} · {roleLabel}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {/* Real DB Sync Status & Retry Indicator (for Admin & Content Manager) */}
              {isEditor && !isActingAsStudent && syncState && (
                <div
                  data-testid="sync-status-indicator"
                  className="hidden md:flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50"
                >
                  {syncState.status === 'syncing' ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 text-teal-700 animate-spin shrink-0" />
                      <span className="text-slate-600 font-medium whitespace-nowrap">جارٍ المزامنة...</span>
                    </>
                  ) : syncState.status === 'error' ? (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span className="text-rose-700 font-medium whitespace-nowrap">تعذر التحديث</span>
                      {onRetrySync && (
                        <button
                          type="button"
                          onClick={onRetrySync}
                          data-testid="retry-sync-btn"
                          className="text-teal-700 hover:text-teal-900 font-semibold underline cursor-pointer whitespace-nowrap"
                        >
                          إعادة المحاولة
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="text-slate-600 whitespace-nowrap tabular-nums">
                        {formattedLastSync ? `متزامن ${formattedLastSync}` : 'متزامن'}
                      </span>
                      {onRetrySync && (
                        <button
                          type="button"
                          onClick={onRetrySync}
                          title="تحديث البيانات الآن"
                          aria-label="تحديث البيانات الآن"
                          data-testid="manual-sync-btn"
                          className="p-0.5 text-slate-400 hover:text-teal-700 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              <PWAInstallButton variant="header" />

              {/* Quick Settings Button (kept for students/guardians and header consistency) */}
              <button
                type="button"
                onClick={() => navigateAndCloseMenus(settingsTarget)}
                aria-label="فتح الإعدادات"
                title="الإعدادات"
                data-testid="header-settings-button"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  activeNav === settingsTarget
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((v) => !v);
                    setProfileMenuOpen(false);
                  }}
                  aria-label="الإشعارات"
                  data-testid="notifications-button"
                  className="relative w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {notificationsEnabled ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <BellOff className="w-4 h-4 text-slate-400" />
                  )}
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute left-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg p-3 z-50">
                    <div className="flex items-center justify-between gap-2 px-2 pb-2.5 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900">
                        {notificationsEnabled
                          ? `الإشعارات (${unreadCount} غير مقروء)`
                          : 'الإشعارات (متوقفة)'}
                      </span>
                      {notificationsEnabled && unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onMarkAllNotificationsRead();
                            setNotifOpen(false);
                          }}
                          className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap cursor-pointer"
                        >
                          تحديد الكل كمقروء
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {!notificationsEnabled ? (
                        <div className="py-6 px-3 text-center space-y-2.5">
                          <p className="text-xs text-slate-500">
                            الإشعارات متوقفة حالياً من إعدادات حسابك.
                          </p>
                          <button
                            type="button"
                            onClick={() => navigateAndCloseMenus(settingsTarget)}
                            className="px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            فتح الإعدادات
                          </button>
                        </div>
                      ) : notifications.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-500">
                          لا توجد إشعارات جديدة حالياً.
                        </div>
                      ) : (
                        notifications.map((n) => {
                          const categoryLabel =
                            n.type === 'schedule'
                              ? 'حصة دراسية'
                              : n.type === 'assessment'
                                ? 'موعد اختبار'
                                : n.type === 'support'
                                  ? 'تواصل الإدارة'
                                  : 'إشعار النظام';
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                setNotifOpen(false);
                                onNavigateFromNotification(n);
                              }}
                              className={`w-full text-right p-2.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                                n.isRead ? 'opacity-70' : 'bg-teal-50/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-0.5">
                                <span className="text-[11px] font-semibold text-teal-800">
                                  {categoryLabel}
                                </span>
                                <span className="text-[10px] text-slate-400 tabular-nums">
                                  {new Date(n.createdAt).toLocaleTimeString('ar-SA', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900">{n.title}</div>
                              <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                                {n.body}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Profile & Multi-Student Switcher */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="profile-menu-button"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl py-1 px-2 hover:border-slate-300 transition-colors cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-lg bg-teal-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {(isActingAsStudent
                      ? activeChild?.displayName
                      : user.displayName
                    )?.charAt(0) || 'ف'}
                  </div>
                  <div className="hidden sm:block text-right">
                    <div className="text-xs font-bold text-slate-900 leading-tight max-w-[120px] truncate">
                      {isActingAsStudent ? activeChild?.displayName : user.displayName}
                    </div>
                    <div className="text-[10px] text-slate-500 leading-tight">{roleLabel}</div>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-lg p-3 z-50 space-y-1.5">
                    <div className="px-2 pb-2 border-b border-slate-100">
                      <div className="text-xs font-bold text-slate-900">{user.displayName}</div>
                      {user.email && !user.email.endsWith('@student.faheem.local') && (
                        <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
                      )}
                    </div>

                    {hasStudentProfile && (
                      <button
                        type="button"
                        data-testid="menu-student-profile-btn"
                        onClick={() => navigateAndCloseMenus('profile')}
                        className="w-full text-right px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <User className="w-3.5 h-3.5 text-teal-700" />
                        <span>ملفي الشخصي</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="menu-settings-btn"
                      onClick={() => navigateAndCloseMenus(settingsTarget)}
                      className="w-full text-right px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-teal-700" />
                      <span>الإعدادات والتفضيلات</span>
                    </button>

                    {isGuardianOnly && linkedStudents.length > 0 && onSelectGuardianChild && (
                      <div className="space-y-1 pt-1.5 border-t border-slate-100">
                        <div className="text-[11px] font-semibold text-slate-500 px-2">
                          الابن المحدد للمتابعة:
                        </div>
                        {linkedStudents.map((child) => (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => {
                              onSelectGuardianChild(child.id);
                              setProfileMenuOpen(false);
                            }}
                            className={`w-full text-right px-2.5 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                              selectedGuardianChildId === child.id
                                ? 'bg-teal-50 text-teal-900 font-semibold'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span>{child.displayName}</span>
                            <span className="text-[11px] text-slate-500">{child.gradeLevel}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {!isGuardianOnly && isGuardian && linkedStudents.length > 0 && (
                      <div className="space-y-1 pt-1.5 border-t border-slate-100">
                        <div className="text-[11px] font-semibold text-slate-500 px-2">
                          التبديل إلى ملف طالب مستقل:
                        </div>
                        {linkedStudents.map((child) => (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => handleChildClick(child)}
                            className={`w-full text-right px-2.5 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                              user.activeStudentId === child.id
                                ? 'bg-teal-50 text-teal-900 font-semibold'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span>{child.displayName}</span>
                            <span className="text-[11px] text-slate-500">{child.gradeLevel}</span>
                          </button>
                        ))}
                        {isActingAsStudent && (
                          <button
                            type="button"
                            onClick={() => {
                              onExitStudentMode();
                              setProfileMenuOpen(false);
                            }}
                            className="w-full text-right px-2.5 py-2 rounded-xl text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 cursor-pointer"
                          >
                            الرجوع إلى لوحة ولي الأمر
                          </button>
                        )}
                      </div>
                    )}

                    {switchError && (
                      <div className="text-[11px] text-rose-700 px-2">{switchError}</div>
                    )}

                    <div className="pt-1.5 border-t border-slate-100">
                      <button
                        type="button"
                        data-testid="menu-logout-btn"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setLogoutConfirmOpen(true);
                        }}
                        className="w-full text-right px-2.5 py-2 rounded-xl text-xs font-medium text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>تسجيل الخروج</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* PIN confirmation modal for switching to a PIN-protected student profile */}
        {pinPromptStudent && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">
                أدخل رمز الدخول للطالب: {pinPromptStudent.displayName}
              </h3>
              <input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="رمز PIN"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm"
              />
              {switchError && <div className="text-xs text-rose-700">{switchError}</div>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPinPromptStudent(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await onSwitchStudent(pinPromptStudent.id, pinInput);
                      setPinPromptStudent(null);
                      setProfileMenuOpen(false);
                    } catch (err: unknown) {
                      setSwitchError(err instanceof Error ? err.message : 'الرمز غير صحيح.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                >
                  تبديل الملف
                </button>
              </div>
            </div>
          </div>
        )}

        <ConfirmDialog
          open={logoutConfirmOpen}
          title="تأكيد تسجيل الخروج"
          description="هل تريد إنهاء جلستك الحالية؟ ستبقى جميع بياناتك ومحادثاتك وتقدمك الدراسي محفوظة بأمان ويمكنك العودة في أي وقت."
          confirmLabel="نعم، تسجيل الخروج"
          cancelLabel="البقاء في المنصة"
          danger
          loading={loggingOut}
          onConfirm={handleConfirmLogout}
          onCancel={() => setLogoutConfirmOpen(false)}
        />

        <main className="flex-1 p-4 sm:p-7 max-w-[1440px] w-full mx-auto space-y-5">
          {urgentAlerts.length > 0 && (
            <section
              aria-label="تنبيهات الحصص والاختبارات القادمة"
              className="grid grid-cols-1 md:grid-cols-2 gap-3"
            >
              {urgentAlerts.map((alert) => {
                const isAssessment = alert.type === 'assessment';
                return (
                  <div
                    key={alert.id}
                    className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                      isAssessment
                        ? 'bg-[#FEF7E6] border-amber-200/80'
                        : 'bg-[#ECFDF5] border-emerald-200/80'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isAssessment
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isAssessment ? (
                          <ClipboardCheck className="w-4 h-4" />
                        ) : (
                          <CalendarDays className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {alert.title}
                        </div>
                        <div className="text-[11px] text-slate-700 mt-0.5 line-clamp-2">
                          {alert.body}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onNavigateFromNotification(alert)}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                      >
                        {isAssessment ? 'فتح الاختبار' : 'فتح الجدول'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onMarkNotificationRead(alert.id)}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-slate-600 hover:bg-white/70 whitespace-nowrap cursor-pointer"
                      >
                        تمت القراءة
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
