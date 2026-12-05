import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  RefreshCw,
  Search,
  Edit3,
  Trash2,
  X,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { ApiError, apiFetch, generateIdempotencyKey } from '../lib/api';
import type { SubscriptionPlanItem, UserSubscriptionItem } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface SimpleUserOption {
  id: number;
  displayName: string;
  email: string;
  primaryRole: string;
}

interface AdminSubscriptionsViewProps {
  syncVersion?: number;
  onDataChanged?: () => Promise<void> | void;
}

const CYCLE_LABELS: Record<string, string> = {
  free: 'مجاني',
  monthly: 'شهري',
  term: 'فصلي',
  yearly: 'سنوي',
};

const SUB_STATUS_LABELS: Record<string, { label: string; textClass: string; dotClass: string }> = {
  active: { label: 'نشط', textClass: 'text-emerald-700', dotClass: 'bg-emerald-600' },
  trial: { label: 'تجريبي', textClass: 'text-sky-700', dotClass: 'bg-sky-600' },
  expired: { label: 'منتهي', textClass: 'text-amber-700', dotClass: 'bg-amber-500' },
  cancelled: { label: 'ملغى', textClass: 'text-rose-700', dotClass: 'bg-rose-600' },
};

export const AdminSubscriptionsView: React.FC<AdminSubscriptionsViewProps> = ({
  syncVersion = 0,
  onDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'plans' | 'subscriptions'>('plans');
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<UserSubscriptionItem[]>([]);
  const [userOptions, setUserOptions] = useState<SimpleUserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [subSearch, setSubSearch] = useState('');
  const [subStatusFilter, setSubStatusFilter] = useState('all');

  // Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlanItem | null>(null);
  const [planCode, setPlanCode] = useState('');
  const [planName, setPlanName] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [planPrice, setPlanPrice] = useState(0);
  const [planCycle, setPlanCycle] = useState('monthly');
  const [planMaxStudents, setPlanMaxStudents] = useState(1);
  const [planAiQuota, setPlanAiQuota] = useState(50);
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [planActive, setPlanActive] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  // Assign Subscription Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState<number>(0);
  const [assignPlanId, setAssignPlanId] = useState<number>(0);
  const [assignStatus, setAssignStatus] = useState('active');
  const [assignEndsAt, setAssignEndsAt] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [savingSub, setSavingSub] = useState(false);

  // Confirmations
  const [deletePlanTarget, setDeletePlanTarget] = useState<SubscriptionPlanItem | null>(null);
  const [deleteSubTarget, setDeleteSubTarget] = useState<UserSubscriptionItem | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, sRes, uRes] = await Promise.all([
        apiFetch<{ plans: SubscriptionPlanItem[] }>('/api/admin/plans'),
        apiFetch<{ subscriptions: UserSubscriptionItem[] }>('/api/admin/subscriptions'),
        apiFetch<{ users: SimpleUserOption[] }>('/api/auth/admin/users'),
      ]);
      setPlans(pRes.plans || []);
      setSubscriptions(sRes.subscriptions || []);
      setUserOptions(uRes.users || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الاشتراكات والخطط.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, syncVersion]);

  const openCreatePlan = () => {
    setEditingPlan(null);
    setPlanCode('');
    setPlanName('');
    setPlanDesc('');
    setPlanPrice(49);
    setPlanCycle('monthly');
    setPlanMaxStudents(2);
    setPlanAiQuota(60);
    setPlanFeaturesText('');
    setPlanActive(true);
    setPlanModalOpen(true);
  };

  const openEditPlan = (plan: SubscriptionPlanItem) => {
    setEditingPlan(plan);
    setPlanCode(plan.code);
    setPlanName(plan.name);
    setPlanDesc(plan.description);
    setPlanPrice(plan.priceMonthly);
    setPlanCycle(plan.billingCycle);
    setPlanMaxStudents(plan.maxStudents);
    setPlanAiQuota(plan.aiQuotaDaily);
    setPlanFeaturesText((plan.featuresJson || []).join('\n'));
    setPlanActive(plan.isActive);
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    setError(null);
    setSuccessMsg(null);
    const features = planFeaturesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    try {
      if (editingPlan) {
        await apiFetch(`/api/admin/plans/${editingPlan.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: planName,
            description: planDesc,
            priceMonthly: planPrice,
            billingCycle: planCycle,
            maxStudents: planMaxStudents,
            aiQuotaDaily: planAiQuota,
            features,
            isActive: planActive,
            expectedVersion: editingPlan.version,
          }),
        });
        setSuccessMsg('تم تحديث خطة الاشتراك بنجاح.');
      } else {
        await apiFetch('/api/admin/plans', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey('plan'),
          body: JSON.stringify({
            code: planCode,
            name: planName,
            description: planDesc,
            priceMonthly: planPrice,
            billingCycle: planCycle,
            maxStudents: planMaxStudents,
            aiQuotaDaily: planAiQuota,
            features,
            isActive: planActive,
          }),
        });
        setSuccessMsg('تم إنشاء خطة الاشتراك وحفظها بنجاح.');
      }
      setPlanModalOpen(false);
      await loadAll();
      await onDataChanged?.();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setError(err.message);
        await loadAll();
      } else {
        setError(err instanceof Error ? err.message : 'تعذر حفظ خطة الاشتراك.');
      }
    } finally {
      setSavingPlan(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!deletePlanTarget) return;
    setBusyDelete(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/plans/${deletePlanTarget.id}`, { method: 'DELETE' });
      setDeletePlanTarget(null);
      setSuccessMsg('تم حذف خطة الاشتراك بنجاح.');
      await loadAll();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الخطة.');
      setDeletePlanTarget(null);
    } finally {
      setBusyDelete(false);
    }
  };

  const handleAssignSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignUserId || !assignPlanId) return;
    setSavingSub(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/admin/subscriptions', {
        method: 'POST',
        idempotencyKey: generateIdempotencyKey('sub'),
        body: JSON.stringify({
          userId: assignUserId,
          planId: assignPlanId,
          status: assignStatus,
          endsAt: assignEndsAt || null,
          notes: assignNotes,
        }),
      });
      setAssignModalOpen(false);
      setAssignUserId(0);
      setAssignPlanId(0);
      setAssignEndsAt('');
      setAssignNotes('');
      setSuccessMsg('تم تعيين الاشتراك للمستخدم بنجاح.');
      await loadAll();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تعيين الاشتراك.');
    } finally {
      setSavingSub(false);
    }
  };

  const handleQuickSubStatus = async (sub: UserSubscriptionItem, nextStatus: string) => {
    setError(null);
    try {
      await apiFetch(`/api/admin/subscriptions/${sub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, expectedVersion: sub.version }),
      });
      setSuccessMsg('تم تحديث حالة الاشتراك بنجاح.');
      await loadAll();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الاشتراك.');
      await loadAll();
    }
  };

  const handleDeleteSub = async () => {
    if (!deleteSubTarget) return;
    setBusyDelete(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/subscriptions/${deleteSubTarget.id}`, { method: 'DELETE' });
      setDeleteSubTarget(null);
      setSuccessMsg('تم حذف سجل الاشتراك بنجاح.');
      await loadAll();
      await onDataChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الاشتراك.');
      setDeleteSubTarget(null);
    } finally {
      setBusyDelete(false);
    }
  };

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return subscriptions.filter((s) => {
      if (subStatusFilter !== 'all' && s.status !== subStatusFilter) return false;
      if (q) {
        const hay = `${s.userName} ${s.userEmail} ${s.planName} ${s.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subscriptions, subSearch, subStatusFilter]);

  return (
    <div className="space-y-5" data-testid="admin-subscriptions-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">إدارة الاشتراكات والخطط</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            إعداد خطط الاشتراك، الحصص اليومية للمساعد الذكي، ومتابعة اشتراكات المستخدمين النشطة.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {activeTab === 'plans' ? (
            <button
              type="button"
              data-testid="open-create-plan-btn"
              onClick={openCreatePlan}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة خطة جديدة</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="open-assign-sub-btn"
              onClick={() => {
                if (!assignPlanId && plans[0]) setAssignPlanId(plans[0].id);
                setAssignModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="w-4 h-4" />
              <span>تعيين اشتراك لمستخدم</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('plans')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 cursor-pointer ${
            activeTab === 'plans'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>خطط الاشتراك ({plans.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('subscriptions')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 cursor-pointer ${
            activeTab === 'subscriptions'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>اشتراكات المستخدمين ({subscriptions.length})</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => void loadAll()} className="font-bold underline cursor-pointer">
            إعادة المحاولة
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between text-xs text-emerald-800">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'plans' ? (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">الخطة</th>
                  <th className="py-3 px-3">التسعير والدورة</th>
                  <th className="py-3 px-3">الحدود</th>
                  <th className="py-3 px-3">المشتركون</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading && plans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      جارٍ تحميل خطط الاشتراك...
                    </td>
                  </tr>
                ) : plans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      لا توجد خطط اشتراك مسجلة.
                    </td>
                  </tr>
                ) : (
                  plans.map((plan) => (
                    <tr key={plan.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{plan.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 max-w-md truncate">
                          {plan.description || plan.code}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {plan.priceMonthly === 0
                          ? 'مجاني'
                          : `${plan.priceMonthly} ${plan.currency}`}{' '}
                        <span className="text-slate-400 font-normal">
                          · {CYCLE_LABELS[plan.billingCycle] || plan.billingCycle}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-700 tabular-nums whitespace-nowrap">
                        حتى {plan.maxStudents} طالب · {plan.aiQuotaDaily} طلب ذكي/يوم
                      </td>
                      <td className="py-3 px-3 text-slate-700 tabular-nums">
                        {plan.activeSubscribersCount ?? 0} نشط ({plan.subscribersCount ?? 0} إجمالي)
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            plan.isActive ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              plan.isActive ? 'bg-emerald-600' : 'bg-slate-400'
                            }`}
                          />
                          {plan.isActive ? 'مفعّلة' : 'متوقفة'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditPlan(plan)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletePlanTarget(plan)}
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title="حذف الخطة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder="بحث باسم المستخدم أو البريد أو الخطة..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs"
              />
            </div>
            <select
              value={subStatusFilter}
              onChange={(e) => setSubStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="all">جميع الحالات</option>
              <option value="active">نشط</option>
              <option value="trial">تجريبي</option>
              <option value="expired">منتهي</option>
              <option value="cancelled">ملغى</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">المستخدم</th>
                  <th className="py-3 px-3">الخطة</th>
                  <th className="py-3 px-3">البداية / الانتهاء</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSubs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      لا توجد اشتراكات مطابقة حالياً.
                    </td>
                  </tr>
                ) : (
                  filteredSubs.map((sub) => {
                    const meta = SUB_STATUS_LABELS[sub.status] || SUB_STATUS_LABELS.active;
                    return (
                      <tr key={sub.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{sub.userName}</div>
                          <div className="text-[11px] text-slate-500">{sub.userEmail}</div>
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-800">{sub.planName}</td>
                        <td className="py-3 px-3 text-slate-600 tabular-nums">
                          {new Date(sub.startsAt).toLocaleDateString('ar-SA')}
                          {sub.endsAt
                            ? ` — ${new Date(sub.endsAt).toLocaleDateString('ar-SA')}`
                            : ' · مفتوح'}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <select
                              value={sub.status}
                              onChange={(e) => void handleQuickSubStatus(sub, e.target.value)}
                              aria-label="تغيير حالة الاشتراك"
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              <option value="active">نشط</option>
                              <option value="trial">تجريبي</option>
                              <option value="expired">منتهي</option>
                              <option value="cancelled">ملغى</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => setDeleteSubTarget(sub)}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                              title="حذف الاشتراك"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
      )}

      {/* Modal: Create/Edit Plan */}
      {planModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingPlan ? 'تعديل خطة الاشتراك' : 'إنشاء خطة اشتراك جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">اسم الخطة</label>
                  <input
                    type="text"
                    required
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="مثال: خطة التميز الدراسي"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الرمز التعريفي</label>
                  <input
                    type="text"
                    disabled={Boolean(editingPlan)}
                    value={planCode}
                    onChange={(e) => setPlanCode(e.target.value)}
                    placeholder="pro_monthly"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm disabled:opacity-60"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">الوصف</label>
                <input
                  type="text"
                  value={planDesc}
                  onChange={(e) => setPlanDesc(e.target.value)}
                  placeholder="وصف مختصر لما تشمله الخطة..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">السعر (SAR)</label>
                  <input
                    type="number"
                    min={0}
                    value={planPrice}
                    onChange={(e) => setPlanPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الدورة</label>
                  <select
                    value={planCycle}
                    onChange={(e) => setPlanCycle(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    <option value="free">مجاني</option>
                    <option value="monthly">شهري</option>
                    <option value="term">فصلي</option>
                    <option value="yearly">سنوي</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الطلاب</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={planMaxStudents}
                    onChange={(e) => setPlanMaxStudents(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">حصة AI/يوم</label>
                  <input
                    type="number"
                    min={5}
                    value={planAiQuota}
                    onChange={(e) => setPlanAiQuota(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">المزايا (سطر لكل ميزة)</label>
                <textarea
                  rows={3}
                  value={planFeaturesText}
                  onChange={(e) => setPlanFeaturesText(e.target.value)}
                  placeholder="الوصول لجميع الدروس المنشورة..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={planActive}
                  onChange={(e) => setPlanActive(e.target.checked)}
                />
                <span>خطة نشطة ومتاحة للتعيين</span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingPlan}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPlan ? 'جارٍ الحفظ...' : 'حفظ الخطة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Assign Subscription */}
      {assignModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          dir="rtl"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">تعيين اشتراك لمستخدم</h2>
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAssignSubscription} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">المستخدم</label>
                <select
                  required
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                >
                  <option value={0}>اختر المستخدم...</option>
                  {userOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">خطة الاشتراك</label>
                <select
                  required
                  value={assignPlanId}
                  onChange={(e) => setAssignPlanId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                >
                  <option value={0}>اختر الخطة...</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.priceMonthly === 0 ? 'مجاني' : `${p.priceMonthly} ${p.currency}`})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">الحالة</label>
                  <select
                    value={assignStatus}
                    onChange={(e) => setAssignStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    <option value="active">نشط</option>
                    <option value="trial">تجريبي</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">تاريخ الانتهاء (اختياري)</label>
                  <input
                    type="date"
                    value={assignEndsAt}
                    onChange={(e) => setAssignEndsAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">ملاحظات داخلية</label>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="ملاحظة اختيارية حول التفعيل..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingSub || !assignUserId || !assignPlanId}
                  className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingSub ? 'جارٍ التعيين...' : 'حفظ وتعيين الاشتراك'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletePlanTarget)}
        title="تأكيد حذف خطة الاشتراك"
        description={`هل تريد حذف خطة "${deletePlanTarget?.name}"؟ لا يمكن الحذف إذا كانت مرتبطة باشتراكات قائمة.`}
        confirmLabel="حذف الخطة"
        danger
        loading={busyDelete}
        onConfirm={handleDeletePlan}
        onCancel={() => setDeletePlanTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteSubTarget)}
        title="تأكيد حذف سجل الاشتراك"
        description={`هل تريد حذف اشتراك "${deleteSubTarget?.userName}" في خطة "${deleteSubTarget?.planName}"؟`}
        confirmLabel="حذف الاشتراك"
        danger
        loading={busyDelete}
        onConfirm={handleDeleteSub}
        onCancel={() => setDeleteSubTarget(null)}
      />
    </div>
  );
};
