import { LIKE_POINTS, LIKE_POINTS_DAILY_CAP, MATCH_RATE_LIKE } from './config';

/** 呢次 like 實際可加幾分（受每日封頂限制）。earnedToday = 今日已賺嘅 like 分（≥0） */
export function likePointsFor(earnedToday: number): number {
  const remaining = LIKE_POINTS_DAILY_CAP - earnedToday;
  if (remaining <= 0) return 0;
  return Math.min(LIKE_POINTS, remaining);
}

/** 配對判定：super 必中；like 按機率。random 為外插 0..1 方便測試 */
export function isMatch(action: 'like' | 'super', random: number): boolean {
  if (action === 'super') return true;
  if (action === 'like') return random < MATCH_RATE_LIKE;
  return false;
}

/** days: distinct 'YYYY-MM-DD'（香港日期，無序）；today: 'YYYY-MM-DD'。回連續天數。 */
export function computeStreak(days: string[], today: string): number {
  const set = new Set(days);
  if (set.size === 0) return 0;
  let cursor = today;
  if (!set.has(cursor)) {
    cursor = addDays(cursor, -1);
    if (!set.has(cursor)) return 0;
  }
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function addDays(iso: string, delta: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
