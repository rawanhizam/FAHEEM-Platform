import {
  isSessionExpiredStatus,
  sanitizeUserErrorMessage,
} from '../services/domain/errorHandling';

// In-memory auth token holder (never stored in localStorage per security policy)
let activeBearerToken: string | null = null;
let sessionExpiredListener: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null) {
  activeBearerToken = token;
}

export function getAuthToken(): string | null {
  return activeBearerToken;
}

export function setSessionExpiredHandler(
  handler: ((message: string) => void) | null
) {
  sessionExpiredListener = handler;
}

function maybeNotifySessionExpired(path: string, status: number) {
  if (!isSessionExpiredStatus(status)) return;
  // Do not trigger session-expired redirect for explicit login/auth-check calls
  if (
    path.includes('/api/auth/login') ||
    path.includes('/api/auth/register-guardian') ||
    path.includes('/api/auth/email-otp') ||
    path.includes('/api/auth/verify-email-link') ||
    path.includes('/api/auth/me')
  ) {
    return;
  }
  if (activeBearerToken && sessionExpiredListener) {
    activeBearerToken = null;
    sessionExpiredListener('انتهت صلاحية جلستك. يرجى تسجيل الدخول مرة أخرى للمتابعة.');
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  latest?: unknown;
  retryable: boolean;

  constructor(
    message: string,
    status: number,
    code?: string,
    latest?: unknown,
    retryable = true
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.latest = latest;
    this.retryable = retryable;
  }
}

export function generateIdempotencyKey(prefix = 'req'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function generateAiOperationId(prefix = 'aiop'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export interface ApiFetchOptions extends RequestInit {
  idempotencyKey?: string;
  operationId?: string;
  timeoutMs?: number;
  retries?: number;
}

const DEFAULT_API_TIMEOUT_MS = 35_000;
const LONG_API_TIMEOUT_MS = 140_000;

function resolveTimeoutMs(path: string, explicit?: number): number {
  if (typeof explicit === 'number' && explicit > 0) return explicit;
  if (
    path.includes('/api/ai/') ||
    path.includes('/api/smart-imports/') ||
    path.includes('/api/textbook/') ||
    path.includes('/api/admin-assistant/') ||
    path.includes('/api/library-3d/generate')
  ) {
    return LONG_API_TIMEOUT_MS;
  }
  return DEFAULT_API_TIMEOUT_MS;
}

async function fetchWithTimeoutAndSignal(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        'استغرق الطلب وقتاً أطول من المتوقع بسبب بطء الشبكة. يرجى إعادة المحاولة.',
        408,
        'TIMEOUT'
      );
    }
    if (externalSignal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new ApiError('تم إلغاء الطلب بناءً على رغبتك.', 0, 'ABORTED');
    }
    throw new ApiError(
      'تعذر الوصول إلى الخادم. تأكد من اتصالك بالإنترنت وحاول مجدداً.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const { idempotencyKey, operationId, timeoutMs, retries, ...fetchInit } = options;
  const headers = new Headers(fetchInit.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (!headers.has('Content-Type') && !(fetchInit.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  if (idempotencyKey) {
    headers.set('X-Idempotency-Key', idempotencyKey);
  }
  if (operationId) {
    headers.set('X-Ai-Operation-Id', operationId);
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(
      'لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.',
      0,
      'OFFLINE'
    );
  }

  const method = String(fetchInit.method || 'GET').toUpperCase();
  const maxRetries = typeof retries === 'number' ? Math.max(0, retries) : method === 'GET' ? 1 : 0;
  const effectiveTimeout = resolveTimeoutMs(path, timeoutMs);

  let res: Response | null = null;
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      res = await fetchWithTimeoutAndSignal(
        path,
        {
          ...fetchInit,
          credentials: 'same-origin',
          headers,
        },
        effectiveTimeout
      );
      if (
        attempt < maxRetries &&
        method === 'GET' &&
        (res.status === 502 || res.status === 503 || res.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, 650 * (attempt + 1)));
        continue;
      }
      break;
    } catch (err) {
      lastErr = err;
      const isAbort = err instanceof ApiError && err.code === 'ABORTED';
      if (isAbort || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 650 * (attempt + 1)));
    }
  }

  if (!res) {
    throw lastErr instanceof ApiError
      ? lastErr
      : new ApiError(
          'تعذر الوصول إلى الخادم. تأكد من اتصالك بالإنترنت وحاول مجدداً.',
          0,
          'NETWORK_ERROR'
        );
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    maybeNotifySessionExpired(path, res.status);
    const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    const rawMsg = obj && 'error' in obj ? obj.error : text;
    const code = obj && typeof obj.code === 'string' ? obj.code : undefined;
    const latest = obj && 'latest' in obj ? obj.latest : undefined;
    const retryable =
      obj && typeof obj.retryable === 'boolean'
        ? obj.retryable
        : res.status === 408 || res.status === 429 || res.status >= 500;
    throw new ApiError(
      sanitizeUserErrorMessage(rawMsg, res.status),
      res.status,
      code,
      latest,
      retryable
    );
  }

  return data as T;
}

export interface AiOperationStatusResponse {
  operation: {
    operationId: string;
    feature: string;
    stage: 'sending' | 'analyzing' | 'processing' | 'completed' | 'failed';
    stageLabelAr: string;
    detailAr: string;
    modelUsed: string | null;
    errorMessageAr: string | null;
    retryable: boolean;
    startedAt: string;
    updatedAt: string;
  };
}

export async function fetchAiOperationStatus(
  operationId: string
): Promise<AiOperationStatusResponse | null> {
  if (!operationId) return null;
  try {
    return await apiFetch<AiOperationStatusResponse>(
      `/api/ai/operations/${encodeURIComponent(operationId)}`,
      { method: 'GET', timeoutMs: 6_000, retries: 0 }
    );
  } catch {
    return null;
  }
}

export async function downloadProtectedAsset(
  url: string,
  fallbackFilename = 'file'
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تنزيل الملفات والكتب يتطلب اتصالاً بالإنترنت.');
  }
  const headers = new Headers({ 'X-Requested-With': 'XMLHttpRequest' });
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  const res = await fetchWithTimeoutAndSignal(
    url,
    { method: 'GET', credentials: 'same-origin', headers },
    LONG_API_TIMEOUT_MS
  );
  if (!res.ok) {
    maybeNotifySessionExpired(url, res.status);
    const text = await res.text();
    let rawMsg: unknown = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) rawMsg = parsed.error;
    } catch {
      rawMsg = text;
    }
    throw new Error(sanitizeUserErrorMessage(rawMsg, res.status));
  }

  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  let filename = fallbackFilename;
  const utf8Match = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      filename = decodeURIComponent(utf8Match[1]);
    } catch {
      filename = fallbackFilename;
    }
  } else {
    const basicMatch = cd.match(/filename="([^"]+)"/i);
    if (basicMatch?.[1]) filename = basicMatch[1];
  }

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

export async function fetchProtectedBlob(url: string): Promise<Blob> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تحميل الملفات يتطلب اتصالاً بالإنترنت.');
  }
  const headers = new Headers({ 'X-Requested-With': 'XMLHttpRequest' });
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  const res = await fetchWithTimeoutAndSignal(
    url,
    { method: 'GET', credentials: 'same-origin', headers },
    LONG_API_TIMEOUT_MS
  );
  if (!res.ok) {
    maybeNotifySessionExpired(url, res.status);
    const text = await res.text();
    let rawMsg: unknown = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) rawMsg = parsed.error;
    } catch {
      rawMsg = text;
    }
    throw new Error(sanitizeUserErrorMessage(rawMsg, res.status));
  }
  return res.blob();
}

export async function fetchProtectedBlobUrl(url: string): Promise<string> {
  const blob = await fetchProtectedBlob(url);
  return URL.createObjectURL(blob);
}

export async function fetchProtectedArrayBuffer(url: string): Promise<ArrayBuffer> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تحميل النموذج ثلاثي الأبعاد يتطلب اتصالاً بالإنترنت.');
  }
  const headers = new Headers({ 'X-Requested-With': 'XMLHttpRequest' });
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  const res = await fetchWithTimeoutAndSignal(
    url,
    { method: 'GET', credentials: 'same-origin', headers },
    LONG_API_TIMEOUT_MS
  );
  if (!res.ok) {
    maybeNotifySessionExpired(url, res.status);
    const text = await res.text();
    let rawMsg: unknown = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) rawMsg = parsed.error;
    } catch {
      rawMsg = text;
    }
    throw new Error(sanitizeUserErrorMessage(rawMsg, res.status));
  }
  return res.arrayBuffer();
}

export async function downloadProtectedPostFile(
  url: string,
  payload: Record<string, unknown>,
  fallbackFilename = 'report.xlsx'
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تصدير التقارير يتطلب اتصالاً بالإنترنت.');
  }
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  });
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  const res = await fetchWithTimeoutAndSignal(
    url,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload),
    },
    LONG_API_TIMEOUT_MS
  );
  if (!res.ok) {
    maybeNotifySessionExpired(url, res.status);
    const text = await res.text();
    let rawMsg: unknown = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) rawMsg = parsed.error;
    } catch {
      rawMsg = text;
    }
    throw new Error(sanitizeUserErrorMessage(rawMsg, res.status));
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  let filename = fallbackFilename;
  const basicMatch = cd.match(/filename="([^"]+)"/i);
  if (basicMatch?.[1]) filename = basicMatch[1];

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

