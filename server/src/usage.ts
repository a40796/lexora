import { one } from './db.ts';
import { env } from './env.ts';
import { isAdmin, uid } from './context.ts';
import { siteSettings } from './settings.ts';
import { HttpError } from './templates.ts';

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: env.timeZone });

/** 記一次 AI 使用；一般使用者超過每日上限就擋下。單一 SQL 完成，同時送很多請求也不會超過 */
export async function spendAi() {
  const limit = isAdmin() ? 2_000_000_000 : (await siteSettings()).dailyAiLimit;
  const ok = limit > 0 && await one(`INSERT INTO ai_usage (user_id, day, n) VALUES ($1, $2, 1)
    ON CONFLICT (user_id, day) DO UPDATE SET n = ai_usage.n + 1 WHERE ai_usage.n < $3 RETURNING n`, [uid(), today(), limit]);
  if (!ok) throw new HttpError(429, `今天的 AI 次數已用完（每天 ${limit} 次），明天會重新計算`);
}
export const aiUsed = async () => (await one<{ n: number }>('SELECT n FROM ai_usage WHERE user_id = $1 AND day = $2', [uid(), today()]))?.n ?? 0;
export { today };
