import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensurePlayer } from '@/lib/game/db';
import { ROUND_SIZE, DECK_REFRESH_EXCLUDE_DAYS } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const sizeParam = parseInt(req.nextUrl.searchParams.get('size') || String(ROUND_SIZE));
    const size = Math.min(Math.max(Number.isFinite(sizeParam) ? sizeParam : ROUND_SIZE, 1), 24);

    const sql = getSql();
    // 近 N 日已 swipe 過嘅女優，排除避免重複
    const recent = (await sql.query(
      `SELECT DISTINCT actress_id FROM game_swipes
        WHERE identity_key = $1
          AND created_at >= now() - ($2 || ' days')::interval`,
      [player.identity_key, String(DECK_REFRESH_EXCLUDE_DAYS)]
    )) as any[];
    const exclude = recent.map((r) => r.actress_id);

    const rows = await sql.query(
      `SELECT a.id, a.name_ja, a.name_cn, a.avatar_url,
              COALESCE(ec.year_2026_events, 0)::int AS year_2026_events,
              ne.title AS next_event_title,
              TO_CHAR(ne.date_iso, 'YYYY-MM-DD') AS next_event_date
         FROM actresses a
         LEFT JOIN actress_events_count ec ON ec.actress_id = a.id
         LEFT JOIN LATERAL (
           SELECT title, date_iso FROM events
            WHERE events.actress_id = a.id
              AND events.date_iso IS NOT NULL
              AND events.date_iso >= CURRENT_DATE
            ORDER BY events.date_iso ASC LIMIT 1
         ) ne ON true
        WHERE a.avatar_url IS NOT NULL
          AND NOT (a.id = ANY($1::text[]))
        ORDER BY (ne.date_iso IS NOT NULL) DESC, RANDOM()
        LIMIT $2`,
      [exclude, size]
    );

    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game deck error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
