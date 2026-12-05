const TECHNICAL_LEAK_PATTERNS: RegExp[] = [
  /<!doctype\s+html/i,
  /<html[\s>]/i,
  /<body[\s>]/i,
  /<head[\s>]/i,
  /<pre[\s>]/i,
  /\bat\s+[A-Za-z0-9_$.]+\s*\(/,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError):/,
  /\b(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ERR_CONNECTION|ERR_NETWORK)\b/i,
  /\b(SELECT|INSERT|UPDATE|DELETE)\b.+\b(FROM|INTO|SET|WHERE)\b/i,
  /\b(drizzle|pg_catalog|postgres|psycopg|sequelize|prisma|sqlstate|column ".*" does not exist|relation ".*" does not exist)\b/i,
  /\b(Cannot\s+(GET|POST|PUT|PATCH|DELETE)\s+\/)/i,
  /\b(Unexpected token|JSON\.parse|Failed to fetch|NetworkError|Load failed|AbortError)\b/i,
  /\b(Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i,
  /\bFirebase:\s*Error\b/i,
];

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

export function isSessionExpiredStatus(statusCode?: number): boolean {
  return statusCode === 401;
}

export function fallbackArabicErrorForStatus(statusCode?: number): string {
  switch (statusCode) {
    case 400:
      return 'يرجى التحقق من البيانات المدخلة والمحاولة مرة أخرى.';
    case 401:
      return 'انتهت صلاحية جلستك أو أن بيانات الدخول غير صحيحة. يرجى تسجيل الدخول مرة أخرى.';
    case 403:
      return 'ليس لديك صلاحية للوصول إلى هذا المحتوى أو تنفيذ هذا الإجراء.';
    case 404:
      return 'العنصر المطلوب غير موجود أو تم حذفه.';
    case 409:
      return 'تعارض في البيانات: قد يكون هذا العنصر مسجلاً مسبقاً.';
    case 413:
      return 'حجم الملف المرفق أكبر من الحد المسموح به.';
    case 429:
      return 'تم إرسال عدة طلبات متتالية. يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
    case 502:
    case 503:
    case 504:
      return 'الخدمة غير متاحة مؤقتاً. يرجى المحاولة مرة أخرى بعد قليل.';
    default:
      if (statusCode && statusCode >= 500) {
        return 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.';
      }
      return 'تعذر إكمال العملية حالياً. يرجى المحاولة مرة أخرى.';
  }
}

export function sanitizeUserErrorMessage(
  raw: unknown,
  statusCode?: number
): string {
  const rawText =
    typeof raw === 'string'
      ? raw.trim()
      : raw instanceof Error
        ? raw.message.trim()
        : '';

  if (!rawText) {
    return fallbackArabicErrorForStatus(statusCode);
  }

  // Firebase Auth friendly Arabic mappings
  if (/auth\/popup-closed-by-user/i.test(rawText)) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
  }
  if (/auth\/cancelled-popup-request/i.test(rawText)) {
    return 'تم إلغاء طلب تسجيل الدخول السابق. يرجى المحاولة مجدداً.';
  }
  if (/auth\/network-request-failed/i.test(rawText)) {
    return 'تعذر الاتصال بالخادم. يرجى التحقق من اتصالك بالإنترنت.';
  }
  if (/auth\/invalid-email/i.test(rawText)) {
    return 'صيغة البريد الإلكتروني غير صحيحة.';
  }
  if (/auth\/user-not-found|auth\/wrong-password|auth\/invalid-credential/i.test(rawText)) {
    return 'بيانات الدخول غير صحيحة.';
  }
  if (/auth\/too-many-requests/i.test(rawText)) {
    return 'تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
  }
  if (/auth\/expired-action-code|auth\/invalid-action-code/i.test(rawText)) {
    return 'رابط التحقق أو المصادقة غير صالح أو انتهت صلاحيته. يرجى طلب رابط جديد.';
  }

  // Reject any HTML, stack traces, SQL, or low-level technical errors
  for (const pattern of TECHNICAL_LEAK_PATTERNS) {
    if (pattern.test(rawText)) {
      return fallbackArabicErrorForStatus(statusCode);
    }
  }

  // If the message contains Arabic and is concise, preserve it directly
  if (containsArabic(rawText) && rawText.length <= 320) {
    return rawText;
  }

  // Pure English / cryptic server messages never leak to Arabic users
  return fallbackArabicErrorForStatus(statusCode);
}
