import { Router } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicCertificates,
  auditLogs,
  certificatePolicies,
  certificates as legacyCertificates,
  gradeLevels,
  notifications,
  studentCertificateNameConfirmations,
  studentProfiles,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  verifyActiveGuardianChildLinkInDb,
  writeAuditLog,
} from '../services/server/auth.ts';
import {
  ACADEMIC_CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_META,
  GOVERNMENT_ACCREDITATION_NOTICE_AR,
  GOVERNMENT_ACCREDITATION_NOTICE_EN,
  OFFICIAL_PLATFORM_VERIFICATION_AR,
  OFFICIAL_PLATFORM_VERIFICATION_EN,
  buildPublicVerificationPath,
  formatStudentCode,
  validateBilingualStudentNames,
  validateNameConfirmationAction,
  validatePolicyConfigInput,
  type AcademicCertificateType,
} from '../services/domain/certificates.ts';
import {
  approveAndIssueCertificate,
  ensureActiveCertificatePolicy,
  evaluateStudentYearCertificates,
} from '../services/server/certificateService.ts';
import { readPersistentFile } from '../services/server/fileStorage.ts';

const router = Router();

function resolvePublicBaseOrigin(req: AuthRequest): string {
  const envUrl = (process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = req.protocol === 'https' ? 'https' : 'http';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function serializeNameConfirmation(
  row: typeof studentCertificateNameConfirmations.$inferSelect | null | undefined,
  fallbackDisplayName: string
) {
  if (!row) {
    return {
      exists: false,
      arabicFullName: fallbackDisplayName || '',
      englishFullName: '',
      correctionCount: 0,
      remainingPreConfirmCorrections: 1,
      isConfirmed: false,
      confirmedAt: null as string | null,
      correctionRequestStatus: 'none' as const,
      pendingArabicFullName: null as string | null,
      pendingEnglishFullName: null as string | null,
      correctionRequestReason: null as string | null,
      correctionRequestedAt: null as string | null,
      correctionReviewNote: null as string | null,
    };
  }
  return {
    exists: true,
    arabicFullName: row.arabicFullName,
    englishFullName: row.englishFullName,
    correctionCount: row.correctionCount,
    remainingPreConfirmCorrections: row.isConfirmed ? 0 : Math.max(0, 1 - row.correctionCount),
    isConfirmed: row.isConfirmed,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    correctionRequestStatus: row.pendingCorrectionStatus as
      | 'none'
      | 'pending'
      | 'approved'
      | 'rejected',
    pendingArabicFullName: row.pendingCorrectionArabic ?? null,
    pendingEnglishFullName: row.pendingCorrectionEnglish ?? null,
    correctionRequestReason: row.pendingCorrectionReason ?? null,
    correctionRequestedAt: row.pendingCorrectionRequestedAt
      ? row.pendingCorrectionRequestedAt.toISOString()
      : null,
    correctionReviewNote: row.reviewNote ?? null,
  };
}

// ---------------------------------------------------------------------------
// 1. PUBLIC VERIFICATION (No Authentication — Strictly Minimal Public Metadata)
// ---------------------------------------------------------------------------
router.get('/public/verify/:code', async (req, res) => {
  try {
    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!rawCode || rawCode.length > 80 || !/^[A-Za-z0-9._-]+$/.test(rawCode)) {
      return res.json({
        status: 'not_found',
        certificate: null,
        platformVerification: {
          verifiedByFaheem: false,
          labelAr: OFFICIAL_PLATFORM_VERIFICATION_AR,
          labelEn: OFFICIAL_PLATFORM_VERIFICATION_EN,
        },
        governmentAccreditation: {
          available: false,
          labelAr: GOVERNMENT_ACCREDITATION_NOTICE_AR,
          labelEn: GOVERNMENT_ACCREDITATION_NOTICE_EN,
        },
      });
    }

    const upperCode = rawCode.toUpperCase();
    const rows = await db
      .select()
      .from(academicCertificates)
      .where(
        or(
          sql`upper(${academicCertificates.certificateNumber}) = ${upperCode}`,
          eq(academicCertificates.verificationToken, rawCode)
        )
      )
      .limit(1);

    const cert = rows[0];
    if (cert) {
      const typeKey = (
        ACADEMIC_CERTIFICATE_TYPES.includes(cert.certificateType as AcademicCertificateType)
          ? cert.certificateType
          : 'semester_1'
      ) as AcademicCertificateType;
      const meta = CERTIFICATE_TYPE_META[typeKey];
      const isRevoked = cert.status === 'revoked';

      return res.json({
        status: isRevoked ? 'revoked' : 'valid',
        isLegacy: false,
        certificate: {
          certificateNumber: cert.certificateNumber,
          certificateType: typeKey,
          titleAr: meta.titleAr,
          titleEn: meta.titleEn,
          printedArabicName: cert.printedArabicName,
          printedEnglishName: cert.printedEnglishName,
          studentCode: cert.studentCodeSnapshot,
          gradeName: cert.gradeName,
          academicYear: cert.academicYear,
          overallAveragePct: cert.overallAveragePct,
          issuedAt: cert.issuedAt.toISOString(),
          revokedAt: cert.revokedAt ? cert.revokedAt.toISOString() : null,
          revocationReason: isRevoked ? cert.revocationReason || 'تم إلغاء الشهادة من قبل إدارة المنصة.' : null,
          templateVersion: cert.templateVersion,
          policyVersion: cert.policyVersion,
        },
        platformVerification: {
          verifiedByFaheem: !isRevoked,
          labelAr: OFFICIAL_PLATFORM_VERIFICATION_AR,
          labelEn: OFFICIAL_PLATFORM_VERIFICATION_EN,
        },
        governmentAccreditation: {
          available: false,
          labelAr: GOVERNMENT_ACCREDITATION_NOTICE_AR,
          labelEn: GOVERNMENT_ACCREDITATION_NOTICE_EN,
        },
      });
    }

    // Backwards-compatible fallback for legacy per-subject certificates
    const legacyRows = await db
      .select()
      .from(legacyCertificates)
      .where(sql`upper(${legacyCertificates.verificationCode}) = ${upperCode}`)
      .limit(1);
    const legacy = legacyRows[0];
    if (legacy) {
      const sp = (
        await db
          .select({ id: studentProfiles.id, displayName: studentProfiles.displayName, gradeLevel: studentProfiles.gradeLevel })
          .from(studentProfiles)
          .where(eq(studentProfiles.id, legacy.studentId))
          .limit(1)
      )[0];

      return res.json({
        status: 'valid',
        isLegacy: true,
        certificate: {
          certificateNumber: legacy.verificationCode,
          certificateType: 'semester_1',
          titleAr: `شهادة إنجاز مادة ${legacy.subjectTitle}`,
          titleEn: `Subject Completion Certificate — ${legacy.subjectTitle}`,
          printedArabicName: sp?.displayName || 'طالب منصة فَهيم',
          printedEnglishName: '',
          studentCode: formatStudentCode(legacy.studentId),
          gradeName: sp?.gradeLevel || 'غير محدد',
          academicYear: String(legacy.issuedAt.getFullYear()),
          overallAveragePct: legacy.scorePct,
          issuedAt: legacy.issuedAt.toISOString(),
          revokedAt: null,
          revocationReason: null,
          templateVersion: 'LEGACY-V0',
          policyVersion: 0,
        },
        platformVerification: {
          verifiedByFaheem: true,
          labelAr: OFFICIAL_PLATFORM_VERIFICATION_AR,
          labelEn: OFFICIAL_PLATFORM_VERIFICATION_EN,
        },
        governmentAccreditation: {
          available: false,
          labelAr: GOVERNMENT_ACCREDITATION_NOTICE_AR,
          labelEn: GOVERNMENT_ACCREDITATION_NOTICE_EN,
        },
      });
    }

    return res.json({
      status: 'not_found',
      certificate: null,
      platformVerification: {
        verifiedByFaheem: false,
        labelAr: OFFICIAL_PLATFORM_VERIFICATION_AR,
        labelEn: OFFICIAL_PLATFORM_VERIFICATION_EN,
      },
      governmentAccreditation: {
        available: false,
        labelAr: GOVERNMENT_ACCREDITATION_NOTICE_AR,
        labelEn: GOVERNMENT_ACCREDITATION_NOTICE_EN,
      },
    });
  } catch (err) {
    console.error('Public certificate verify error:', err);
    return res.status(500).json({ error: 'تعذر التحقق من الشهادة حالياً. يرجى المحاولة لاحقاً.' });
  }
});

// ---------------------------------------------------------------------------
// 2. STUDENT SELF-SERVICE: "شهاداتي"
// ---------------------------------------------------------------------------
router.get('/my', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    if (!ctx.activeStudentId) {
      return res
        .status(403)
        .json({ error: 'صفحة «شهاداتي» مخصصة لحسابات الطلاب فقط.' });
    }

    const activePolicy = await ensureActiveCertificatePolicy();
    const [studentRows, nameRows, allCerts] = await Promise.all([
      db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, ctx.activeStudentId))
        .limit(1),
      db
        .select()
        .from(studentCertificateNameConfirmations)
        .where(eq(studentCertificateNameConfirmations.studentId, ctx.activeStudentId))
        .limit(1),
      db
        .select()
        .from(academicCertificates)
        .where(eq(academicCertificates.studentId, ctx.activeStudentId))
        .orderBy(desc(academicCertificates.academicYear), desc(academicCertificates.issuedAt)),
    ]);

    const student = studentRows[0];
    if (!student) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }

    const yearsSet = new Set<string>([activePolicy.currentAcademicYear]);
    for (const c of allCerts) {
      if (c.academicYear) yearsSet.add(c.academicYear);
    }
    const sortedYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));

    const academicYears = [];
    let resolvedGradeName = student.gradeLevel || 'غير محدد';

    for (const year of sortedYears) {
      const evalResult = await evaluateStudentYearCertificates({
        studentId: ctx.activeStudentId,
        academicYear: year,
        policy: activePolicy,
      });
      if (!evalResult) continue;
      if (year === activePolicy.currentAcademicYear) {
        resolvedGradeName = evalResult.gradeName;
      }
      // For historical academic years (not the current one), show gradeName from issued certificates if present
      const yearGradeName =
        evalResult.entries.find((e) => e.certificate)?.certificate?.gradeName || evalResult.gradeName;
      academicYears.push({
        academicYear: year,
        isCurrentYear: year === activePolicy.currentAcademicYear,
        gradeName: yearGradeName,
        entries: evalResult.entries,
      });
    }

    return res.json({
      studentId: student.id,
      studentCode: formatStudentCode(student.id),
      displayName: student.displayName,
      gradeName: resolvedGradeName,
      nameConfirmation: serializeNameConfirmation(nameRows[0], student.displayName),
      activePolicy: {
        version: activePolicy.version,
        minLessonCompletionPct: activePolicy.minLessonCompletionPct,
        minOverallAveragePct: activePolicy.minOverallAveragePct,
        minCoreSubjectPct: activePolicy.minCoreSubjectPct,
        requireMandatoryAssessments: activePolicy.requireMandatoryAssessments,
        activeTemplateVersion: activePolicy.activeTemplateVersion,
        currentAcademicYear: activePolicy.currentAcademicYear,
      },
      academicYears,
      notices: {
        platformVerificationAr: OFFICIAL_PLATFORM_VERIFICATION_AR,
        governmentAccreditationAr: GOVERNMENT_ACCREDITATION_NOTICE_AR,
      },
    });
  } catch (err) {
    console.error('GET /api/certificates/my error:', err);
    return res.status(500).json({ error: 'تعذر تحميل بيانات الشهادات الأكاديمية.' });
  }
});

router.post('/my/name-confirmation', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    if (!ctx.activeStudentId) {
      return res
        .status(403)
        .json({ error: 'تأكيد اسم الشهادة متاح لحساب الطالب فقط.' });
    }

    const action = req.body?.action as 'save' | 'confirm' | 'request_correction';
    if (action !== 'save' && action !== 'confirm' && action !== 'request_correction') {
      return res.status(400).json({ error: 'الإجراء المطلوب غير صالح.' });
    }

    const [studentRow] = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.id, ctx.activeStudentId))
      .limit(1);
    if (!studentRow) {
      return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
    }

    const existingRows = await db
      .select()
      .from(studentCertificateNameConfirmations)
      .where(eq(studentCertificateNameConfirmations.studentId, ctx.activeStudentId))
      .limit(1);
    const existing = existingRows[0] ?? null;

    const validation = validateNameConfirmationAction(
      existing
        ? {
            arabicFullName: existing.arabicFullName,
            englishFullName: existing.englishFullName,
            correctionCount: existing.correctionCount,
            isConfirmed: existing.isConfirmed,
          }
        : null,
      {
        action,
        arabicFullName: String(req.body?.arabicFullName ?? ''),
        englishFullName: String(req.body?.englishFullName ?? ''),
        correctionReason:
          typeof req.body?.correctionReason === 'string' ? req.body.correctionReason : undefined,
      }
    );

    if (!validation.ok) {
      return res.status(400).json({ error: validation.error, errorCode: validation.errorCode });
    }

    const now = new Date();
    let updatedRow: typeof studentCertificateNameConfirmations.$inferSelect;

    if (action === 'request_correction' && existing) {
      const reason = String(req.body?.correctionReason || '').trim();
      const [updated] = await db
        .update(studentCertificateNameConfirmations)
        .set({
          pendingCorrectionArabic: validation.normalizedArabic!,
          pendingCorrectionEnglish: validation.normalizedEnglish!,
          pendingCorrectionReason: reason,
          pendingCorrectionStatus: 'pending',
          pendingCorrectionRequestedAt: now,
          reviewNote: null,
          updatedAt: now,
        })
        .where(eq(studentCertificateNameConfirmations.id, existing.id))
        .returning();
      updatedRow = updated;

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: 'certificate_name_correction_requested',
        entityType: 'student_certificate_name',
        entityId: String(ctx.activeStudentId),
        details: {
          currentArabic: existing.arabicFullName,
          currentEnglish: existing.englishFullName,
          requestedArabic: validation.normalizedArabic,
          requestedEnglish: validation.normalizedEnglish,
          reason,
        },
      });
    } else if (!existing) {
      const [inserted] = await db
        .insert(studentCertificateNameConfirmations)
        .values({
          studentId: ctx.activeStudentId,
          arabicFullName: validation.normalizedArabic!,
          englishFullName: validation.normalizedEnglish!,
          correctionCount: validation.nextCorrectionCount ?? 0,
          isConfirmed: Boolean(validation.willBeConfirmed),
          confirmedAt: validation.willBeConfirmed ? now : null,
          confirmedByUserId: validation.willBeConfirmed ? ctx.userId : null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      updatedRow = inserted;

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: validation.willBeConfirmed
          ? 'certificate_name_confirmed'
          : 'certificate_name_saved',
        entityType: 'student_certificate_name',
        entityId: String(ctx.activeStudentId),
        details: {
          arabicFullName: inserted.arabicFullName,
          englishFullName: inserted.englishFullName,
          correctionCount: inserted.correctionCount,
        },
      });
    } else {
      const [updated] = await db
        .update(studentCertificateNameConfirmations)
        .set({
          arabicFullName: validation.normalizedArabic!,
          englishFullName: validation.normalizedEnglish!,
          correctionCount: validation.nextCorrectionCount ?? existing.correctionCount,
          isConfirmed: Boolean(validation.willBeConfirmed),
          confirmedAt: validation.willBeConfirmed ? now : existing.confirmedAt,
          confirmedByUserId: validation.willBeConfirmed ? ctx.userId : existing.confirmedByUserId,
          updatedAt: now,
        })
        .where(eq(studentCertificateNameConfirmations.id, existing.id))
        .returning();
      updatedRow = updated;

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: ctx.primaryRole,
        action: validation.willBeConfirmed
          ? 'certificate_name_confirmed'
          : 'certificate_name_saved',
        entityType: 'student_certificate_name',
        entityId: String(ctx.activeStudentId),
        details: {
          arabicFullName: updated.arabicFullName,
          englishFullName: updated.englishFullName,
          correctionCount: updated.correctionCount,
        },
      });
    }

    return res.json({
      nameConfirmation: serializeNameConfirmation(updatedRow, studentRow.displayName),
      message:
        action === 'confirm'
          ? 'تم اعتماد اسمك الرسمي للشهادات الأكاديمية بنجاح.'
          : action === 'request_correction'
            ? 'تم إرسال طلب تصحيح الاسم إلى مسؤول المنصة لمراجعته.'
            : 'تم حفظ بيانات الاسم بنجاح.',
    });
  } catch (err) {
    console.error('POST /api/certificates/my/name-confirmation error:', err);
    return res.status(500).json({ error: 'تعذر حفظ بيانات تأكيد الاسم حالياً.' });
  }
});

// ---------------------------------------------------------------------------
// 3. GUARDIAN READ-ONLY ACCESS TO LINKED CHILD'S ISSUED CERTIFICATES
// ---------------------------------------------------------------------------
router.get(
  '/guardian/children/:studentId',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0 || !ctx.guardianProfileId) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }

      const linked = await verifyActiveGuardianChildLinkInDb(ctx.guardianProfileId, studentId);
      if (!linked) {
        return res
          .status(403)
          .json({ error: 'غير مصرح بالوصول إلى شهادات هذا الطالب.' });
      }

      const rows = await db
        .select()
        .from(academicCertificates)
        .where(
          and(
            eq(academicCertificates.studentId, studentId),
            eq(academicCertificates.status, 'issued')
          )
        )
        .orderBy(desc(academicCertificates.academicYear), desc(academicCertificates.issuedAt));

      return res.json({
        studentId,
        certificates: rows.map((c) => {
          const typeKey = (
            ACADEMIC_CERTIFICATE_TYPES.includes(c.certificateType as AcademicCertificateType)
              ? c.certificateType
              : 'semester_1'
          ) as AcademicCertificateType;
          return {
            id: c.id,
            certificateNumber: c.certificateNumber,
            certificateType: typeKey,
            titleAr: CERTIFICATE_TYPE_META[typeKey].titleAr,
            titleEn: CERTIFICATE_TYPE_META[typeKey].titleEn,
            academicYear: c.academicYear,
            gradeName: c.gradeName,
            printedArabicName: c.printedArabicName,
            printedEnglishName: c.printedEnglishName,
            overallAveragePct: c.overallAveragePct,
            issuedAt: c.issuedAt.toISOString(),
            verificationPath: buildPublicVerificationPath(c.certificateNumber),
          };
        }),
      });
    } catch (err) {
      console.error('GET /api/certificates/guardian/children/:studentId error:', err);
      return res.status(500).json({ error: 'تعذر تحميل شهادات الطالب.' });
    }
  }
);

// ---------------------------------------------------------------------------
// 4. PROTECTED IMMUTABLE PDF STREAMING (Admin / Owner Student / Linked Guardian)
// ---------------------------------------------------------------------------
router.get('/:id/pdf', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const certId = Number(req.params.id);
    if (!Number.isInteger(certId) || certId <= 0) {
      return res.status(400).json({ error: 'معرّف الشهادة غير صالح.' });
    }

    const rows = await db
      .select()
      .from(academicCertificates)
      .where(eq(academicCertificates.id, certId))
      .limit(1);
    const cert = rows[0];
    if (!cert) {
      return res.status(404).json({ error: 'الشهادة غير موجودة.' });
    }

    const isAdmin = ctx.roles.includes('admin');
    const isOwnerStudent = ctx.activeStudentId !== null && ctx.activeStudentId === cert.studentId;
    let isLinkedGuardian = false;
    if (!isAdmin && !isOwnerStudent && ctx.roles.includes('guardian') && ctx.guardianProfileId) {
      isLinkedGuardian = Boolean(
        await verifyActiveGuardianChildLinkInDb(ctx.guardianProfileId, cert.studentId)
      );
    }

    if (!isAdmin && !isOwnerStudent && !isLinkedGuardian) {
      return res
        .status(403)
        .json({ error: 'غير مصرح لك بعرض أو تحميل ملف هذه الشهادة.' });
    }

    if (!isAdmin && cert.status !== 'issued') {
      return res
        .status(403)
        .json({ error: 'تم إلغاء هذه الشهادة ولا يمكن تحميل نسختها الفعّالة.' });
    }

    const fileData = await readPersistentFile({
      storageKey: cert.pdfStorageKey,
      storageProvider: cert.pdfStorageProvider,
    });
    if (!fileData) {
      return res
        .status(404)
        .json({ error: 'ملف PDF الخاص بالشهادة غير متوفر في التخزين الدائم.' });
    }

    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    const safeFilename = `${cert.certificateNumber.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${safeFilename}"`
    );
    res.setHeader('Content-Length', String(fileData.buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(fileData.buffer);
  } catch (err) {
    console.error('GET /api/certificates/:id/pdf error:', err);
    return res.status(500).json({ error: 'تعذر تحميل ملف الشهادة حالياً.' });
  }
});

// ---------------------------------------------------------------------------
// 5. PLATFORM ADMINISTRATOR MANAGEMENT (Strictly `admin` Role ONLY — 403 for content_manager)
// ---------------------------------------------------------------------------
router.get(
  '/admin/overview',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const activePolicy = await ensureActiveCertificatePolicy();
      const requestedYear =
        typeof req.query.academicYear === 'string' && /^\d{4}-\d{4}$/.test(req.query.academicYear.trim())
          ? req.query.academicYear.trim()
          : activePolicy.currentAcademicYear;

      const [
        policyHistory,
        allStudents,
        allGrades,
        allNameConfirmations,
        allCertificates,
        recentAuditLogs,
      ] = await Promise.all([
        db
          .select()
          .from(certificatePolicies)
          .orderBy(desc(certificatePolicies.version)),
        db
          .select({
            id: studentProfiles.id,
            userId: studentProfiles.userId,
            displayName: studentProfiles.displayName,
            gradeLevel: studentProfiles.gradeLevel,
            gradeLevelId: studentProfiles.gradeLevelId,
            status: studentProfiles.status,
            username: users.username,
            email: users.email,
          })
          .from(studentProfiles)
          .innerJoin(users, eq(studentProfiles.userId, users.id))
          .orderBy(asc(studentProfiles.id)),
        db.select().from(gradeLevels),
        db.select().from(studentCertificateNameConfirmations),
        db
          .select()
          .from(academicCertificates)
          .orderBy(desc(academicCertificates.issuedAt)),
        db
          .select({
            id: auditLogs.id,
            actorUserId: auditLogs.actorUserId,
            actorRole: auditLogs.actorRole,
            action: auditLogs.action,
            entityType: auditLogs.entityType,
            entityId: auditLogs.entityId,
            details: auditLogs.details,
            createdAt: auditLogs.createdAt,
            actorName: users.displayName,
          })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.actorUserId, users.id))
          .where(
            inArray(auditLogs.action, [
              'certificate_issued',
              'certificate_revoked',
              'certificate_policy_updated',
              'certificate_name_saved',
              'certificate_name_confirmed',
              'certificate_name_correction_requested',
              'certificate_name_correction_approved',
              'certificate_name_correction_rejected',
            ])
          )
          .orderBy(desc(auditLogs.createdAt))
          .limit(50),
      ]);

      const gradeById = new Map(allGrades.map((g) => [g.id, g.name]));
      const nameByStudentId = new Map(allNameConfirmations.map((n) => [n.studentId, n]));

      const studentSummaries = await Promise.all(
        allStudents.map(async (st) => {
          const evalYear = await evaluateStudentYearCertificates({
            studentId: st.id,
            academicYear: requestedYear,
            policy: activePolicy,
          });
          const nameRow = nameByStudentId.get(st.id) ?? null;
          return {
            studentId: st.id,
            studentCode: formatStudentCode(st.id),
            displayName: st.displayName,
            username: st.username ?? null,
            email: st.email,
            gradeName: (st.gradeLevelId ? gradeById.get(st.gradeLevelId) : null) || st.gradeLevel,
            nameConfirmation: serializeNameConfirmation(nameRow, st.displayName),
            entries: evalYear?.entries ?? [],
          };
        })
      );

      const pendingNameCorrections = allNameConfirmations
        .filter((n) => n.pendingCorrectionStatus === 'pending')
        .map((n) => {
          const st = allStudents.find((s) => s.id === n.studentId);
          return {
            studentId: n.studentId,
            studentCode: formatStudentCode(n.studentId),
            displayName: st?.displayName || 'طالب',
            gradeName:
              (st?.gradeLevelId ? gradeById.get(st.gradeLevelId) : null) ||
              st?.gradeLevel ||
              'غير محدد',
            currentArabicFullName: n.arabicFullName,
            currentEnglishFullName: n.englishFullName,
            pendingArabicFullName: n.pendingCorrectionArabic,
            pendingEnglishFullName: n.pendingCorrectionEnglish,
            reason: n.pendingCorrectionReason || '',
            requestedAt: n.pendingCorrectionRequestedAt
              ? n.pendingCorrectionRequestedAt.toISOString()
              : null,
          };
        });

      const availableAcademicYears = Array.from(
        new Set([
          activePolicy.currentAcademicYear,
          requestedYear,
          ...allCertificates.map((c) => c.academicYear),
        ])
      ).sort((a, b) => b.localeCompare(a));

      return res.json({
        selectedAcademicYear: requestedYear,
        availableAcademicYears,
        activePolicy,
        policyHistory: policyHistory.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
        })),
        students: studentSummaries,
        certificates: allCertificates.map((c) => {
          const typeKey = (
            ACADEMIC_CERTIFICATE_TYPES.includes(c.certificateType as AcademicCertificateType)
              ? c.certificateType
              : 'semester_1'
          ) as AcademicCertificateType;
          return {
            id: c.id,
            studentId: c.studentId,
            certificateNumber: c.certificateNumber,
            certificateType: typeKey,
            titleAr: CERTIFICATE_TYPE_META[typeKey].titleAr,
            titleEn: CERTIFICATE_TYPE_META[typeKey].titleEn,
            status: c.status as 'issued' | 'revoked',
            printedArabicName: c.printedArabicName,
            printedEnglishName: c.printedEnglishName,
            studentCodeSnapshot: c.studentCodeSnapshot,
            gradeName: c.gradeName,
            academicYear: c.academicYear,
            overallAveragePct: c.overallAveragePct,
            lessonCompletionPct: c.lessonCompletionPct,
            policyVersion: c.policyVersion,
            templateVersion: c.templateVersion,
            pdfSizeBytes: c.pdfSizeBytes,
            pdfSha256: c.pdfSha256,
            issuedAt: c.issuedAt.toISOString(),
            revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
            revocationReason: c.revocationReason || null,
            approvedNote: c.approvedNote || '',
            verificationPath: buildPublicVerificationPath(c.certificateNumber),
          };
        }),
        pendingNameCorrections,
        auditLogs: recentAuditLogs.map((a) => ({
          id: a.id,
          actorName: a.actorName || 'النظام',
          actorRole: a.actorRole,
          action: a.action,
          entityType: a.entityType,
          entityId: a.entityId,
          details: a.details || {},
          createdAt: a.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      console.error('GET /api/certificates/admin/overview error:', err);
      return res.status(500).json({ error: 'تعذر تحميل لوحة إدارة الشهادات الأكاديمية.' });
    }
  }
);

router.get(
  '/admin/students/:studentId/eligibility',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }
      const activePolicy = await ensureActiveCertificatePolicy();
      const academicYear =
        typeof req.query.academicYear === 'string' && /^\d{4}-\d{4}$/.test(req.query.academicYear.trim())
          ? req.query.academicYear.trim()
          : activePolicy.currentAcademicYear;

      const [evalYear, nameRows] = await Promise.all([
        evaluateStudentYearCertificates({ studentId, academicYear, policy: activePolicy }),
        db
          .select()
          .from(studentCertificateNameConfirmations)
          .where(eq(studentCertificateNameConfirmations.studentId, studentId))
          .limit(1),
      ]);

      if (!evalYear) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      return res.json({
        studentId: evalYear.student.id,
        studentCode: formatStudentCode(evalYear.student.id),
        displayName: evalYear.student.displayName,
        gradeName: evalYear.gradeName,
        academicYear,
        policyVersion: activePolicy.version,
        nameConfirmation: serializeNameConfirmation(nameRows[0], evalYear.student.displayName),
        entries: evalYear.entries,
      });
    } catch (err) {
      console.error('GET /api/certificates/admin/students/:studentId/eligibility error:', err);
      return res.status(500).json({ error: 'تعذر فحص أهلية الطالب.' });
    }
  }
);

router.post(
  '/admin/issue',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = Number(req.body?.studentId);
      const certificateType = req.body?.certificateType as AcademicCertificateType;
      const activePolicy = await ensureActiveCertificatePolicy();
      const academicYear =
        typeof req.body?.academicYear === 'string' && /^\d{4}-\d{4}$/.test(req.body.academicYear.trim())
          ? req.body.academicYear.trim()
          : activePolicy.currentAcademicYear;

      if (!Number.isInteger(studentId) || studentId <= 0) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }
      if (!ACADEMIC_CERTIFICATE_TYPES.includes(certificateType)) {
        return res.status(400).json({ error: 'نوع الشهادة غير صالح.' });
      }

      const result = await approveAndIssueCertificate({
        studentId,
        academicYear,
        certificateType,
        adminUserId: ctx.userId,
        approvedNote: typeof req.body?.approvedNote === 'string' ? req.body.approvedNote : '',
        baseOrigin: resolvePublicBaseOrigin(req),
      });

      if (!result.ok) {
        return res.status(result.status).json({
          error: result.error,
          evaluation: 'evaluation' in result ? result.evaluation : undefined,
        });
      }

      return res.status(201).json({
        certificate: result.certificate,
        message: `تم اعتماد وإصدار ${CERTIFICATE_TYPE_META[certificateType].titleAr} بنجاح.`,
      });
    } catch (err) {
      console.error('POST /api/certificates/admin/issue error:', err);
      return res.status(500).json({ error: 'حدث خطأ أثناء إصدار الشهادة وتوليد ملف PDF.' });
    }
  }
);

router.post(
  '/admin/:id/revoke',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const certId = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();

      if (!Number.isInteger(certId) || certId <= 0) {
        return res.status(400).json({ error: 'معرّف الشهادة غير صالح.' });
      }
      if (reason.length < 5) {
        return res
          .status(400)
          .json({ error: 'يرجى إدخال سبب واضح لإلغاء الشهادة (5 أحرف على الأقل).' });
      }

      const rows = await db
        .select()
        .from(academicCertificates)
        .where(eq(academicCertificates.id, certId))
        .limit(1);
      const cert = rows[0];
      if (!cert) {
        return res.status(404).json({ error: 'الشهادة غير موجودة.' });
      }
      if (cert.status === 'revoked') {
        return res.status(400).json({ error: 'هذه الشهادة ملغاة بالفعل.' });
      }

      const now = new Date();
      const [updated] = await db
        .update(academicCertificates)
        .set({
          status: 'revoked',
          revokedAt: now,
          revokedByAdminId: ctx.userId,
          revocationReason: reason,
        })
        .where(eq(academicCertificates.id, certId))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'admin',
        action: 'certificate_revoked',
        entityType: 'academic_certificate',
        entityId: String(certId),
        details: {
          certificateNumber: cert.certificateNumber,
          studentId: cert.studentId,
          academicYear: cert.academicYear,
          certificateType: cert.certificateType,
          reason,
        },
      });

      return res.json({
        certificate: {
          id: updated.id,
          certificateNumber: updated.certificateNumber,
          status: updated.status,
          revokedAt: updated.revokedAt?.toISOString() ?? null,
          revocationReason: updated.revocationReason,
        },
        message: 'تم إلغاء الشهادة وتسجيل سبب الإلغاء في السجل العام وسجل التدقيق.',
      });
    } catch (err) {
      console.error('POST /api/certificates/admin/:id/revoke error:', err);
      return res.status(500).json({ error: 'تعذر إلغاء الشهادة حالياً.' });
    }
  }
);

router.post(
  '/admin/name-corrections/:studentId/review',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const studentId = Number(req.params.studentId);
      const decision = req.body?.decision as 'approve' | 'reject';
      const reviewNote = String(req.body?.reviewNote || '').trim();

      if (!Number.isInteger(studentId) || studentId <= 0) {
        return res.status(400).json({ error: 'معرّف الطالب غير صالح.' });
      }
      if (decision !== 'approve' && decision !== 'reject') {
        return res.status(400).json({ error: 'قرار المراجعة يجب أن يكون approve أو reject.' });
      }

      const [existing] = await db
        .select()
        .from(studentCertificateNameConfirmations)
        .where(eq(studentCertificateNameConfirmations.studentId, studentId))
        .limit(1);

      const [studentRow] = await db
        .select()
        .from(studentProfiles)
        .where(eq(studentProfiles.id, studentId))
        .limit(1);
      if (!studentRow) {
        return res.status(404).json({ error: 'ملف الطالب غير موجود.' });
      }

      const now = new Date();

      if (decision === 'reject') {
        if (!existing || existing.pendingCorrectionStatus !== 'pending') {
          return res.status(400).json({ error: 'لا يوجد طلب تصحيح قيد الانتظار لهذا الطالب.' });
        }
        const [updated] = await db
          .update(studentCertificateNameConfirmations)
          .set({
            pendingCorrectionStatus: 'rejected',
            reviewedByAdminId: ctx.userId,
            reviewedAt: now,
            reviewNote: reviewNote || 'تم رفض طلب التصحيح من قبل إدارة المنصة.',
            updatedAt: now,
          })
          .where(eq(studentCertificateNameConfirmations.id, existing.id))
          .returning();

        await writeAuditLog({
          actorUserId: ctx.userId,
          actorRole: 'admin',
          action: 'certificate_name_correction_rejected',
          entityType: 'student_certificate_name',
          entityId: String(studentId),
          details: { reviewNote: updated.reviewNote },
        });

        return res.json({
          nameConfirmation: serializeNameConfirmation(updated, studentRow.displayName),
          message: 'تم رفض طلب تصحيح الاسم.',
        });
      }

      // Approve: use explicit admin override or the student's pending requested names
      const targetArabic =
        typeof req.body?.arabicFullName === 'string' && req.body.arabicFullName.trim()
          ? req.body.arabicFullName
          : existing?.pendingCorrectionArabic || '';
      const targetEnglish =
        typeof req.body?.englishFullName === 'string' && req.body.englishFullName.trim()
          ? req.body.englishFullName
          : existing?.pendingCorrectionEnglish || '';

      const nameCheck = validateBilingualStudentNames(targetArabic, targetEnglish);
      if (!nameCheck.ok) {
        return res.status(400).json({ error: nameCheck.error });
      }

      let updated: typeof studentCertificateNameConfirmations.$inferSelect;
      if (existing) {
        const [row] = await db
          .update(studentCertificateNameConfirmations)
          .set({
            arabicFullName: nameCheck.arabic,
            englishFullName: nameCheck.english,
            isConfirmed: true,
            confirmedAt: existing.confirmedAt || now,
            confirmedByUserId: existing.confirmedByUserId || ctx.userId,
            pendingCorrectionArabic: null,
            pendingCorrectionEnglish: null,
            pendingCorrectionStatus: 'approved',
            reviewedByAdminId: ctx.userId,
            reviewedAt: now,
            reviewNote:
              reviewNote ||
              'تمت الموافقة على تصحيح الاسم للشهادات المستقبلية مع الحفاظ التام على الشهادات الصادرة سابقاً.',
            updatedAt: now,
          })
          .where(eq(studentCertificateNameConfirmations.id, existing.id))
          .returning();
        updated = row;
      } else {
        const [row] = await db
          .insert(studentCertificateNameConfirmations)
          .values({
            studentId,
            arabicFullName: nameCheck.arabic,
            englishFullName: nameCheck.english,
            correctionCount: 0,
            isConfirmed: true,
            confirmedAt: now,
            confirmedByUserId: ctx.userId,
            pendingCorrectionStatus: 'approved',
            reviewedByAdminId: ctx.userId,
            reviewedAt: now,
            reviewNote: reviewNote || 'تم اعتماد الاسم بواسطة مسؤول المنصة.',
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        updated = row;
      }

      await db
        .insert(notifications)
        .values({
          userId: studentRow.userId,
          studentId: studentRow.id,
          title: 'تمت الموافقة على تصحيح اسمك للشهادات',
          body: `تم اعتماد الاسم المحدّث (${nameCheck.arabic} / ${nameCheck.english}) للشهادات المستقبلية مع الاحتفاظ بالاسم المطبوع على الشهادات الصادرة سابقاً.`,
          type: 'system',
          targetNav: 'certificates',
        })
        .catch(() => undefined);

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'admin',
        action: 'certificate_name_correction_approved',
        entityType: 'student_certificate_name',
        entityId: String(studentId),
        details: {
          previousArabic: existing?.arabicFullName ?? null,
          previousEnglish: existing?.englishFullName ?? null,
          approvedArabic: nameCheck.arabic,
          approvedEnglish: nameCheck.english,
          reviewNote,
          historicalCertificatesUnchanged: true,
        },
      });

      return res.json({
        nameConfirmation: serializeNameConfirmation(updated, studentRow.displayName),
        message:
          'تمت الموافقة على تصحيح الاسم للشهادات المستقبلية (الشهادات الصادرة سابقاً تبقى ثابتة دون تغيير).',
      });
    } catch (err) {
      console.error('POST /api/certificates/admin/name-corrections/:studentId/review error:', err);
      return res.status(500).json({ error: 'تعذر معالجة طلب تصحيح الاسم.' });
    }
  }
);

router.get(
  '/admin/policies',
  requireAuth,
  requireRoles(['admin']),
  async (_req: AuthRequest, res) => {
    try {
      const activePolicy = await ensureActiveCertificatePolicy();
      const history = await db
        .select()
        .from(certificatePolicies)
        .orderBy(desc(certificatePolicies.version));
      return res.json({
        activePolicy,
        history: history.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })),
      });
    } catch (err) {
      console.error('GET /api/certificates/admin/policies error:', err);
      return res.status(500).json({ error: 'تعذر تحميل سياسات الشهادات.' });
    }
  }
);

router.post(
  '/admin/policies',
  requireAuth,
  requireRoles(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const check = validatePolicyConfigInput({
        minLessonCompletionPct: req.body?.minLessonCompletionPct,
        minOverallAveragePct: req.body?.minOverallAveragePct,
        minCoreSubjectPct: req.body?.minCoreSubjectPct,
        requireMandatoryAssessments: req.body?.requireMandatoryAssessments,
        coreSubjectKeywords: req.body?.coreSubjectKeywords,
        currentAcademicYear: req.body?.currentAcademicYear,
        activeTemplateVersion: req.body?.activeTemplateVersion,
      });

      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }

      const maxRow = await db
        .select({ maxVer: sql<number>`coalesce(max(${certificatePolicies.version}), 0)` })
        .from(certificatePolicies);
      const nextVersion = Number(maxRow[0]?.maxVer || 0) + 1;
      const notes = String(req.body?.notes || '').trim();

      // Versioned append-only policy update: old policy versions remain untouched for historical audit
      await db
        .update(certificatePolicies)
        .set({ isActive: false })
        .where(eq(certificatePolicies.isActive, true));

      const [created] = await db
        .insert(certificatePolicies)
        .values({
          version: nextVersion,
          isActive: true,
          minLessonCompletionPct: check.value.minLessonCompletionPct,
          minOverallAveragePct: check.value.minOverallAveragePct,
          minCoreSubjectPct: check.value.minCoreSubjectPct,
          requireMandatoryAssessments: check.value.requireMandatoryAssessments,
          coreSubjectKeywords: check.value.coreSubjectKeywords,
          activeTemplateVersion: check.value.activeTemplateVersion,
          currentAcademicYear: check.value.currentAcademicYear,
          notes:
            notes ||
            `إصدار السياسة رقم ${nextVersion} — يطبق على الشهادات المستقبلية فقط دون تعديل الشهادات التاريخية.`,
          createdBy: ctx.userId,
        })
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'admin',
        action: 'certificate_policy_updated',
        entityType: 'certificate_policy',
        entityId: String(created.id),
        details: {
          version: created.version,
          minLessonCompletionPct: created.minLessonCompletionPct,
          minOverallAveragePct: created.minOverallAveragePct,
          minCoreSubjectPct: created.minCoreSubjectPct,
          requireMandatoryAssessments: created.requireMandatoryAssessments,
          currentAcademicYear: created.currentAcademicYear,
          activeTemplateVersion: created.activeTemplateVersion,
        },
      });

      return res.status(201).json({
        policy: { ...created, createdAt: created.createdAt.toISOString() },
        message: `تم حفظ واعتماد إصدار السياسة الجديد (v${created.version}). الشهادات الصادرة سابقاً تبقى مرتبطة بإصداراتها التاريخية.`,
      });
    } catch (err) {
      console.error('POST /api/certificates/admin/policies error:', err);
      return res.status(500).json({ error: 'تعذر حفظ سياسة الشهادات الجديدة.' });
    }
  }
);

export default router;
