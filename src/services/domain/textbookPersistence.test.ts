import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPdfPageFragmentUrl,
  evaluateUploadPersistenceIntegrity,
  extractLessonReviewMetadata,
  isVerifiedBookUploadWorkspace,
  resolveEffectiveBookAndAssetStatus,
  unwrapTextbookWorkspaceResponse,
  validatePdfUploadBuffer,
} from './textbookPersistence.ts';

function makeMinimalValidPdfBytes(): Buffer {
  const content =
    '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
    '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n%%EOF\n';
  return Buffer.from(content, 'utf8');
}

test('validatePdfUploadBuffer accepts genuine PDF buffer and rejects fake/empty/oversized files', () => {
  const validPdf = makeMinimalValidPdfBytes();
  assert.equal(
    validatePdfUploadBuffer({
      filename: 'math_grade1.pdf',
      mimeType: 'application/pdf',
      buffer: validPdf,
    }).valid,
    true
  );

  // Empty buffer rejected
  const emptyRes = validatePdfUploadBuffer({
    filename: 'empty.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(0),
  });
  assert.equal(emptyRes.valid, false);
  assert.equal(emptyRes.stage, 'validation');

  // Fake PDF (plain text renamed to .pdf) rejected
  const fakeRes = validatePdfUploadBuffer({
    filename: 'fake.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('This is not a real PDF document at all, just text padded to exceed 64 bytes.', 'utf8'),
  });
  assert.equal(fakeRes.valid, false);
  assert.equal(fakeRes.stage, 'validation');

  // Non-PDF extension & mime rejected
  const nonPdfRes = validatePdfUploadBuffer({
    filename: 'notes.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: validPdf,
  });
  assert.equal(nonPdfRes.valid, false);

  // Oversized PDF rejected
  const hugeRes = validatePdfUploadBuffer({
    filename: 'huge.pdf',
    mimeType: 'application/pdf',
    buffer: validPdf,
    maxBytes: 20,
  });
  assert.equal(hugeRes.valid, false);
});

test('evaluateUploadPersistenceIntegrity blocks false success on storage or DB mismatch', () => {
  assert.equal(
    evaluateUploadPersistenceIntegrity({
      expectedBytes: 1024,
      expectedSha256: 'abc123',
      actualBytes: 1024,
      actualSha256: 'abc123',
      hasValidPdfHeader: true,
      hasBookRecord: true,
      hasAssetRecord: true,
      assetLinkedToBook: true,
    }).verified,
    true
  );

  const missingBlob = evaluateUploadPersistenceIntegrity({
    expectedBytes: 1024,
    expectedSha256: 'abc123',
    actualBytes: null,
    actualSha256: null,
    hasValidPdfHeader: false,
    hasBookRecord: true,
    hasAssetRecord: true,
    assetLinkedToBook: true,
  });
  assert.equal(missingBlob.verified, false);
  assert.equal(missingBlob.failedStage, 'storage_verify');

  const shaMismatch = evaluateUploadPersistenceIntegrity({
    expectedBytes: 1024,
    expectedSha256: 'abc123',
    actualBytes: 1024,
    actualSha256: 'deadbeef',
    hasValidPdfHeader: true,
    hasBookRecord: true,
    hasAssetRecord: true,
    assetLinkedToBook: true,
  });
  assert.equal(shaMismatch.verified, false);
  assert.equal(shaMismatch.failedStage, 'storage_verify');

  const unlinkedAsset = evaluateUploadPersistenceIntegrity({
    expectedBytes: 1024,
    expectedSha256: 'abc123',
    actualBytes: 1024,
    actualSha256: 'abc123',
    hasValidPdfHeader: true,
    hasBookRecord: true,
    hasAssetRecord: true,
    assetLinkedToBook: false,
  });
  assert.equal(unlinkedAsset.verified, false);
  assert.equal(unlinkedAsset.failedStage, 'post_commit_verify');
});

test('unwrapTextbookWorkspaceResponse unwraps API envelope and verifies book presence', () => {
  const apiResponse = {
    workspace: {
      subject: { id: 34, title: 'تربية اسلامية', status: 'published' },
      book: { id: 4, title: 'كتاب تربية اسلامية', totalPages: 92 },
      fullBookAsset: {
        id: 7,
        originalFilename: 'islamic.pdf',
        sizeBytes: 7414706,
        downloadUrl: '/api/library/assets/7/download',
      },
      units: [],
      lessons: [],
    },
  };

  const unwrapped = unwrapTextbookWorkspaceResponse(apiResponse);
  assert.ok(unwrapped);
  assert.equal(unwrapped?.book?.id, 4);
  assert.equal(unwrapped?.fullBookAsset?.id, 7);
  assert.equal(isVerifiedBookUploadWorkspace(unwrapped), true);

  // Missing fullBookAsset must NOT verify as uploaded
  const emptyWorkspace = unwrapTextbookWorkspaceResponse({
    workspace: {
      subject: { id: 33, title: 'قران كريم' },
      book: { id: 5, title: 'كتاب قران كريم' },
      fullBookAsset: null,
    },
  });
  assert.equal(isVerifiedBookUploadWorkspace(emptyWorkspace), false);
});

test('resolveEffectiveBookAndAssetStatus aligns book status with published subject', () => {
  assert.equal(
    resolveEffectiveBookAndAssetStatus({ subjectStatus: 'published', existingBookStatus: 'draft' }),
    'published'
  );
  assert.equal(
    resolveEffectiveBookAndAssetStatus({ subjectStatus: 'draft', existingBookStatus: 'draft' }),
    'draft'
  );
  assert.equal(
    resolveEffectiveBookAndAssetStatus({
      subjectStatus: 'published',
      requestedStatus: 'draft',
    }),
    'draft'
  );
});

test('extractLessonReviewMetadata and buildPdfPageFragmentUrl work reliably', () => {
  const flagged = extractLessonReviewMetadata(
    JSON.stringify({ needsReview: true, reviewNote: 'عنوان الدرس غير واضح في الفهرس' })
  );
  assert.equal(flagged.needsReview, true);
  assert.equal(flagged.reviewNote, 'عنوان الدرس غير واضح في الفهرس');

  const clean = extractLessonReviewMetadata(JSON.stringify({ filename: 'book.pdf' }));
  assert.equal(clean.needsReview, false);
  assert.equal(clean.reviewNote, null);

  assert.equal(
    buildPdfPageFragmentUrl('/api/library/assets/8/download', 14),
    '/api/library/assets/8/download?inline=1#page=14'
  );
  assert.equal(
    buildPdfPageFragmentUrl('/api/library/assets/8/download?inline=1', 5),
    '/api/library/assets/8/download?inline=1#page=5'
  );
});
