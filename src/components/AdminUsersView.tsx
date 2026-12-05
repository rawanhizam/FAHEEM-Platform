import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Mail,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
  RefreshCw,
  ArrowUpDown,
  KeyRound,
} from 'lucide-react';
import { apiFetch, generateIdempotencyKey } from '../lib/api';
import { GradeLevelItem, StudentEnrollmentItem, SubjectItem, UserRole } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ROLE_LABELS } from '../services/domain/workflowStatus';

interface AdminUserRow {
  id: number;
  email: string;
  displayName: string;
  phone?: string;
  primaryRole: UserRole;
  roles: UserRole[];
  gradeLevel: string;
  gradeLevelId?: number | null;
  timezone: string;
  isActive: boolean;
  studentProfileId: number | null;
  createdAt?: string;
}

interface AdminUsersViewProps {
  currentUserId: number;
  grades: GradeLevelItem[];
  subjects: SubjectItem[];
  syncVersion?: number;
  onDataChanged?: () => Promise<void> | void;
}

const ALL_ROLES: UserRole[] = ['admin', 'content_manager', 'guardian', 'learner'];

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  currentUserId,
  grades,
  subjects,
  syncVersion = 0,
  onDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'accounts' | 'exceptions'>('accounts');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [enrollments, setEnrollments] = useState<StudentEnrollmentItem[]>([]);
  const [studentsList, setStudentsList] = useState<
    Array<{ id: number; displayName: string; gradeLevel: string; gradeLevelId: number | null }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'newest'>('newest');

  // Progressive disclosure modals
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('content_manager');
  const [gradeLevelId, setGradeLevelId] = useState<number>(grades[4]?.id || grades[0]?.id || 0);
  const [sendAuthEmail, setSendAuthEmail] = useState(false);

  // Edit roles modal
  const [editingRolesUser, setEditingRolesUser] = useState<AdminUserRow | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);

  // Account status confirmation
  const [statusConfirmUser, setStatusConfirmUser] = useState<AdminUserRow | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [sendingOtpUserId, setSendingOtpUserId] = useState<number | null>(null);

  // Student exception enrollment modal
  const [exceptionModalOpen, setExceptionModalOpen] = useState(false);
  const [exStudentId, setExStudentId] = useState<number>(0);
  const [exGradeId, setExGradeId] = useState<number>(0);
  const [exSubjectId, setExSubjectId] = useState<number>(0);
  const [savingEx, setSavingEx] = useState(false);
  const [deleteExId, setDeleteExId] = useState<number | null>(null);

  useEffect(() => {
    if (!gradeLevelId && grades.length > 0) {
      setGradeLevelId(grades[4]?.id || grades[0].id);
    }
  }, [grades, gradeLevelId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, eRes] = await Promise.all([
        apiFetch<{ users: AdminUserRow[] }>('/api/auth/admin/users'),
        apiFetch<{
          students: Array<{ id: number; displayName: string; gradeLevel: string; gradeLevelId: number | null }>;
          enrollments: StudentEnrollmentItem[];
        }>('/api/library/enrollments'),
      ]);
      setUsers(uRes.users || []);
      setStudentsList(eRes.students || []);
      setEnrollments(eRes.enrollments || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل قائمة المستخدمين.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== 'all' && !u.roles.includes(roleFilter as UserRole)) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (q) {
        const hay = `${u.displayName} ${u.email} ${u.phone || ''} ${u.gradeLevel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
    }
    return [...list].sort((a, b) => b.id - a.id);
  }, [users, searchQuery, roleFilter, statusFilter, sortBy]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const selectedGrade = grades.find((g) => g.id === gradeLevelId);
      const res = await apiFetch<{ emailDelivery?: { sent: boolean; message: string } | null }>(
        '/api/auth/admin/users',
        {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey('create_user'),
          body: JSON.stringify({
            email,
            displayName,
            phone,
            password,
            role,
            gradeLevelId: role === 'learner' ? gradeLevelId : undefined,
            gradeLevel: role === 'learner' ? selectedGrade?.name : undefined,
            sendAuthEmail,
          }),
        }
      );
      setEmail('');
      setDisplayName('');
      setPhone('');
      setPassword('');
      setSendAuthEmail(false);
      setCreateOpen(false);
      setSuccessMsg(
        res.emailDelivery
          ? `تم إنشاء الحساب بنجاح. ${res.emailDelivery.message}`
          : 'تم إنشاء الحساب وحفظه في قاعدة البيانات بنجاح.'
      );
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setCreating(false);
    }
  };

  const openRoleEditor = (u: AdminUserRow) => {
    setEditingRolesUser(u);
    setSelectedRoles([...u.roles]);
    setError(null);
  };

  const toggleSelectedRole = (r: UserRole) => {
    setSelectedRoles((prev) =>
      prev.includes(r) ? prev.filter((item) => item !== r) : [...prev, r]
    );
  };

  const handleSaveRoles = async () => {
    if (!editingRolesUser || selectedRoles.length === 0) return;
    setSavingRoles(true);
    setError(null);
    try {
      await apiFetch(`/api/auth/admin/users/${editingRolesUser.id}/roles`, {
        method: 'PATCH',
        body: JSON.stringify({ roles: selectedRoles }),
      });
      setEditingRolesUser(null);
      setSuccessMsg('تم تحديث أدوار وصلاحيات المستخدم بنجاح.');
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الأدوار.');
    } finally {
      setSavingRoles(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!statusConfirmUser) return;
    setTogglingStatus(true);
    setError(null);
    try {
      const nextActive = !statusConfirmUser.isActive;
      await apiFetch(`/api/auth/admin/users/${statusConfirmUser.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      setStatusConfirmUser(null);
      setSuccessMsg(nextActive ? 'تم تفعيل الحساب بنجاح.' : 'تم تعطيل الحساب بنجاح.');
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة الحساب.');
      setStatusConfirmUser(null);
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleChangeStudentGrade = async (studentId: number, newGradeId: number) => {
    setError(null);
    try {
      await apiFetch(`/api/library/students/${studentId}/grade`, {
        method: 'PATCH',
        body: JSON.stringify({ gradeLevelId: newGradeId }),
      });
      setSuccessMsg('تم تحديث الصف الدراسي للطالب بنجاح.');
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث صف الطالب.');
    }
  };

  const handleSendLoginCode = async (u: AdminUserRow) => {
    setSendingOtpUserId(u.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ message?: string }>(`/api/auth/admin/users/${u.id}/send-login-code`, {
        method: 'POST',
      });
      setSuccessMsg(res.message || `تم إرسال رمز الدخول إلى ${u.email}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال رمز الدخول.');
    } finally {
      setSendingOtpUserId(null);
    }
  };

  const handleGrantException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exStudentId || !exGradeId) return;
    setSavingEx(true);
    setError(null);
    try {
      await apiFetch('/api/library/enrollments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: exStudentId,
          gradeLevelId: exGradeId,
          subjectId: exSubjectId || null,
          accessType: 'exception',
        }),
      });
      setExStudentId(0);
      setExGradeId(0);
      setExSubjectId(0);
      setExceptionModalOpen(false);
      setSuccessMsg('تم إضافة استثناء الوصول للطالب بنجاح.');
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة استثناء الوصول.');
    } finally {
      setSavingEx(false);
    }
  };

  const handleDeleteException = async () => {
    if (!deleteExId) return;
    try {
      await apiFetch(`/api/library/enrollments/${deleteExId}`, { method: 'DELETE' });
      setDeleteExId(null);
      setSuccessMsg('تم حذف الاستثناء بنجاح.');
      await loadData();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الاستثناء.');
      setDeleteExId(null);
    }
  };

  const exceptionEnrollments = enrollments.filter((e) => e.accessType === 'exception');

  return (
    <div className="space-y-5" data-testid="admin-users-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">إدارة المستخدمين والأدوار والصلاحيات</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            إدارة حسابات مسؤولي المنصة، مديري المحتوى، أولياء الأمور، والطلاب مع صلاحيات دقيقة.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {activeTab === 'accounts' ? (
            <button
              type="button"
              data-testid="open-create-user-modal"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>إضافة مستخدم جديد</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExceptionModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>إضافة استثناء وصول</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'accounts'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          الحسابات والأدوار ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('exceptions')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
            activeTab === 'exceptions'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          استثناءات وصول الطلاب ({exceptionEnrollments.length})
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="font-bold underline cursor-pointer whitespace-nowrap"
          >
            إعادة المحاولة
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-800">
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            aria-label="إغلاق الرسالة"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'accounts' ? (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Toolbar: Search + Role Filter + Status Filter + Sort */}
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم أو البريد الإلكتروني أو الصف..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="تصفية حسب الدور"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                <option value="all">جميع الأدوار</option>
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                aria-label="تصفية حسب الحالة"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                <option value="all">جميع الحالات</option>
                <option value="active">نشط</option>
                <option value="inactive">معطّل</option>
              </select>

              <button
                type="button"
                onClick={() => setSortBy((s) => (s === 'newest' ? 'name' : 'newest'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                <span>{sortBy === 'newest' ? 'الأحدث أولاً' : 'أبجدياً'}</span>
              </button>
            </div>
          </div>

          {/* Structured Users Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">المستخدم</th>
                  <th className="py-3 px-3">الأدوار</th>
                  <th className="py-3 px-3">الصف الدراسي</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      جارٍ تحميل الحسابات...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      لا توجد حسابات مطابقة لمعايير البحث الحالية.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.id === currentUserId;
                    const isInternalStudentEmail = u.email.endsWith('@student.faheem.local');
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{u.displayName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {isInternalStudentEmail ? 'حساب طالب مرتبط بولي أمر' : u.email}
                            {u.phone ? ` · ${u.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 font-medium">
                          {u.roles.map((r) => ROLE_LABELS[r] || r).join(' · ')}
                        </td>
                        <td className="py-3 px-3">
                          {u.studentProfileId ? (
                            <select
                              value={u.gradeLevelId || ''}
                              onChange={(e) =>
                                void handleChangeStudentGrade(u.studentProfileId!, Number(e.target.value))
                              }
                              aria-label={`الصف الدراسي للطالب ${u.displayName}`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                            >
                              {grades.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              u.isActive ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                u.isActive ? 'bg-emerald-600' : 'bg-rose-600'
                              }`}
                            />
                            {u.isActive ? 'نشط' : 'معطّل'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openRoleEditor(u)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap cursor-pointer"
                            >
                              الأدوار
                            </button>
                            {!isInternalStudentEmail && (
                              <button
                                type="button"
                                disabled={sendingOtpUserId === u.id}
                                onClick={() => void handleSendLoginCode(u)}
                                title="إرسال رمز دخول بالبريد الإلكتروني"
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer disabled:opacity-50"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => setStatusConfirmUser(u)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold whitespace-nowrap cursor-pointer ${
                                  u.isActive
                                    ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {u.isActive ? (
                                  <>
                                    <ShieldOff className="w-3.5 h-3.5" />
                                    <span>تعطيل</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>تفعيل</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">استثناءات وصول الطلاب لصفوف أو مواد إضافية</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                يمكّن هذا القسم الطالب من الوصول لمواد صف إضافي دون تغيير صفه الأساسي.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">الطالب</th>
                  <th className="py-3 px-3">الصف المستهدف</th>
                  <th className="py-3 px-3">نطاق المادة</th>
                  <th className="py-3 px-4 text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {exceptionEnrollments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500">
                      لا توجد استثناءات وصول مضافة حالياً.
                    </td>
                  </tr>
                ) : (
                  exceptionEnrollments.map((ex) => (
                    <tr key={ex.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-slate-900">{ex.studentName}</td>
                      <td className="py-3 px-3 text-slate-700">{ex.gradeName}</td>
                      <td className="py-3 px-3 text-slate-600">{ex.subjectTitle || 'كل مواد الصف'}</td>
                      <td className="py-3 px-4 text-left">
                        <button
                          type="button"
                          onClick={() => setDeleteExId(ex.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>إلغاء الاستثناء</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Create New User (On-Demand Progressive Disclosure) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">إنشاء حساب مستخدم جديد</h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الاسم الكامل</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثال: أحمد العتيبي"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">البريد الإلكتروني</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">كلمة المرور المؤقتة</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 أحرف على الأقل"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الدور الرئيسي</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  >
                    <option value="content_manager">مدير المحتوى</option>
                    <option value="admin">مسؤول المنصة</option>
                    <option value="guardian">ولي أمر</option>
                    <option value="learner">طالب</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">رقم الهاتف (اختياري)</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="05XXXXXXXX"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
                {role === 'learner' && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">الصف الدراسي</label>
                    <select
                      value={gradeLevelId}
                      onChange={(e) => setGradeLevelId(Number(e.target.value))}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                    >
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={sendAuthEmail}
                  onChange={(e) => setSendAuthEmail(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>إرسال رمز تفعيل ودخول عبر البريد الإلكتروني بعد إنشاء الحساب</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {creating ? 'جارٍ الإنشاء...' : 'حفظ وإنشاء الحساب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit User Roles */}
      {editingRolesUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                تعديل أدوار: {editingRolesUser.displayName}
              </h2>
              <button
                type="button"
                onClick={() => setEditingRolesUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              اختر دوراً واحداً أو أكثر. يتم تفعيل الصلاحيات مباشرة بعد الحفظ.
            </p>
            <div className="space-y-2">
              {ALL_ROLES.map((r) => {
                const checked = selectedRoles.includes(r);
                const lockedSelfAdmin = editingRolesUser.id === currentUserId && r === 'admin';
                return (
                  <label
                    key={r}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${
                      checked ? 'border-teal-300 bg-teal-50/50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-xs font-semibold text-slate-800">{ROLE_LABELS[r]}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={lockedSelfAdmin}
                      onChange={() => toggleSelectedRole(r)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingRolesUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={savingRoles || selectedRoles.length === 0}
                onClick={() => void handleSaveRoles()}
                className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingRoles ? 'جارٍ الحفظ...' : 'تأكيد وحفظ الأدوار'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Grant Exception Enrollment */}
      {exceptionModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">إضافة استثناء وصول لطالب</h2>
              <button
                type="button"
                onClick={() => setExceptionModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGrantException} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الطالب</label>
                <select
                  required
                  value={exStudentId}
                  onChange={(e) => setExStudentId(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                >
                  <option value={0}>اختر الطالب...</option>
                  {studentsList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.displayName} ({st.gradeLevel})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الصف الدراسي الإضافي</label>
                <select
                  required
                  value={exGradeId}
                  onChange={(e) => {
                    setExGradeId(Number(e.target.value));
                    setExSubjectId(0);
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                >
                  <option value={0}>اختر الصف...</option>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">مادة محددة (اختياري)</label>
                <select
                  value={exSubjectId}
                  onChange={(e) => setExSubjectId(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                >
                  <option value={0}>كل مواد الصف المحدد</option>
                  {subjects
                    .filter((s) => !exGradeId || s.gradeLevelId === exGradeId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setExceptionModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingEx || !exStudentId || !exGradeId}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingEx ? 'جارٍ الحفظ...' : 'حفظ الاستثناء'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation: Activate / Deactivate Account */}
      <ConfirmDialog
        open={Boolean(statusConfirmUser)}
        title={statusConfirmUser?.isActive ? 'تأكيد تعطيل الحساب' : 'تأكيد تفعيل الحساب'}
        description={
          statusConfirmUser?.isActive
            ? `هل تريد تعطيل حساب "${statusConfirmUser.displayName}"؟ لن يتمكن من تسجيل الدخول حتى تعيد تفعيله.`
            : `هل تريد إعادة تفعيل حساب "${statusConfirmUser?.displayName}" والسماح له بالدخول مجدداً؟`
        }
        confirmLabel={statusConfirmUser?.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
        danger={Boolean(statusConfirmUser?.isActive)}
        loading={togglingStatus}
        onConfirm={handleConfirmStatusToggle}
        onCancel={() => setStatusConfirmUser(null)}
      />

      {/* Confirmation: Delete Exception */}
      <ConfirmDialog
        open={deleteExId !== null}
        title="تأكيد إلغاء استثناء الوصول"
        description="سيعود الطالب للوصول إلى مواد صفه الأساسي فقط بعد إلغاء هذا الاستثناء."
        confirmLabel="إلغاء الاستثناء"
        danger
        onConfirm={handleDeleteException}
        onCancel={() => setDeleteExId(null)}
      />
    </div>
  );
};
