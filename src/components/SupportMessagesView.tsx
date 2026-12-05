import React, { useEffect, useState } from 'react';
import {
  MessageSquare,
  Send,
  Phone,
  Mail,
  CheckCircle2,
  Clock,
  Lock,
  Unlock,
  User,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser, LinkedStudent, SupportThreadItem } from '../types';

interface SupportMessagesViewProps {
  user: AuthUser;
  linkedStudents: LinkedStudent[];
  onRefreshNotifications?: () => Promise<void>;
}

const CATEGORY_LABELS: Record<SupportThreadItem['category'], string> = {
  general: 'استفسار عام',
  academic: 'أكاديمي ومحتوى',
  schedule: 'الجدول والحصص',
  technical: 'دعم فني',
};

const STATUS_META: Record<
  SupportThreadItem['status'],
  { label: string; className: string }
> = {
  open: {
    label: 'بانتظار رد الإدارة',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  replied: {
    label: 'تم الرد من الإدارة',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  closed: {
    label: 'مغلقة',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export const SupportMessagesView: React.FC<SupportMessagesViewProps> = ({
  user,
  linkedStudents,
  onRefreshNotifications,
}) => {
  const isStaff =
    user.roles.includes('admin') || user.roles.includes('content_manager');
  const isGuardian = user.roles.includes('guardian');

  const [threads, setThreads] = useState<SupportThreadItem[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'open' | 'replied' | 'closed'
  >('all');

  const [subject, setSubject] = useState('');
  const [category, setCategory] =
    useState<SupportThreadItem['category']>('general');
  const [studentId, setStudentId] = useState<string>('');
  const [newMessage, setNewMessage] = useState('');
  const [replyText, setReplyText] = useState('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadThreads = async () => {
    try {
      const res = await apiFetch<{ threads: SupportThreadItem[] }>(
        '/api/support/threads'
      );
      setThreads(res.threads || []);
      if (res.threads?.length > 0) {
        setSelectedThreadId((prev) =>
          prev && res.threads.some((t) => t.id === prev)
            ? prev
            : res.threads[0].id
        );
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'تعذر تحميل رسائل التواصل.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadThreads();
  }, [user.userId]);

  const filteredThreads = threads.filter((t) =>
    statusFilter === 'all' ? true : t.status === statusFilter
  );
  const selectedThread =
    filteredThreads.find((t) => t.id === selectedThreadId) ||
    filteredThreads[0] ||
    null;

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ thread: { id: number } }>(
        '/api/support/threads',
        {
          method: 'POST',
          body: JSON.stringify({
            subject,
            category,
            studentId: studentId ? Number(studentId) : null,
            message: newMessage,
          }),
        }
      );
      setSubject('');
      setNewMessage('');
      setStudentId('');
      await Promise.all([
        loadThreads(),
        onRefreshNotifications ? onRefreshNotifications() : Promise.resolve(),
      ]);
      setSelectedThreadId(res.thread.id);
      setSuccess('تم إرسال رسالتك إلى إدارة المنصة بنجاح.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !replyText.trim()) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await apiFetch(`/api/support/threads/${selectedThread.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: replyText }),
      });
      setReplyText('');
      await Promise.all([
        loadThreads(),
        onRefreshNotifications ? onRefreshNotifications() : Promise.resolve(),
      ]);
      setSuccess(isStaff ? 'تم إرسال الرد إلى ولي الأمر.' : 'تم إرسال متابعتك للإدارة.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرد.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (
    thread: SupportThreadItem,
    nextStatus: 'open' | 'closed'
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/support/threads/${thread.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadThreads();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحالة.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          {isStaff ? 'رسائل واستفسارات أولياء الأمور' : 'التواصل المباشر مع إدارة المنصة'}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          {isStaff
            ? 'متابعة رسائل أولياء الأمور مع بيانات الهاتف والرد المباشر داخل المنصة.'
            : 'أرسل استفساراتك الأكاديمية أو الإدارية أو التقنية إلى إدارة منصة فَهيم وتابع الردود الفورية.'}
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {isGuardian && !isStaff && (
        <form
          onSubmit={handleCreateThread}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <MessageSquare className="w-4 h-4 text-teal-700" />
            <span>إرسال رسالة جديدة لإدارة المنصة</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="عنوان الموضوع (مثال: تعديل موعد الحصة)"
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
            />
            <select
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as SupportThreadItem['category'])
              }
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
            >
              <option value="general">استفسار عام</option>
              <option value="academic">أكاديمي ومحتوى</option>
              <option value="schedule">الجدول والحصص</option>
              <option value="technical">دعم فني</option>
            </select>
            {linkedStudents.length > 0 && (
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
              >
                <option value="">بخصوص: عام (كل الأبناء)</option>
                {linkedStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    الطالب: {st.displayName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <textarea
            required
            rows={3}
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="اكتب رسالتك لإدارة المنصة هنا..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
          />

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'جارٍ الإرسال...' : 'إرسال الرسالة للإدارة'}</span>
          </button>
        </form>
      )}

      {/* Inbox + Thread Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-800">
              المحادثات ({filteredThreads.length})
            </span>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'open', label: 'مفتوحة' },
                  { id: 'replied', label: 'تم الرد' },
                  { id: 'closed', label: 'مغلقة' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">
              جارٍ تحميل الرسائل...
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              لا توجد رسائل في هذا التصنيف حالياً.
            </div>
          ) : (
            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {filteredThreads.map((t) => {
                const stMeta = STATUS_META[t.status] || STATUS_META.open;
                const active = selectedThread?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedThreadId(t.id)}
                    className={`w-full text-right p-3.5 rounded-xl border transition-colors ${
                      active
                        ? 'bg-[#FEF7E6]/70 border-amber-300'
                        : 'bg-[#F8FAFC] border-slate-200/70 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {t.subject}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${stMeta.className}`}
                      >
                        {stMeta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-2">
                      <span>{CATEGORY_LABELS[t.category] || 'عام'}</span>
                      {isStaff && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-slate-800">
                            {t.guardianName}
                          </span>
                          {t.guardianPhone && (
                            <span className="font-mono-tabular text-teal-800">
                              ({t.guardianPhone})
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between min-h-[420px]">
          {!selectedThread ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-400 py-12">
              <MessageSquare className="w-8 h-8 text-slate-300 mb-2" />
              <span>اختر محادثة من القائمة لعرض التفاصيل والرد عليها.</span>
            </div>
          ) : (
            <div className="space-y-4 flex flex-col h-full justify-between">
              <div className="space-y-4">
                <div className="pb-3 border-b border-slate-100 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900">
                        {selectedThread.subject}
                      </h3>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          (STATUS_META[selectedThread.status] || STATUS_META.open)
                            .className
                        }`}
                      >
                        {(STATUS_META[selectedThread.status] || STATUS_META.open).label}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                      <span className="flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        {selectedThread.guardianName}
                      </span>
                      {selectedThread.guardianPhone && (
                        <a
                          href={`tel:${selectedThread.guardianPhone}`}
                          className="flex items-center gap-1 text-teal-700 font-semibold font-mono-tabular hover:underline"
                          dir="ltr"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {selectedThread.guardianPhone}
                        </a>
                      )}
                      {selectedThread.guardianEmail && (
                        <span className="flex items-center gap-1 text-slate-500">
                          <Mail className="w-3.5 h-3.5" />
                          {selectedThread.guardianEmail}
                        </span>
                      )}
                      {selectedThread.studentName && (
                        <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 font-semibold">
                          الطالب: {selectedThread.studentName}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleToggleStatus(
                        selectedThread,
                        selectedThread.status === 'closed' ? 'open' : 'closed'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    {selectedThread.status === 'closed' ? (
                      <>
                        <Unlock className="w-3.5 h-3.5" />
                        <span>إعادة فتح</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        <span>إغلاق المحادثة</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Messages */}
                <div className="space-y-3 max-h-[300px] overflow-y-auto px-1">
                  {selectedThread.messages.map((msg) => {
                    const isGuardianMsg = msg.senderRole === 'guardian';
                    return (
                      <div
                        key={msg.id}
                        className={`p-3.5 rounded-2xl border ${
                          isGuardianMsg
                            ? 'bg-[#F8FAFC] border-slate-200/80'
                            : 'bg-[#ECFDF5] border-emerald-200/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-900">
                            {msg.senderName}{' '}
                            <span className="text-[10px] font-normal text-slate-500">
                              ({isGuardianMsg ? 'ولي الأمر' : 'إدارة المنصة'})
                            </span>
                          </span>
                          <span className="text-[10px] text-slate-400 flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {new Date(msg.createdAt).toLocaleString('ar-SA', {
                              hour: '2-digit',
                              minute: '2-digit',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                          {msg.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {selectedThread.status !== 'closed' && (
                <form
                  onSubmit={handleSendReply}
                  className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    required
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      isStaff
                        ? 'اكتب رد الإدارة لولي الأمر...'
                        : 'أضف رسالة متابعة للإدارة...'
                    }
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isStaff ? 'إرسال الرد' : 'إرسال المتابعة'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
