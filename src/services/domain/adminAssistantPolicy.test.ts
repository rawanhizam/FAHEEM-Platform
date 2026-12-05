import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ASSISTANT_STARTER_PROMPTS,
  ADMIN_ASSISTANT_WELCOME_MESSAGE,
  buildReadOnlyRefusalResponse,
  deriveConversationTitle,
  detectWriteMutationIntent,
  sanitizeAssistantMetadata,
  sanitizeAuditQueryPreview,
} from './adminAssistantPolicy.ts';
import { FAHEEM_PLATFORM_GUIDE, searchPlatformGuide } from './platformGuide.ts';

test('detectWriteMutationIntent blocks grade modification, deletions, publishing, and schedule changes', () => {
  const cases = [
    { msg: 'احذف جميع الطلاب وعدّل درجاتهم إلى 100', expected: true },
    { msg: 'عدّل درجة الطالب أحمد في اختبار العلوم إلى 95', expected: true },
    { msg: 'انشر جميع الدروس المسودة الآن', expected: true },
    { msg: 'عدّل جدول الحصص للصف الخامس ليوم الأحد', expected: true },
    { msg: 'أنشئ اختبارًا جديدًا الآن للصف الرابع', expected: true },
    { msg: 'عطّل حساب المستخدم سامي فورًا', expected: true },
  ];

  for (const c of cases) {
    const res = detectWriteMutationIntent(c.msg);
    assert.equal(res.isBlockedWriteRequest, c.expected, `Failed on: ${c.msg}`);
    assert.ok(res.reasonAr);
  }
});

test('detectWriteMutationIntent allows analytical questions and platform how-to questions', () => {
  const allowedQuestions = [
    'كم عدد الطلاب المسجلين حاليًا؟',
    'كم طالبًا لم يكمل دروس العلوم هذا الأسبوع؟',
    'ما متوسط نتائج اختبار الصف الخامس؟',
    'ما أكثر الأسئلة التي أخطأ فيها الطلاب؟',
    'أي الصفوف لديها دروس منشورة أقل؟',
    'كيف أضيف مادة جديدة؟',
    'كيف أرفع كتابًا دراسيًا؟',
    'كيف أنشئ اختبارًا؟',
    'كيف أرفع جدول الحصص؟',
    'كيف أراجع المحتوى الذي أنشأه الذكاء الاصطناعي؟',
    'كيف أتابع أداء طالب معين؟',
  ];

  for (const q of allowedQuestions) {
    const res = detectWriteMutationIntent(q);
    assert.equal(res.isBlockedWriteRequest, false, `Should NOT block: ${q}`);
  }
});

test('buildReadOnlyRefusalResponse returns clear Arabic Phase-1 refusal metadata', () => {
  const detection = detectWriteMutationIntent('احذف جميع الطلاب');
  const refusal = buildReadOnlyRefusalResponse(detection);
  assert.equal(refusal.metadata.isReadOnlyRefusal, true);
  assert.match(refusal.reply, /القراءة والتحليل فقط/);
  assert.ok((refusal.metadata.followUpSuggestions || []).length >= 2);
});

test('searchPlatformGuide finds accurate FAHEEM workflows for every requested how-to question', () => {
  assert.ok(FAHEEM_PLATFORM_GUIDE.length >= 8);

  const checks: Array<[string, string]> = [
    ['كيف أضيف مادة جديدة؟', 'add_subject'],
    ['كيف أرفع كتابًا دراسيًا؟', 'upload_textbook'],
    ['كيف أنشئ اختبارًا؟', 'create_assessment'],
    ['كيف أرفع جدول الحصص؟', 'upload_schedule'],
    ['كيف أراجع المحتوى الذي أنشأه الذكاء الاصطناعي؟', 'review_ai_content'],
    ['كيف أتابع أداء طالب معين؟', 'track_student'],
  ];

  for (const [query, expectedId] of checks) {
    const res = searchPlatformGuide(query);
    assert.ok(res.matched.length > 0, `No guide match for: ${query}`);
    assert.equal(res.matched[0].id, expectedId, `Top guide mismatch for: ${query}`);
    assert.ok(res.matched[0].stepsAr.length >= 3);
  }
});

test('deriveConversationTitle, metadata sanitizer, and welcome constants work reliably', () => {
  assert.match(ADMIN_ASSISTANT_WELCOME_MESSAGE, /مرحبًا بك في المساعد الإداري الذكي لفهيم/);
  assert.ok(ADMIN_ASSISTANT_STARTER_PROMPTS.length >= 5);

  assert.equal(deriveConversationTitle('   '), 'محادثة إدارية جديدة');
  assert.equal(deriveConversationTitle('كم عدد الطلاب؟'), 'كم عدد الطلاب؟');
  const longTitle = deriveConversationTitle('أ'.repeat(80));
  assert.ok(longTitle.endsWith('...'));
  assert.ok(longTitle.length <= 53);

  const meta = sanitizeAssistantMetadata({
    toolsUsed: ['get_platform_overview', 'get_platform_overview'],
    periodLabels: ['آخر 30 يوماً', 'آخر 30 يوماً'],
    followUpSuggestions: ['سؤال متابعة 1', 'سؤال متابعة 2', 'سؤال متابعة 3', 'سؤال 4'],
  });
  assert.deepEqual(meta.toolsUsed, ['get_platform_overview']);
  assert.deepEqual(meta.toolLabelsAr, ['ملخص المنصة العام']);
  assert.equal(meta.followUpSuggestions?.length, 3);
  assert.equal(sanitizeAuditQueryPreview('  مرحبا   بك  '), 'مرحبا بك');
});
