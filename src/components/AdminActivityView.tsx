import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  MessageSquare,
  Search,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuditLogItem, AuthUser, LinkedStudent } from '../types';
import { AUDIT_ACTION_LABELS, ROLE_LABELS } from '../services/domain/workflowStatus';
import { AnalyticsView } from './AnalyticsView';
import { SupportMessagesView } from './SupportMessagesView';

interface AdminActivityViewProps {
  user: AuthUser;
  linkedStudents: LinkedStudent[];
  syncVersion?: number;
  onRefreshNotifications: () => Promise<void>;
}

export const AdminActivityView: React.FC<AdminActivityViewProps> = ({
  user,
  linkedStudents,
  syncVersion = 0,
  onRefreshNotifications,
}) => {
  const [activeTab, setActiveTab] = useState<'audit' | 'analytics' | 'support'>('audit');
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [availableEntities, setAvailableEntities] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (actionFilter) params.set('action', actionFilter);
      if (roleFilter) params.set('role', roleFilter);
      if (entityFilter) params.set('entityType', entityFilter);
      params.set('limit', '100');

      const res = await apiFetch<{
        logs: AuditLogItem[];
        availableActions: string[];
        availableEntityTypes: string[];
      }>(`/api/admin/audit-logs?${params.toString()}`);

      setLogs(res.logs || []);
      setAvailableActions(res.availableActions || []);
      setAvailableEntities(res.availableEntityTypes || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل العمليات.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, actionFilter, roleFilter, entityFilter]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadLogs();
    }
  }, [activeTab, loadLogs, syncVersion]);

  return (
    <div className="space-y-5" data-testid="admin-activity-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">متابعة نشاط المنصة وسجل العمليات</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            سجل التدقيق الكامل لجميع التعديلات الحساسة، تحليلات التعلم، ورسائل التواصل مع أولياء الأمور.
          </p>
        </div>
        {activeTab === 'audit' && (
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث السجل</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'audit'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>سجل العمليات والتدقيق</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'analytics'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>التحليلات والأداء</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('support')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'support'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>رسائل أولياء الأمور</span>
        </button>
      </div>

      {activeTab === 'audit' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {error && (
            <div className="m-4 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                {error}
              </span>
              <button type="button" onClick={() => void loadLogs()} className="font-bold underline cursor-pointer">
                إعادة المحاولة
              </button>
            </div>
          )}

          {/* Filter bar */}
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالمنفّذ أو العملية أو المعرّف..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs"
              />
            </div>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="">كل العمليات</option>
              {availableActions.map((act) => (
                <option key={act} value={act}>
                  {AUDIT_ACTION_LABELS[act] || act}
                </option>
              ))}
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="">كل الأدوار</option>
              <option value="admin">مسؤول المنصة</option>
              <option value="content_manager">مدير المحتوى</option>
              <option value="guardian">ولي أمر</option>
              <option value="learner">طالب</option>
            </select>
            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="">كل الكيانات</option>
              {availableEntities.map((ent) => (
                <option key={ent} value={ent}>
                  {ent}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                  <th className="py-3 px-4">العملية</th>
                  <th className="py-3 px-3">المنفّذ</th>
                  <th className="py-3 px-3">الدور</th>
                  <th className="py-3 px-3">الكيان</th>
                  <th className="py-3 px-3">التفاصيل</th>
                  <th className="py-3 px-4">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading && logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      جارٍ تحميل سجل العمليات...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      لا توجد سجلات مطابقة لعوامل التصفية الحالية.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">{log.actorName}</div>
                        {log.actorEmail && (
                          <div className="text-[11px] text-slate-400">{log.actorEmail}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {ROLE_LABELS[log.actorRole] || log.actorRole}
                      </td>
                      <td className="py-3 px-3 text-slate-600 font-mono-tabular">
                        {log.entityType} #{log.entityId}
                      </td>
                      <td className="py-3 px-3 text-slate-500 max-w-xs truncate">
                        {log.details && Object.keys(log.details).length > 0
                          ? Object.entries(log.details)
                              .slice(0, 3)
                              .map(([k, v]) => `${k}: ${String(v)}`)
                              .join(' · ')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('ar-SA', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'analytics' && <AnalyticsView user={user} />}

      {activeTab === 'support' && (
        <SupportMessagesView
          user={user}
          linkedStudents={linkedStudents}
          onRefreshNotifications={onRefreshNotifications}
        />
      )}
    </div>
  );
};
