import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.ts';

const { Pool } = pg;

declare global {
  var _postgresPool: pg.Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 15,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const msg = String(err?.message || '');
      const code = String(err?.code || '');
      const isExpectedIdleDrop =
        msg.includes('Connection terminated unexpectedly') ||
        msg.includes('Client has encountered a connection error') ||
        code === 'ECONNRESET' ||
        code === 'EPIPE' ||
        code === 'ENOENT' ||
        code === 'ECONNREFUSED' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';
      if (isExpectedIdleDrop) {
        return;
      }
      console.error('SQL pool error:', msg || err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
