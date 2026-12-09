import { getSql } from '@/lib/db';
import { createGameTables } from './ddl';

let _ddlDone = false;

export async function ensureGameTables(): Promise<void> {
  if (_ddlDone) return;
  await createGameTables(getSql());
  _ddlDone = true;
}

export interface GamePlayer {
  identity_key: string;
  email: string | null;
  tg_handle: string | null;
  ig_handle: string | null;
  channel_pref: string;
  game_token: string;
}

/** 由 header token 取玩家；順便 touch last_seen_at。冇 / 無效 → null。 */
export async function ensurePlayer(token: string): Promise<GamePlayer | null> {
  if (!token) return null;
  await ensureGameTables();
  const rows = (await getSql().query(
    `UPDATE game_players SET last_seen_at = now()
      WHERE game_token = $1 AND status = 'active'
      RETURNING identity_key, email, tg_handle, ig_handle, channel_pref, game_token`,
    [token]
  )) as GamePlayer[];
  return rows[0] ?? null;
}

export async function getBalance(identityKey: string): Promise<number> {
  const rows = (await getSql().query(
    `SELECT COALESCE(SUM(delta), 0)::int AS balance
       FROM game_point_ledger WHERE identity_key = $1`,
    [identityKey]
  )) as any[];
  return Number(rows[0]?.balance ?? 0);
}

/** 香港時區今日 / 本月 */
export async function getHkNow(): Promise<{ today: string; month: string }> {
  const rows = (await getSql().query(
    `SELECT to_char((now() AT TIME ZONE 'Asia/Hong_Kong')::date, 'YYYY-MM-DD') AS today,
            to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') AS month`,
    []
  )) as any[];
  return { today: rows[0].today, month: rows[0].month };
}

export interface TodayStats {
  likePoints: number;  // 今日已賺 Like 分
  superCount: number;  // 今日已用 Super 次數
  earned: number;      // 今日總賺分
}

export async function getTodayStats(identityKey: string, today: string): Promise<TodayStats> {
  const rows = (await getSql().query(
    `SELECT
        COALESCE(SUM(CASE WHEN reason = 'like'  AND delta > 0 THEN delta ELSE 0 END), 0)::int AS like_points,
        COALESCE(SUM(CASE WHEN reason = 'super' AND delta > 0 THEN 1     ELSE 0 END), 0)::int AS super_count,
        COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0)::int AS earned
       FROM game_point_ledger
      WHERE identity_key = $1 AND day_hk = $2`,
    [identityKey, today]
  )) as any[];
  return {
    likePoints: Number(rows[0]?.like_points ?? 0),
    superCount: Number(rows[0]?.super_count ?? 0),
    earned: Number(rows[0]?.earned ?? 0),
  };
}

/** 有活動嘅 distinct 香港日期（近期，供連續日數用） */
export async function getPlayedDays(identityKey: string): Promise<string[]> {
  const rows = (await getSql().query(
    `SELECT DISTINCT to_char(day_hk, 'YYYY-MM-DD') AS d
       FROM game_point_ledger WHERE identity_key = $1
      ORDER BY d DESC LIMIT 400`,
    [identityKey]
  )) as any[];
  return rows.map((r) => r.d);
}
