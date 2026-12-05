import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminAssistantConversations,
  adminAssistantMessages,
} from '../db/schema.ts';
import {
  requireAuth,
  requireRoles,
  writeAuditLog,
  type AuthRequest,
} from '../services/server/auth.ts';
import { runAdminSmartAssistant } from '../services/server/adminAssistantAi.ts';
import {
  deriveConversationTitle,
  sanitizeAuditQueryPreview,
} from '../services/domain/adminAssistantPolicy.ts';
import { assertExternalAiProcessingAllowed } from '../services/server/platformSettings.ts';
import {
  beginTrackedAiOperation,
  formatAiRouteError,
  makeAiDedupeKey,
  runWithInFlightDedupe,
  updateTrackedAiOperation,
} from '../services/server/aiGateway.ts';
import {
  lookupIdempotentResponse,
  readIdempotencyKey,
  saveIdempotentResponse,
} from '../services/server/idempotency.ts';

function readAiOperationId(req: AuthRequest): string | null {
  const raw = req.header('X-Ai-Operation-Id') || req.header('x-ai-operation-id');
  return raw && raw.trim().length >= 6 ? raw.trim() : null;
}

const router = Router();

// Strictly Platform Admin ONLY — blocks content_manager, learner, and guardian with HTTP 403
router.use(requireAuth, requireRoles(['admin']));

function parsePositiveId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * GET /api/admin-assistant/conversations
 * Lists persistent conversations owned strictly by the authenticated Platform Admin.
 */
router.get('/conversations', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const rows = await db
      .select()
      .from(adminAssistantConversations)
      .where(eq(adminAssistantConversations.adminUserId, ctx.userId))
      .orderBy(desc(adminAssistantConversations.lastMessageAt), desc(adminAssistantConversations.id))
      .limit(50);

    const allMsgs =
      rows.length > 0
        ? await db
            .select({
              id: adminAssistantMessages.id,
              conversationId: adminAssistantMessages.conversationId,
              role: adminAssistantMessages.role,
              content: adminAssistantMessages.content,
              createdAt: adminAssistantMessages.createdAt,
            })
            .from(adminAssistantMessages)
            .orderBy(asc(adminAssistantMessages.id))
        : [];

    const convIdSet = new Set(rows.map((r) => r.id));
    const statsByConv = new Map<number, { count: number; lastPreview: string }>();
    for (const m of allMsgs) {
      if (!convIdSet.has(m.conversationId)) continue;
      const prev = statsByConv.get(m.conversationId) ?? { count: 0, lastPreview: '' };
      prev.count += 1;
      prev.lastPreview = m.content.replace(/\s+/g, ' ').trim().slice(0, 90);
      statsByConv.set(m.conversationId, prev);
    }

    return res.json({
      conversations: rows.map((c) => {
        const st = statsByConv.get(c.id);
        return {
          id: c.id,
          title: c.title,
          messageCount: st?.count ?? 0,
          lastPreview: st?.lastPreview ?? '',
          lastMessageAt: c.lastMessageAt,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        };
      }),
    });
  } catch (err) {
    console.error('Failed to list admin assistant conversations:', err);
    return res.status(500).json({ error: 'تعذر تحميل سجل محادثات المساعد الإداري الذكي.' });
  }
});

/**
 * POST /api/admin-assistant/conversations
 * Creates a new empty conversation owned by the current Platform Admin.
 */
router.post('/conversations', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const title = rawTitle ? deriveConversationTitle(rawTitle) : 'محادثة إدارية جديدة';

    const inserted = await db
      .insert(adminAssistantConversations)
      .values({
        adminUserId: ctx.userId,
        title,
      })
      .returning();

    const conv = inserted[0];
    return res.status(201).json({
      conversation: {
        id: conv.id,
        title: conv.title,
        messageCount: 0,
        lastPreview: '',
        lastMessageAt: conv.lastMessageAt,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
      },
    });
  } catch (err) {
    console.error('Failed to create admin assistant conversation:', err);
    return res.status(500).json({ error: 'تعذر بدء محادثة جديدة حالياً.' });
  }
});

/**
 * GET /api/admin-assistant/conversations/:id/messages
 * Fetches full message history for a conversation owned by the current admin.
 */
router.get('/conversations/:id/messages', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const convId = parsePositiveId(req.params.id);
    if (!convId) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const convRows = await db
      .select()
      .from(adminAssistantConversations)
      .where(
        and(
          eq(adminAssistantConversations.id, convId),
          eq(adminAssistantConversations.adminUserId, ctx.userId)
        )
      )
      .limit(1);

    const conv = convRows[0];
    if (!conv) {
      return res.status(404).json({ error: 'المحادثة غير موجودة أو غير مصرح بالوصول إليها.' });
    }

    const msgs = await db
      .select()
      .from(adminAssistantMessages)
      .where(eq(adminAssistantMessages.conversationId, conv.id))
      .orderBy(asc(adminAssistantMessages.id));

    return res.json({
      conversation: {
        id: conv.id,
        title: conv.title,
        messageCount: msgs.length,
        lastPreview: msgs.length > 0 ? msgs[msgs.length - 1].content.slice(0, 90) : '',
        lastMessageAt: conv.lastMessageAt,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
      },
      messages: msgs.map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        role: m.role as 'user' | 'assistant',
        content: m.content,
        metadata: m.metadataJson || {},
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    console.error('Failed to load conversation messages:', err);
    return res.status(500).json({ error: 'تعذر تحميل رسائل المحادثة.' });
  }
});

/**
 * DELETE /api/admin-assistant/conversations/:id
 * Deletes a conversation owned by the current admin (cascade deletes its messages).
 */
router.delete('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const ctx = req.authCtx!;
    const convId = parsePositiveId(req.params.id);
    if (!convId) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const deleted = await db
      .delete(adminAssistantConversations)
      .where(
        and(
          eq(adminAssistantConversations.id, convId),
          eq(adminAssistantConversations.adminUserId, ctx.userId)
        )
      )
      .returning({ id: adminAssistantConversations.id });

    if (!deleted[0]) {
      return res.status(404).json({ error: 'المحادثة غير موجودة أو غير مصرح بحذفها.' });
    }

    return res.json({ deletedId: deleted[0].id });
  } catch (err) {
    console.error('Failed to delete conversation:', err);
    return res.status(500).json({ error: 'تعذر حذف المحادثة.' });
  }
});

/**
 * POST /api/admin-assistant/conversations/:id/messages
 * Sends a natural-language Arabic admin query, invokes read-only DB tools via Gemini,
 * persists both messages permanently, and records an audit log entry.
 */
router.post('/conversations/:id/messages', async (req: AuthRequest, res) => {
  let operationId: string | null = null;
  try {
    const ctx = req.authCtx!;
    const convId = parsePositiveId(req.params.id);
    if (!convId) {
      return res.status(400).json({ error: 'معرّف المحادثة غير صالح.' });
    }

    const aiGate = await assertExternalAiProcessingAllowed();
    if (!aiGate.allowed) {
      return res.status(503).json({ error: aiGate.error });
    }

    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawMessage) {
      return res.status(400).json({ error: 'يرجى كتابة سؤالك قبل الإرسال.' });
    }
    if (rawMessage.length > 2500) {
      return res.status(400).json({ error: 'الرسالة طويلة جداً. يرجى اختصار السؤال إلى أقل من 2500 حرف.' });
    }

    const idemKey = readIdempotencyKey(req);
    const idemPath = `/api/admin-assistant/conversations/${convId}/messages`;
    const cached = await lookupIdempotentResponse({
      key: idemKey,
      actorUserId: ctx.userId,
      method: 'POST',
      path: idemPath,
    });
    if (cached) {
      return res.status(cached.statusCode).json(cached.body);
    }

    const convRows = await db
      .select()
      .from(adminAssistantConversations)
      .where(
        and(
          eq(adminAssistantConversations.id, convId),
          eq(adminAssistantConversations.adminUserId, ctx.userId)
        )
      )
      .limit(1);

    const conv = convRows[0];
    if (!conv) {
      return res.status(404).json({ error: 'المحادثة غير موجودة أو غير مصرح بالوصول إليها.' });
    }

    operationId = beginTrackedAiOperation({
      operationId: readAiOperationId(req),
      ownerUserId: ctx.userId,
      feature: 'admin_smart_assistant',
      detailAr: 'جارٍ إرسال استفسارك إلى المساعد الإداري الذكي...',
    });

    const dedupeKey = makeAiDedupeKey(
      'admin_assistant',
      ctx.userId,
      idemKey || `${conv.id}:${rawMessage.slice(0, 120)}`
    );

    const responseBody = await runWithInFlightDedupe(dedupeKey, async () => {
      const priorMsgs = await db
        .select({
          role: adminAssistantMessages.role,
          content: adminAssistantMessages.content,
        })
        .from(adminAssistantMessages)
        .where(eq(adminAssistantMessages.conversationId, conv.id))
        .orderBy(asc(adminAssistantMessages.id));

      const aiResult = await runAdminSmartAssistant({
        adminDisplayName: ctx.displayName,
        userMessage: rawMessage,
        history: priorMsgs.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
        operationId,
      });

      updateTrackedAiOperation(operationId, {
        stage: 'processing',
        detailAr: 'جارٍ حفظ المحادثة وتوثيق سجل المراجعة...',
      });

      const [savedUserMsg] = await db
        .insert(adminAssistantMessages)
        .values({
          conversationId: conv.id,
          role: 'user',
          content: rawMessage,
          metadataJson: {},
        })
        .returning();

      const [savedAssistantMsg] = await db
        .insert(adminAssistantMessages)
        .values({
          conversationId: conv.id,
          role: 'assistant',
          content: aiResult.reply,
          metadataJson: aiResult.metadata,
        })
        .returning();

      const now = new Date();
      const shouldRename =
        priorMsgs.length === 0 || conv.title === 'محادثة إدارية جديدة';
      const nextTitle = shouldRename ? deriveConversationTitle(rawMessage) : conv.title;

      const [updatedConv] = await db
        .update(adminAssistantConversations)
        .set({
          title: nextTitle,
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(adminAssistantConversations.id, conv.id))
        .returning();

      await writeAuditLog({
        actorUserId: ctx.userId,
        actorRole: 'admin',
        action: 'admin_assistant_query',
        entityType: 'admin_assistant_conversation',
        entityId: conv.id,
        details: {
          queryPreview: sanitizeAuditQueryPreview(rawMessage),
          toolsUsed: aiResult.metadata.toolsUsed || [],
          periodLabels: aiResult.metadata.periodLabels || [],
          isReadOnlyRefusal: Boolean(aiResult.metadata.isReadOnlyRefusal),
        },
      });

      return {
        conversation: {
          id: updatedConv.id,
          title: updatedConv.title,
          messageCount: priorMsgs.length + 2,
          lastPreview: aiResult.reply.replace(/\s+/g, ' ').trim().slice(0, 90),
          lastMessageAt: updatedConv.lastMessageAt,
          createdAt: updatedConv.createdAt,
          updatedAt: updatedConv.updatedAt,
        },
        userMessage: {
          id: savedUserMsg.id,
          conversationId: savedUserMsg.conversationId,
          role: 'user' as const,
          content: savedUserMsg.content,
          metadata: savedUserMsg.metadataJson || {},
          createdAt: savedUserMsg.createdAt,
        },
        assistantMessage: {
          id: savedAssistantMsg.id,
          conversationId: savedAssistantMsg.conversationId,
          role: 'assistant' as const,
          content: savedAssistantMsg.content,
          metadata: savedAssistantMsg.metadataJson || {},
          createdAt: savedAssistantMsg.createdAt,
        },
      };
    });

    updateTrackedAiOperation(operationId, {
      stage: 'completed',
      detailAr: 'اكتمل التحليل الإداري بنجاح.',
    });

    await saveIdempotentResponse({
      key: idemKey,
      actorUserId: ctx.userId,
      method: 'POST',
      path: idemPath,
      statusCode: 200,
      body: responseBody as unknown as Record<string, unknown>,
    });

    return res.json(responseBody);
  } catch (err) {
    console.error('Admin Smart Assistant message error:', err);
    const formatted = formatAiRouteError(err, 'تعذر إتمام التحليل حالياً. يرجى المحاولة مرة أخرى.');
    updateTrackedAiOperation(operationId, {
      stage: 'failed',
      errorMessageAr: formatted.body.error,
      retryable: formatted.body.retryable,
    });
    return res.status(formatted.statusCode).json(formatted.body);
  }
});

export default router;
