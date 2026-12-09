import { getSql } from '@/lib/db';
import { createGameTables } from './ddl';
import { newGameToken } from './identity';

let _ddlDone = false;

// Neon（@neondatabase/serverless）會將 BIGINT 以「字串」回傳（避免精度流失），
// 所以 tg_user_id 拎到手時其實係 "582328026"。統一喺呢度轉返 number，
// 免得 vvipBridge 嘅 Number.isFinite() 擋走而令錢包「離線」。
function toNum(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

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
  tg_user_id: number | null;
}

/** 由 header token 取玩家；順便 touch last_seen_at。冇 / 無效 → null。 */
export async function ensurePlayer(token: string): Promise<GamePlayer | null> {
  if (!token) return null;
  await ensureGameTables();
  const rows = (await getSql().query(
    `UPDATE game_players SET last_seen_at = now()
      WHERE game_token = $1 AND status = 'active'
      RETURNING identity_key, email, tg_handle, ig_handle, channel_pref, game_token, tg_user_id`,
    [token]
  )) as GamePlayer[];
  const row = rows[0];
  if (!row) return null;
  row.tg_user_id = toNum(row.tg_user_id);
  return row;
}

export interface TgPlayer {
  game_token: string;
  identity_key: string;
  tg_user_id: number;
}

/**
 * Telegram Mini App 登入用：以 Telegram user_id 做身份（identity_key = 'tg:<id>'）。
 * 已存在就沿用舊 game_token，唔會換（避免前端 cache 失效）。
 */
export async function ensureTgPlayer(tgUserId: number, username: string | null): Promise<TgPlayer> {
  await ensureGameTables();
  const rows = (await getSql().query(
    `INSERT INTO game_players
       (identity_key, tg_handle, channel_pref, game_token, tg_user_id)
     VALUES ($1,$2,'tg',$3,$4)
     ON CONFLICT (identity_key) DO UPDATE SET
       tg_user_id = EXCLUDED.tg_user_id,
       tg_handle  = COALESCE(EXCLUDED.tg_handle, game_players.tg_handle),
       last_seen_at = now()
     RETURNING game_token, identity_key, tg_user_id`,
    ['tg:' + tgUserId, username, newGameToken(), tgUserId]
  )) as TgPlayer[];
  const row = rows[0];
  row.tg_user_id = toNum(row.tg_user_id) ?? tgUserId;
  return row;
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
