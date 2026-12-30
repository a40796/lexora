export type Rating = 'again' | 'hard' | 'good' | 'easy';
export const RATINGS: Rating[] = ['again', 'hard', 'good', 'easy'];

export interface Schedule { ease: number; interval_days: number; reps: number; mistakes: number }

const MIN = 1 / 1440;

/** SM-2 的簡化版：還沒「畢業」的卡片用分鐘級間隔，之後依 ease 拉長。 */
export function schedule(s: Schedule, rating: Rating, now = new Date()) {
  let { ease, interval_days: iv } = s;
  const learning = iv < 1;
  if (rating === 'again') { iv = MIN; ease -= 0.2; }
  else if (rating === 'hard') { iv = learning ? 10 * MIN : iv * 1.2; ease -= 0.15; }
  else if (rating === 'good') iv = learning ? 2 : iv * ease;
  else { iv = learning ? 5 : iv * ease * 1.3; ease += 0.15; }
  iv = Math.min(iv, 365);
  return {
    ease: Math.min(3, Math.max(1.3, ease)),
    interval_days: iv,
    reps: s.reps + 1,
    mistakes: s.mistakes + (rating === 'again' ? 1 : 0),
    mastery: masteryOf(iv),
    due_at: new Date(now.getTime() + iv * 86400_000),
  };
}

/** 記憶訓練結束後的排程。沒答錯就照「記得」；答錯過但當場練會了，等於重新學過，兩天後再考 */
export function trained(s: Schedule, missed: boolean, now = new Date()) {
  return missed ? { ...schedule(schedule(s, 'again', now), 'good', now), reps: s.reps + 1 } : schedule(s, 'good', now);
}

/** 1–5；0 保留給還沒複習過的新卡 */
export function masteryOf(iv: number) {
  return iv < 1 ? 1 : iv < 5 ? 2 : iv < 14 ? 3 : iv < 30 ? 4 : 5;
}

export function intervalLabel(days: number) {
  if (days < 1) return `${Math.max(1, Math.round(days * 1440))} 分`;
  return days < 30 ? `${Math.round(days)} 天` : `${Math.round(days / 30)} 個月`;
}

export function previews(s: Schedule) {
  return Object.fromEntries(RATINGS.map((r) => [r, intervalLabel(schedule(s, r).interval_days)])) as Record<Rating, string>;
}
