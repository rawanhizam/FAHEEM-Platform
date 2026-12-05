import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSanitizedOfflineLessonPack,
  computeOfflineStorageSummary,
  formatOfflineStorageArabic,
  mergeOfflineProgressQueue,
} from './offlineLearning.ts';

describe('Optional Offline Learning Domain Logic', () => {
  it('rejects unpublished draft lessons for students', () => {
    const res = buildSanitizedOfflineLessonPack({
      lesson: {
        id: 10,
        subjectId: 2,
        title: 'مسودة درس',
        status: 'draft',
        explanation: 'محتوى غير منشور',
      },
      subjectTitle: 'العلوم',
      gradeName: 'الصف الخامس',
    });
    assert.equal(res.ok, false);
  });

  it('builds a clean sanitized offline lesson pack without sensitive fields', () => {
    const res = buildSanitizedOfflineLessonPack({
      lesson: {
        id: 42,
        subjectId: 5,
        title: 'الكسور الاعتيادية',
        status: 'published',
        objectives: ['فهم البسط والمقام', ''],
        explanation: 'شرح مفصل للكسور',
        definitions: [{ term: 'البسط', definition: 'العدد العلوي في الكسر' }],
        examples: [{ title: 'مثال 1', content: 'نصف البيتزا = 1/2' }],
        activities: [{ title: 'نشاط تطبيقي', prompt: 'ارسم كسراً يمثل الربع', type: 'practice' }],
        version: 3,
        completed: false,
      },
      subjectTitle: 'الرياضيات',
      gradeName: 'الصف الخامس',
      pdfMeta: {
        assetId: 77,
        title: 'ملف الدرس',
        originalFilename: 'fractions.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 120_000,
      },
      pdfByteLength: 120_000,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.pack.lessonId, 42);
      assert.equal(res.pack.objectives.length, 1);
      assert.equal(res.pack.hasPdfBlob, true);
      assert.equal(res.pack.pdfSizeBytes, 120_000);
      assert.ok(res.pack.totalSizeBytes > 120_000);
      const serialized = JSON.stringify(res.pack);
      assert.ok(!serialized.includes('password'));
      assert.ok(!serialized.includes('token'));
    }
  });

  it('deduplicates and resolves conflicting offline progress events by latest timestamp', () => {
    const q1 = mergeOfflineProgressQueue([], {
      clientEventId: 'ev-1',
      lessonId: 5,
      completed: false,
      recordedAt: '2026-12-04T10:00:00.000Z',
    });
    const q2 = mergeOfflineProgressQueue(q1, {
      clientEventId: 'ev-2',
      lessonId: 5,
      completed: true,
      recordedAt: '2026-12-04T10:05:00.000Z',
    });
    const q3 = mergeOfflineProgressQueue(q2, {
      clientEventId: 'ev-older',
      lessonId: 5,
      completed: false,
      recordedAt: '2026-12-04T09:50:00.000Z',
    });

    assert.equal(q3.length, 1);
    assert.equal(q3[0].completed, true);
    assert.equal(q3[0].clientEventId, 'ev-2');
  });

  it('computes accurate storage summary and Arabic size labels', () => {
    const p1 = buildSanitizedOfflineLessonPack({
      lesson: { id: 1, subjectId: 1, title: 'درس 1', status: 'published', explanation: 'نص' },
      subjectTitle: 'العلوم',
      gradeName: 'الصف الرابع',
      nowIso: '2026-12-04T08:00:00.000Z',
    });
    const p2 = buildSanitizedOfflineLessonPack({
      lesson: { id: 2, subjectId: 1, title: 'درس 2', status: 'published', explanation: 'نص' },
      subjectTitle: 'العلوم',
      gradeName: 'الصف الرابع',
      pdfMeta: {
        assetId: 9,
        title: 'PDF',
        originalFilename: 'a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2_097_152,
      },
      pdfByteLength: 2_097_152,
      nowIso: '2026-12-04T09:00:00.000Z',
    });
    assert.ok(p1.ok && p2.ok);
    if (p1.ok && p2.ok) {
      const summary = computeOfflineStorageSummary([p1.pack, p2.pack]);
      assert.equal(summary.lessonCount, 2);
      assert.equal(summary.pdfCount, 1);
      assert.equal(summary.lastUpdatedAt, '2026-12-04T09:00:00.000Z');
      assert.ok(formatOfflineStorageArabic(summary.totalBytes).includes('ميجابايت'));
    }
  });
});
