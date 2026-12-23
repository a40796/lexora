import { one, query } from './db.ts';
import { uid } from './context.ts';
import { env } from './env.ts';

export async function stats(range: string) {
  const tz = env.timeZone, me = uid();
  const days = range === 'week' ? 7 : range === 'all' ? null : 56;
  const [growth, activity, mastery, mistakes, skills, totals] = await Promise.all([
    query(`WITH b AS (SELECT (now() AT TIME ZONE $1)::date AS today, coalesce(min((created_at AT TIME ZONE $1)::date), (now() AT TIME ZONE $1)::date) AS first FROM notes WHERE user_id = $3),
      r AS (SELECT today, CASE WHEN $2::int IS NULL THEN first ELSE today - $2::int + 1 END AS start FROM b),
      s AS (SELECT generate_series(start, today, make_interval(days => greatest(1, ceil((today - start) / 60.0)::int)))::date AS day FROM r UNION SELECT today FROM r)
      SELECT to_char(day, 'YYYY-MM-DD') AS day, (SELECT count(*)::int FROM notes WHERE user_id = $3 AND (created_at AT TIME ZONE $1)::date <= day) AS total FROM s ORDER BY day`, [tz, days, me]),
    query(`SELECT to_char((created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM practice_log WHERE user_id = $2 GROUP BY 1 ORDER BY 1`, [tz, me]),
    query('SELECT mastery, count(*)::int AS n FROM notes WHERE user_id = $1 GROUP BY 1', [me]),
    query('SELECT id, title, mistakes FROM notes WHERE user_id = $1 AND mistakes > 0 ORDER BY mistakes DESC, updated_at DESC LIMIT 5', [me]),
    query(`SELECT kind, count(*)::int AS n, round(avg(score))::int AS score FROM practice_log
      WHERE user_id = $2 AND ($1::int IS NULL OR created_at > now() - make_interval(days => $1::int)) GROUP BY 1`, [days, me]),
    one(`SELECT count(*)::int AS notes, count(*) FILTER (WHERE due_at <= now())::int AS due, count(*) FILTER (WHERE due_at <= now() AND reps = 0)::int AS fresh,
      count(*) FILTER (WHERE mistakes >= 2)::int AS weak,
      (SELECT count(DISTINCT note_id)::int FROM practice_log WHERE user_id = $2 AND kind IN ('flashcard','spelling','sentence','line_quiz') AND (created_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date) AS done_today
      FROM notes WHERE user_id = $2`, [tz, me]),
  ]);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: tz });
  return { growth, activity, mastery, mistakes, skills, totals, today, ...streaks(activity.map((a) => a.day), today) };
}

export function streaks(days: string[], today: string) {
  const num = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / 86400_000);
  let longest = 0, run = 0, prev = NaN;
  for (const d of days.map(num)) { run = d === prev + 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  // 今天還沒練習時，昨天為止的連續紀錄仍算數
  return { streak: num(today) - prev <= 1 ? run : 0, longest };
}
