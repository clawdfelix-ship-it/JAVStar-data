import { NextRequest, NextResponse } from 'next/server';
import sql from '@/lib/db';

export const dynamic = 'force-dynamic';

// One-time idempotent DDL（同 /api/follow 一樣，module-level guard 每個 cold start 最多跑一次）
let _ddlDone = false;
async function ensureTables() {
  if (_ddlDone) return;
  await sql`
    CREATE TABLE IF NOT EXISTS actress_favorites (
      identity_key TEXT NOT NULL,
      actress_id   TEXT NOT NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (identity_key, actress_id)
    )
  `;
  _ddlDone = true;
}

// 由 x-game-token 解析身份：game token → tg_user_id → tgchat:<id>
// （同 /api/follow、遊戲滑右寫入嘅 key 一致，所以心心可以跨裝置跟身）
async function identityFromGameToken(token: string): Promise<string | null> {
  if (!token) return null;
  const rows = (await sql`
    SELECT tg_user_id FROM game_players
    WHERE game_token=${token} AND status='active' LIMIT 1`) as any[];
  const tgid = rows[0]?.tg_user_id;
  return tgid != null ? 'tgchat:' + tgid : null;
}

// GET → 該身份已收藏（心心）嘅女優 id 清單
export async function GET(req: NextRequest) {
  try {
    await ensureTables();
    const identity = await identityFromGameToken((req.headers.get('x-game-token') || '').trim());
    if (!identity) return NextResponse.json({ ids: [] });
    const rows = (await sql`
      SELECT actress_id FROM actress_favorites WHERE identity_key=${identity}`) as any[];
    return NextResponse.json({ ids: rows.map((r) => String(r.actress_id)) });
  } catch (e) {
    console.error('favorites GET error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}

// POST { actress_id, favorite }  單一 toggle
// POST { merge: [ids] }          一次性把本地已有心心推上伺服器（唔會漏）
export async function POST(req: NextRequest) {
  try {
    await ensureTables();
    const identity = await identityFromGameToken((req.headers.get('x-game-token') || '').trim());
    if (!identity) return NextResponse.json({ ok: false, error: 'no identity' }, { status: 403 });
    const body = await req.json().catch(() => ({} as any));

    if (Array.isArray(body.merge)) {
      const ids = (body.merge as any[])
        .map((x) => String(x))
        .filter((x) => /^\d+$/.test(x));
      for (const id of ids) {
        await sql`
          INSERT INTO actress_favorites (identity_key, actress_id)
          VALUES (${identity}, ${id})
          ON CONFLICT (identity_key, actress_id) DO NOTHING`;
      }
    }

    const actressId = String(body.actress_id ?? '').trim();
    if (/^\d+$/.test(actressId)) {
      if (body.favorite) {
        await sql`
          INSERT INTO actress_favorites (identity_key, actress_id)
          VALUES (${identity}, ${actressId})
          ON CONFLICT (identity_key, actress_id) DO NOTHING`;
      } else {
        await sql`
          DELETE FROM actress_favorites
          WHERE identity_key=${identity} AND actress_id=${actressId}`;
      }
    }

    const rows = (await sql`
      SELECT actress_id FROM actress_favorites WHERE identity_key=${identity}`) as any[];
    return NextResponse.json({ ok: true, ids: rows.map((r) => String(r.actress_id)) });
  } catch (e) {
    console.error('favorites POST error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
