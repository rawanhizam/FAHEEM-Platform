import type { Request } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { idempotencyKeys } from '../../db/schema.ts';

export function readIdempotencyKey(req: Request): string | null {
  const raw = req.headers['x-idempotency-key'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null;
  return trimmed;
}

export async function lookupIdempotentResponse(params: {
  key: string | null;
  actorUserId: number;
  method: string;
  path: string;
}): Promise<{ statusCode: number; body: Record<string, unknown> } | null> {
  if (!params.key) return null;
  const rows = await db
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.key, params.key),
        eq(idempotencyKeys.actorUserId, params.actorUserId),
        eq(idempotencyKeys.method, params.method),
        eq(idempotencyKeys.path, params.path)
      )
    )
    .limit(1);
  if (!rows[0]) return null;
  return {
    statusCode: rows[0].statusCode,
    body: rows[0].responseJson || {},
  };
}

export async function saveIdempotentResponse(params: {
  key: string | null;
  actorUserId: number;
  method: string;
  path: string;
  statusCode: number;
  body: Record<string, unknown>;
}): Promise<void> {
  if (!params.key) return;
  try {
    await db
      .insert(idempotencyKeys)
      .values({
        key: params.key,
        actorUserId: params.actorUserId,
        method: params.method,
        path: params.path,
        statusCode: params.statusCode,
        responseJson: params.body,
      })
      .onConflictDoNothing();
  } catch (err) {
    console.warn('Idempotency key save warning:', err);
  }
}
