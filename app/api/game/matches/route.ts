import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensurePlayer } from '@/lib/game/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const rows = (await getSql().query(
      `SELECT m.actress_id, m.source, m.created_at,
              a.name_ja, a.name_cn, a.avatar_url
         FROM game_matches m
         JOIN actresses a ON a.id = m.actress_id
        WHERE m.identity_key = $1
        ORDER BY m.created_at DESC`,
      [player.identity_key]
    )) as any[];
    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game matches error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
