import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensureGameTables } from '@/lib/game/db';
import { newGameToken } from '@/lib/game/identity';

export const dynamic = 'force-dynamic';

// 預覽試玩用嘅固定 demo 玩家。
// tg_user_id 用一個明顯唔會同真實 Telegram 用户撞嘅數字（900000000）。
// 錢包（bot SQLite）會為呢個 id 自動建帳，積分／兌換同真實玩家完全隔離。
const PREVIEW_TG_USER_ID = 900000000;
const PREVIEW_IDENTITY = 'preview:demo';

// GET /api/game/preview-token —— 拎預覽玩家嘅 game_token（免 auth、可重複呼叫）
export async function GET(_req: NextRequest) {
  try {
    await ensureGameTables();
    const rows = (await getSql().query(
      `INSERT INTO game_players
         (identity_key, tg_handle, channel_pref, game_token, tg_user_id, status)
       VALUES ($1, $2, 'tg', $3, $4, 'active')
       ON CONFLICT (identity_key) DO UPDATE SET
         tg_user_id = EXCLUDED.tg_user_id,
         last_seen_at = now()
       RETURNING game_token`,
      [PREVIEW_IDENTITY, 'preview_demo', newGameToken(), PREVIEW_TG_USER_ID]
    )) as any[];
    const token = rows[0]?.game_token;
    if (!token) return NextResponse.json({ error: 'failed' }, { status: 500 });
    return NextResponse.json({ game_token: token, preview: true });
  } catch (e) {
    console.error('preview token error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
