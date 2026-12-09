import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import {
  ensureGameTables, ensurePlayer, getBalance, getHkNow, getTodayStats,
} from '@/lib/game/db';
import { likePointsFor, isMatch } from '@/lib/game/points';
import { SUPER_POINTS, SUPER_DAILY_LIMIT } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

const ACTIONS = new Set(['skip', 'like', 'super']);
const DAILY_VOTE_LIMIT = 10;
const HK_MONTH = "to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM')";
const VOTED_TODAY =
  "to_char((voted_at::timestamp AT TIME ZONE 'Asia/Hong_Kong')::date, 'YYYY-MM-DD')";

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const b = await req.json();
    const actressId = String(b?.actress_id ?? '').trim();
    const action = String(b?.action ?? '').trim();
    const roundId = b?.round_id ? String(b.round_id).slice(0, 64) : null;
    if (!/^\d+$/.test(actressId) || !ACTIONS.has(action)) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }

    const sql = getSql();
    const ip = getClientIp(req);
    const exists = (await sql.query(`SELECT 1 FROM actresses WHERE id = $1 LIMIT 1`, [actressId])) as any[];
    if (exists.length === 0) return NextResponse.json({ error: '女優不存在' }, { status: 404 });

    const { today } = await getHkNow();
    const stats = await getTodayStats(player.identity_key, today);

    // Super Like 每日上限（伺服器端強制，唔信前端）
    if (action === 'super' && stats.superCount >= SUPER_DAILY_LIMIT) {
      return NextResponse.json(
        { error: '已達今日 Super Like 上限', code: 'super_limit' },
        { status: 409 }
      );
    }

    await sql.query(
      `INSERT INTO game_swipes (identity_key, actress_id, action, round_id, ip_address)
       VALUES ($1,$2,$3,$4,$5)`,
      [player.identity_key, actressId, action, roundId, ip]
    );

    if (action === 'skip') {
      return NextResponse.json({
        points_delta: 0, balance: await getBalance(player.identity_key),
        matched: false, following: false, vote_result: 'none',
      });
    }

    // 追蹤（like / super）——寫入現有 fan_subscriptions
    await sql.query(
      `INSERT INTO fan_subscriptions
         (actress_id, email, tg_handle, ig_handle, identity_key, channel_pref, region_pref, source, ip_address, status)
       VALUES ($1,$2,$3,$4,$5,$6,'hk','game',$7,'active')
       ON CONFLICT (actress_id, identity_key)
       DO UPDATE SET status = 'active', updated_at = now()`,
      [actressId, player.email, player.tg_handle, player.ig_handle, player.identity_key, player.channel_pref, ip]
    );

    // 積分
    let delta = 0;
    if (action === 'like') {
      delta = likePointsFor(stats.likePoints);
    } else if (action === 'super') {
      delta = SUPER_POINTS;
    }
    if (delta > 0) {
      await sql.query(
        `INSERT INTO game_point_ledger (identity_key, delta, reason, day_hk, ref)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [player.identity_key, delta, action, today, JSON.stringify({ actress_id: actressId })]
      );
    }

    // 投票（只 super；受現有每月/每日上限）
    let voteResult = 'none';
    if (action === 'super') {
      const voted = (await sql.query(
        `INSERT INTO votes (actress_id, ip_address, vote_month)
         SELECT $1, $2, ${HK_MONTH}
          WHERE (SELECT COUNT(*) FROM votes
                  WHERE ip_address = $2 AND ${VOTED_TODAY} = $3) < ${DAILY_VOTE_LIMIT}
            AND NOT EXISTS (SELECT 1 FROM votes
                  WHERE actress_id = $1 AND ip_address = $2 AND vote_month = ${HK_MONTH})
         RETURNING id`,
        [actressId, ip, today]
      )) as any[];
      voteResult = voted.length > 0 ? 'voted' : 'skipped';
    }

    // 配對
    let matched = false;
    if (isMatch(action as 'like' | 'super', Math.random())) {
      const ins = (await sql.query(
        `INSERT INTO game_matches (identity_key, actress_id, source)
         VALUES ($1,$2,$3)
         ON CONFLICT (identity_key, actress_id) DO NOTHING
         RETURNING id`,
        [player.identity_key, actressId, action]
      )) as any[];
      matched = ins.length > 0;
    }

    return NextResponse.json({
      points_delta: delta, balance: await getBalance(player.identity_key),
      matched, following: true, vote_result: voteResult,
    });
  } catch (e) {
    console.error('game swipe error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
