import pg from 'pg';
import { readFileSync } from 'node:fs';
import { env } from './env.ts';
import { uid } from './context.ts';
import type { Template } from './templates.ts';

export const pool = new pg.Pool({ connectionString: env.databaseUrl, max: 10 });
pool.on('error', (e) => console.error('資料庫連線錯誤', e.message));

export async function query<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) {
  return (await pool.query<T>(sql, params)).rows;
}

export async function one<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) {
  return (await query<T>(sql, params))[0] as T | undefined;
}

/** 在同一個交易裡執行，失敗就全部復原 */
export async function tx<T>(fn: (q: <R extends pg.QueryResultRow = any>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(async (sql, params = []) => (await c.query<any>(sql, params)).rows);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

/** 可重複執行：建立或更新資料表。預設範本在建立帳號時放入。 */
export async function migrate() {
  await pool.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
}

export const insertTemplate = (t: Omit<Template, 'id' | 'position'>, owner = uid(), q: typeof query = query) => q<Template>(
  `INSERT INTO templates (user_id, name, language, kind, fields, ai_prompt, position)
   VALUES ($1,$2,$3,$4,$5,$6,(SELECT coalesce(max(position),-1)+1 FROM templates WHERE user_id = $1)) RETURNING *`,
  [owner, t.name, t.language, t.kind, JSON.stringify(t.fields), t.ai_prompt],
).then((r) => r[0]);
