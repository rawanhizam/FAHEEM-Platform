import { Router } from 'express';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  guardianProfiles,
  guardianSupportMessages,
  guardianSupportThreads,
  notifications,
  studentProfiles,
  userRoles,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRoles,
  writeAuditLog,
} from '../services/server/auth.ts';
import { canManageContent } from '../services/domain/access.ts';
import { canAccessSupportThread } from '../services/domain/support.ts';

const router = Router();

async function getAdminUserIds(): Promise<number[]> {
  const [roleRows, primaryAdmins] = await Promise.all([
    db.select().from(userRoles).where(eq(userRoles.role, 'admin')),
    db.select({ id: users.id }).from(users).where(eq(users.role, 'admin')),
  ]);
  const ids = new Set<number>();
  for (const r of roleRows) ids.add(r.userId);
  for (const u of primaryAdmins) ids.add(u.id);
  return Array.from(ids);
}

router.get(
  '/threads',
  requireAuth,
  requireRoles(['guardian', 'admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const isStaff = canManageContent(ctx.roles);

      const threadRows = isStaff
        ? await db
            .select()
            .from(guardianSupportThreads)
            .orderBy(desc(guardianSupportThreads.lastMessageAt))
        : ctx.guardianProfileId
          ? await db
              .select()
              .from(guardianSupportThreads)
              .where(eq(guardianSupportThreads.guardianId, ctx.guardianProfileId))
              .orderBy(desc(guardianSupportThreads.lastMessageAt))
          : [];

      if (threadRows.length === 0) {
        return res.json({ threads: [] });
      }

      const threadIds = threadRows.map((t) => t.id);
      const [messages, allGuardians, allUsers, allStudents] = await Promise.all([
        db
          .select()
          .from(guardianSupportMessages)
          .where(inArray(guardianSupportMessages.threadId, threadIds))
          .orderBy(asc(guardianSupportMessages.createdAt)),
        db.select().from(guardianProfiles),
        db.select({ id: users.id, displayName: users.displayName, email: users.email, phone: users.phone }).from(users),
        db.select({ id: studentProfiles.id, displayName: studentProfiles.displayName }).from(studentProfiles),
      ]);

      const enriched = threadRows.map((t) => {
        const gp = allGuardians.find((g) => g.id === t.guardianId);
        const gu = allUsers.find((u) => u.id === t.guardianUserId);
        const st = t.studentId ? allStudents.find((s) => s.id === t.studentId) : null;
        const threadMsgs = messages
          .filter((m) => m.threadId === t.id)
          .map((m) => {
            const sender = allUsers.find((u) => u.id === m.senderUserId);
            return {
              ...m,
              senderName: sender?.displayName || (m.senderRole === 'guardian' ? 'ولي الأمر' : 'إدارة المنصة'),
            };
          });

        return {
          ...t,
          guardianName: gu?.displayName || 'ولي أمر',
          guardianEmail: gp?.email || gu?.email || '',
          guardianPhone: gp?.phone || gu?.phone || '',
          studentName: st?.displayName || null,
          messages: threadMsgs,
        };
      });

      res.json({ threads: enriched });
    } catch (err) {
      console.error('GET /support/threads error:', err);
      res.status(500).json({ error: 'تعذر تحميل رسائل التواصل مع الإدارة.' });
    }
  }
);

router.post(
  '/threads',
  requireAuth,
  requireRoles(['guardian']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      if (!ctx.guardianProfileId) {
        return res.status(400).json({ error: 'لا يوجد ملف ولي أمر مرتبط بهذا الحساب.' });
      }

      const { subject, category, studentId, message } = req.body || {};
      const cleanSubject = String(subject || '').trim();
      const cleanMessage = String(message || '').trim();
      const allowedCategories = new Set(['general', 'academic', 'schedule', 'technical']);
      const cleanCategory = allowedCategories.has(String(category))
        ? String(category)
        : 'general';

      if (!cleanSubject || !cleanMessage) {
        return res.status(400).json({ error: 'يرجى كتابة عنوان الموضوع ونص الرسالة.' });
      }

      let validStudentId: number | null = null;
      if (studentId) {
        const parsedId = Number(studentId);
        if (!ctx.linkedStudentIds.includes(parsedId)) {
          return res.status(403).json({ error: 'غير مصرح بربط الرسالة بهذا الطالب.' });
        }
        validStudentId = parsedId;
      }

      const now = new Date();
      const insertedThread = await db
        .insert(guardianSupportThreads)
        .values({
          guardianId: ctx.guardianProfileId,
          guardianUserId: ctx.userId,
          studentId: validStudentId,
          subject: cleanSubject,
          category: cleanCategory,
          status: 'open',
          lastMessageAt: now,
        })
        .returning();
      const thread = insertedThread[0];

      await db.insert(guardianSupportMessages).values({
        threadId: thread.id,
        senderUserId: ctx.userId,
        senderRole: 'guardian',
        body: cleanMessage,
      });

      const adminIds = await getAdminUserIds();
      for (const adminId of adminIds) {
        await db.insert(notifications).values({
          userId: adminId,
          studentId: validStudentId,
          title: `رسالة جديدة من ولي أمر: ${cleanSubject}`,
          body: `${ctx.displayName}: ${cleanMessage.slice(0, 110)}`,
          type: 'support',
          dedupeKey: null,
          targetNav: 'support',
          targetEntityId: thread.id,
        });
      }

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'guardian',
        action: 'create_support_thread',
        entityType: 'guardian_support_thread',
        entityId: thread.id,
        details: { category: cleanCategory, studentId: validStudentId },
      });

      res.status(201).json({ thread });
    } catch (err) {
      console.error('POST /support/threads error:', err);
      res.status(500).json({ error: 'تعذر إرسال الرسالة لإدارة المنصة.' });
    }
  }
);

router.post(
  '/threads/:id/messages',
  requireAuth,
  requireRoles(['guardian', 'admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const threadId = Number(req.params.id);
      const cleanBody = String(req.body?.message || '').trim();
      if (!cleanBody) {
        return res.status(400).json({ error: 'يرجى كتابة نص الرسالة.' });
      }

      const rows = await db
        .select()
        .from(guardianSupportThreads)
        .where(eq(guardianSupportThreads.id, threadId))
        .limit(1);
      const thread = rows[0];
      if (!thread) {
        return res.status(404).json({ error: 'المحادثة غير موجودة.' });
      }

      if (
        !canAccessSupportThread({
          actorRoles: ctx.roles,
          actorGuardianId: ctx.guardianProfileId,
          threadGuardianId: thread.guardianId,
        })
      ) {
        return res.status(403).json({ error: 'غير مصرح بالوصول إلى هذه المحادثة.' });
      }

      const isStaff = canManageContent(ctx.roles);
      const senderRole = isStaff
        ? ctx.roles.includes('admin')
          ? 'admin'
          : 'content_manager'
        : 'guardian';

      const insertedMsg = await db
        .insert(guardianSupportMessages)
        .values({
          threadId: thread.id,
          senderUserId: ctx.userId,
          senderRole,
          body: cleanBody,
        })
        .returning();

      const nextStatus = isStaff ? 'replied' : 'open';
      await db
        .update(guardianSupportThreads)
        .set({
          status: nextStatus,
          lastMessageAt: new Date(),
        })
        .where(eq(guardianSupportThreads.id, thread.id));

      if (isStaff) {
        await db.insert(notifications).values({
          userId: thread.guardianUserId,
          studentId: null,
          title: `رد من إدارة المنصة: ${thread.subject}`,
          body: cleanBody.slice(0, 120),
          type: 'support',
          dedupeKey: null,
          targetNav: 'support',
          targetEntityId: thread.id,
        });
      } else {
        const adminIds = await getAdminUserIds();
        for (const adminId of adminIds) {
          await db.insert(notifications).values({
            userId: adminId,
            studentId: thread.studentId,
            title: `متابعة من ولي أمر: ${thread.subject}`,
            body: `${ctx.displayName}: ${cleanBody.slice(0, 110)}`,
            type: 'support',
            dedupeKey: null,
            targetNav: 'support',
            targetEntityId: thread.id,
          });
        }
      }

      res.status(201).json({ message: insertedMsg[0], status: nextStatus });
    } catch (err) {
      console.error('POST /support/threads/:id/messages error:', err);
      res.status(500).json({ error: 'تعذر إرسال الرد.' });
    }
  }
);

router.patch(
  '/threads/:id/status',
  requireAuth,
  requireRoles(['guardian', 'admin', 'content_manager']),
  async (req: AuthRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const threadId = Number(req.params.id);
      const nextStatus = String(req.body?.status || '');
      if (nextStatus !== 'open' && nextStatus !== 'closed') {
        return res.status(400).json({ error: 'حالة المحادثة غير صالحة.' });
      }

      const rows = await db
        .select()
        .from(guardianSupportThreads)
        .where(eq(guardianSupportThreads.id, threadId))
        .limit(1);
      const thread = rows[0];
      if (!thread) {
        return res.status(404).json({ error: 'المحادثة غير موجودة.' });
      }

      if (
        !canAccessSupportThread({
          actorRoles: ctx.roles,
          actorGuardianId: ctx.guardianProfileId,
          threadGuardianId: thread.guardianId,
        })
      ) {
        return res.status(403).json({ error: 'غير مصرح بتعديل حالة هذه المحادثة.' });
      }

      await db
        .update(guardianSupportThreads)
        .set({ status: nextStatus })
        .where(eq(guardianSupportThreads.id, thread.id));

      res.json({ ok: true, status: nextStatus });
    } catch (err) {
      console.error('PATCH /support/threads/:id/status error:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة المحادثة.' });
    }
  }
);

export default router;
