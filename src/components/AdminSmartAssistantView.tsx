import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Database,
  History,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import type {
  AdminAssistantConversationItem,
  AdminAssistantMessageItem,
} from '../types';
import {
  ADMIN_ASSISTANT_STARTER_PROMPTS,
  ADMIN_ASSISTANT_WELCOME_MESSAGE,
} from '../services/domain/adminAssistantPolicy';

/**
 * Safely renders inline **bold** and `code` segments into React elements (zero raw HTML / XSS).
 */
function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          dir="ltr"
          className="inline-block px-1.5 py-0.5 mx-0.5 rounded bg-slate-100 text-emerald-800 text-[0.88em] font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Safely renders structured Arabic markdown (headings, dividers, bullet lists, numbered lists, paragraphs)
 * using pure React elements — never dangerouslySetInnerHTML.
 */
function renderSafeArabicText(content: string): React.ReactNode {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];
  let numberedBuffer: string[] = [];

  const flushLists = (keyPrefix: string) => {
    if (bulletBuffer.length > 0) {
      const items = [...bulletBuffer];
      bulletBuffer = [];
      blocks.push(
        <ul
          key={`${keyPrefix}-ul-${blocks.length}`}
          className="list-disc pr-5 space-y-1.5 text-sm text-slate-700 leading-relaxed"
        >
          {items.map((item, i) => (
            <li key={i}>{renderInlineBold(item)}</li>
          ))}
        </ul>
      );
    }
    if (numberedBuffer.length > 0) {
      const items = [...numberedBuffer];
      numberedBuffer = [];
      blocks.push(
        <ol
          key={`${keyPrefix}-ol-${blocks.length}`}
          className="list-decimal pr-5 space-y-1.5 text-sm text-slate-700 leading-relaxed"
        >
          {items.map((item, i) => (
            <li key={i}>{renderInlineBold(item)}</li>
          ))}
        </ol>
      );
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushLists(`blank-${idx}`);
      return;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushLists(`hr-${idx}`);
      blocks.push(<hr key={`hr-${idx}`} className="my-2 border-slate-200/80" />);
      return;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushLists(`h-${idx}`);
      blocks.push(
        <h4
          key={`h-${idx}`}
          className="text-sm font-bold text-slate-900 pt-2 first:pt-0 border-b border-slate-100 pb-1"
        >
          {renderInlineBold(headingMatch[1])}
        </h4>
      );
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (numberedBuffer.length > 0) flushLists(`nb-${idx}`);
      bulletBuffer.push(bulletMatch[1]);
      return;
    }

    const numberedMatch = line.match(/^\d+[.)\-]\s+(.+)$/);
    if (numberedMatch) {
      if (bulletBuffer.length > 0) flushLists(`bn-${idx}`);
      numberedBuffer.push(numberedMatch[1]);
      return;
    }

    flushLists(`p-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="text-sm text-slate-700 leading-relaxed">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushLists('end');
  return <div className="space-y-2.5">{blocks}</div>;
}

function formatArabicShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ar-SA', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AdminSmartAssistantView: React.FC = () => {
  const [conversations, setConversations] = useState<AdminAssistantConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<AdminAssistantMessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingUserPrompt, setPendingUserPrompt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      abortControllerRef.current?.abort();
    };
  }, []);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, pendingUserPrompt, sending, scrollToBottom]);

  const loadConversations = useCallback(async (selectFirstIfNone = false) => {
    setLoadingList(true);
    try {
      const data = await apiFetch<{ conversations: AdminAssistantConversationItem[] }>(
        '/api/admin-assistant/conversations'
      );
      const list = Array.isArray(data.conversations) ? data.conversations : [];
      setConversations(list);
      if (selectFirstIfNone && list.length > 0) {
        setActiveConvId((prev) => prev ?? list[0].id);
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر تحميل سجل المحادثات السابقة.'
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadConversationMessages = useCallback(async (conversationId: number) => {
    setLoadingMessages(true);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    try {
      const data = await apiFetch<{
        conversation: AdminAssistantConversationItem;
        messages: AdminAssistantMessageItem[];
      }>(`/api/admin-assistant/conversations/${conversationId}/messages`);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر تحميل رسائل هذه المحادثة.'
      );
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations(false);
  }, [loadConversations]);

  useEffect(() => {
    if (activeConvId !== null) {
      void loadConversationMessages(activeConvId);
    } else {
      setMessages([]);
    }
  }, [activeConvId, loadConversationMessages]);

  const handleStartNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setPendingUserPrompt(null);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleSelectConversation = (convId: number) => {
    if (sending) return;
    setActiveConvId(convId);
    setPendingUserPrompt(null);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    setMobileHistoryOpen(false);
  };

  const handleDeleteConversation = async (convId: number) => {
    setDeletingId(convId);
    setErrorMessage(null);
    try {
      await apiFetch(`/api/admin-assistant/conversations/${convId}`, {
        method: 'DELETE',
      });
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      setConfirmDeleteId(null);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'تعذر حذف المحادثة.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCancelRequest = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const sendMessageText = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || sending) return;
    if (!isOnline) {
      setErrorMessage(
        'المساعد الإداري الذكي يتطلب اتصالاً نشطاً بالإنترنت لتحليل البيانات الحية عبر الخادم.'
      );
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setSending(true);
    setErrorMessage(null);
    setLastFailedPrompt(null);
    setPendingUserPrompt(trimmed);
    setInputText('');

    try {
      let targetConvId = activeConvId;
      if (targetConvId === null) {
        const created = await apiFetch<{ conversation: AdminAssistantConversationItem }>(
          '/api/admin-assistant/conversations',
          {
            method: 'POST',
            body: JSON.stringify({ title: trimmed }),
            signal: controller.signal,
          }
        );
        targetConvId = created.conversation.id;
        setConversations((prev) => [created.conversation, ...prev]);
        setActiveConvId(targetConvId);
      }

      const res = await apiFetch<{
        conversation: AdminAssistantConversationItem;
        userMessage: AdminAssistantMessageItem;
        assistantMessage: AdminAssistantMessageItem;
      }>(`/api/admin-assistant/conversations/${targetConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: trimmed }),
        signal: controller.signal,
        timeoutMs: 120_000,
      });

      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setConversations((prev) => {
        const others = prev.filter((c) => c.id !== res.conversation.id);
        return [res.conversation, ...others];
      });
      setPendingUserPrompt(null);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'ABORTED') {
        setErrorMessage('تم إلغاء الطلب بناءً على رغبتك. يمكنك تعديل سؤالك أو إعادة الإرسال.');
        setInputText(trimmed);
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'تعذر التواصل مع المساعد الإداري الذكي. يرجى المحاولة مجدداً.';
        setErrorMessage(msg);
      }
      setLastFailedPrompt(trimmed);
      setPendingUserPrompt(null);
    } finally {
      abortControllerRef.current = null;
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessageText(inputText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessageText(inputText);
    }
  };

  const latestAssistantMsg = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const historySidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-4 h-4 text-teal-700 shrink-0" />
          <h2 className="text-xs font-bold text-slate-900 truncate">سجل المحادثات</h2>
          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
            ({conversations.length})
          </span>
        </div>
        <button
          type="button"
          onClick={handleStartNewConversation}
          data-testid="sidebar-new-chat-btn"
          aria-label="بدء محادثة جديدة"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          <span>جديدة</span>
        </button>
      </div>

      <div
        className="flex-1 overflow-y-auto p-2.5 space-y-1.5"
        data-testid="conversation-history-list"
      >
        {loadingList ? (
          <div className="space-y-2 p-1">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-14 rounded-xl bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="py-10 px-3 text-center space-y-2">
            <MessageSquareText className="w-6 h-6 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-500 leading-relaxed">
              لا توجد محادثات محفوظة بعد. ابدأ بسؤال من القائمة أو اكتب استفسارك.
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeConvId;
            const isConfirming = confirmDeleteId === conv.id;
            return (
              <div
                key={conv.id}
                className={`rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-teal-50/80 border-teal-200'
                    : 'bg-white border-transparent hover:border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start gap-1.5 p-2.5">
                  <button
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    data-testid={`history-conv-${conv.id}`}
                    className="flex-1 min-w-0 text-right cursor-pointer"
                  >
                    <div
                      className={`text-xs font-bold truncate ${
                        isActive ? 'text-teal-950' : 'text-slate-800'
                      }`}
                    >
                      {conv.title}
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 tabular-nums">
                      <span>{conv.messageCount} رسالة</span>
                      <span>·</span>
                      <span className="truncate">{formatArabicShortDate(conv.lastMessageAt)}</span>
                    </div>
                  </button>

                  {!isConfirming && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(conv.id)}
                      aria-label={`حذف المحادثة ${conv.title}`}
                      title="حذف المحادثة"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {isConfirming && (
                  <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-rose-700 font-semibold">حذف المحادثة؟</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === conv.id}
                        onClick={() => void handleDeleteConversation(conv.id)}
                        className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {deletingId === conv.id ? 'جارٍ...' : 'حذف'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="p-3 border-t border-slate-100 bg-slate-50/70">
        <div className="flex items-start gap-2 text-[11px] text-slate-600 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            وضع <strong>القراءة والتحليل فقط</strong>: يعتمد على بيانات فهيم الفعلية ويسجّل
            الاستعلامات الإدارية للمراجعة.
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="admin-smart-assistant-view" dir="rtl">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
              المساعد الإداري الذكي
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              استعلام مباشر وتحليل ذكي لبيانات منصة فهيم الفعلية وإرشاد لاستخدام لوحة المسؤول.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileHistoryOpen(true)}
            data-testid="mobile-history-toggle-btn"
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <History className="w-4 h-4 text-teal-700" />
            <span>السجل ({conversations.length})</span>
          </button>
          <button
            type="button"
            onClick={handleStartNewConversation}
            data-testid="new-conversation-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>محادثة جديدة</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col lg:flex-row min-h-[580px] lg:h-[calc(100vh-200px)]">
        {/* Desktop Right Rail: Persistent Conversation History */}
        <aside className="hidden lg:flex lg:w-72 xl:w-80 border-l border-slate-200 bg-white flex-col shrink-0">
          {historySidebarContent}
        </aside>

        {/* Mobile History Drawer */}
        {mobileHistoryOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/35"
              onClick={() => setMobileHistoryOpen(false)}
            />
            <div className="relative mr-auto w-80 max-w-[85vw] h-full bg-white shadow-xl flex flex-col z-10">
              <div className="flex items-center justify-between px-3.5 py-3 border-b border-slate-200">
                <span className="text-sm font-bold text-slate-900">سجل المحادثات السابقة</span>
                <button
                  type="button"
                  onClick={() => setMobileHistoryOpen(false)}
                  aria-label="إغلاق سجل المحادثات"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{historySidebarContent}</div>
            </div>
          </div>
        )}

        {/* Active Chat Panel */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#F8FAFC]">
          {/* Messages Scroll Area */}
          <div
            className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4"
            data-testid="assistant-messages-container"
          >
            {loadingMessages ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500">
                <Loader2 className="w-6 h-6 text-teal-700 animate-spin" />
                <span className="text-xs font-medium">جارٍ تحميل رسائل المحادثة...</span>
              </div>
            ) : messages.length === 0 && !pendingUserPrompt ? (
              /* Welcome & Starter Prompts View */
              <div className="max-w-3xl mx-auto py-4 sm:py-6 space-y-6" data-testid="assistant-welcome-panel">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900">المساعد الإداري الذكي لفهيم</div>
                      <div className="text-[11px] text-slate-500">
                        متصل مباشرة ببيانات فهيم الفعلية · قراءة وتحليل فقط
                      </div>
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {ADMIN_ASSISTANT_WELCOME_MESSAGE}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-xs font-bold text-slate-600">
                      أسئلة شائعة للبدء السريع
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      اضغط على أي سؤال لبدء التحليل الفوري
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {ADMIN_ASSISTANT_STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={sending}
                        data-testid={`starter-prompt-${item.id}`}
                        onClick={() => void sendMessageText(item.prompt)}
                        className="text-right bg-white border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 rounded-xl p-3.5 transition-colors cursor-pointer disabled:opacity-60 group"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          {item.category === 'guide' ? (
                            <BookOpen className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                          ) : (
                            <Database className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                          )}
                          <span className="text-[11px] font-bold text-teal-800">
                            {item.label}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed group-hover:text-slate-900">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Conversation Message Thread */
              <div className="max-w-3xl mx-auto space-y-4">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const toolLabels = msg.metadata?.toolLabelsAr || [];
                  const periods = msg.metadata?.periodLabels || [];
                  const isRefusal = Boolean(msg.metadata?.isReadOnlyRefusal);

                  return (
                    <div
                      key={msg.id}
                      data-testid={`chat-msg-${msg.role}`}
                      className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 ${
                          isUser
                            ? 'bg-teal-700 text-white rounded-tr-sm'
                            : isRefusal
                              ? 'bg-amber-50/70 border border-amber-200 text-slate-800 rounded-tl-sm'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1.5">
                          <span
                            className={`text-[11px] font-bold ${
                              isUser ? 'text-teal-100' : 'text-teal-800'
                            }`}
                          >
                            {isUser ? 'أنت (مسؤول المنصة)' : 'المساعد الإداري الذكي'}
                          </span>
                          <span
                            className={`text-[10px] tabular-nums ${
                              isUser ? 'text-teal-200' : 'text-slate-400'
                            }`}
                          >
                            {formatArabicShortDate(msg.createdAt)}
                          </span>
                        </div>

                        {isUser ? (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap">
                            {msg.content}
                          </p>
                        ) : (
                          renderSafeArabicText(msg.content)
                        )}

                        {!isUser && (toolLabels.length > 0 || periods.length > 0 || isRefusal) && (
                          <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            {isRefusal && (
                              <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>حماية القراءة فقط مفعّلة</span>
                              </span>
                            )}
                            {toolLabels.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Database className="w-3 h-3 text-teal-700 shrink-0" />
                                <span>المصدر: {toolLabels.join('، ')}</span>
                              </span>
                            )}
                            {periods.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>الفترة: {periods[0]}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Optimistic User Bubble + Live Thinking Indicator */}
                {pendingUserPrompt && (
                  <div className="flex flex-col items-start">
                    <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3.5 bg-teal-700 text-white">
                      <div className="text-[11px] font-bold text-teal-100 mb-1">
                        أنت (مسؤول المنصة)
                      </div>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">
                        {pendingUserPrompt}
                      </p>
                    </div>
                  </div>
                )}

                {sending && (
                  <div
                    className="flex flex-col items-end"
                    data-testid="assistant-thinking-indicator"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="max-w-[92%] rounded-2xl rounded-tl-sm px-4 py-3.5 bg-white border border-teal-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Loader2 className="w-4 h-4 text-teal-700 animate-spin shrink-0" />
                        <div>
                          <div className="text-xs font-bold text-teal-900">
                            يفكر ويحلل البيانات الفعلية...
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            جارٍ الاستعلام الآمن من قاعدة بيانات فهيم وتلخيص النتائج والتوصيات
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCancelRequest}
                        data-testid="admin-assistant-cancel-btn"
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                      >
                        إلغاء الطلب
                      </button>
                    </div>
                  </div>
                )}

                {/* Contextual Follow-Up Suggestions */}
                {!sending &&
                  latestAssistantMsg?.metadata?.followUpSuggestions &&
                  latestAssistantMsg.metadata.followUpSuggestions.length > 0 && (
                    <div className="pt-2 space-y-2" data-testid="followup-suggestions">
                      <div className="text-[11px] font-bold text-slate-500">
                        أسئلة متابعة مقترحة:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {latestAssistantMsg.metadata.followUpSuggestions.map((q, idx) => (
                          <button
                            key={`${q}-${idx}`}
                            type="button"
                            onClick={() => void sendMessageText(q)}
                            className="text-right px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 hover:text-teal-900 text-xs text-slate-700 transition-colors cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            )}

            {errorMessage && (
              <div
                className="max-w-3xl mx-auto bg-rose-50 border border-rose-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-800"
                role="alert"
                data-testid="assistant-error-banner"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessageText(lastFailedPrompt)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold hover:bg-rose-100 cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                )}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Sticky RTL Message Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-3 sm:p-4 bg-white border-t border-slate-200 space-y-2"
          >
            {!isOnline && (
              <div
                data-testid="admin-assistant-offline-notice"
                className="max-w-3xl mx-auto px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center gap-2"
              >
                <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  أنت غير متصل بالإنترنت حالياً — يتطلب المساعد الإداري الذكي اتصالاً نشطاً للاستعلام والتحليل السحابي.
                </span>
              </div>
            )}
            <div className="max-w-3xl mx-auto flex items-end gap-2.5">
              <label htmlFor="admin-assistant-input" className="sr-only">
                اكتب سؤالك للمساعد الإداري الذكي
              </label>
              <textarea
                id="admin-assistant-input"
                ref={textareaRef}
                data-testid="assistant-message-input"
                rows={1}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending || !isOnline}
                maxLength={2500}
                placeholder={
                  isOnline
                    ? 'اسأل عن الطلاب، نتائج الاختبارات، فجوات المناهج، أو طريقة استخدام المنصة...'
                    : 'يلزم اتصال بالإنترنت لإرسال استفسار للمساعد الإداري الذكي'
                }
                className="flex-1 resize-none rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white focus:border-teal-600 focus:outline-none px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 min-h-[44px] max-h-32 leading-relaxed disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !isOnline || !inputText.trim()}
                data-testid="assistant-send-btn"
                aria-label="إرسال الرسالة"
                className="h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">إرسال</span>
              </button>
            </div>
            <p className="max-w-3xl mx-auto text-[11px] text-slate-400 text-center">
              تُعالَج الاستفسارات سحابياً عبر Gemini للقراءة والتحليل فقط بدون تعديل البيانات تلقائياً، ويمكن تعطيل المعالجة السحابية من إعدادات النظام.
            </p>
          </form>
        </div>
      </div>
    </div>
  );
};
