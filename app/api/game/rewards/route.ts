import { NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensureGameTables } from '@/lib/game/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureGameTables();
    const rows = (await getSql().query(
      `SELECT r.id, r.title, r.description, r.cost_points,
              (SELECT COUNT(*) FROM reward_codes c
                WHERE c.reward_id = r.id AND c.status = 'available')::int AS codes_left
         FROM rewards r
        WHERE r.active = true
        ORDER BY r.sort ASC, r.id ASC`,
      []
    )) as any[];
    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game rewards error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
