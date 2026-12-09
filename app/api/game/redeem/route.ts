import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensureGameTables, ensurePlayer, getHkNow } from '@/lib/game/db';
import { REDEEM_DAILY_LIMIT } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const b = await req.json();
    const rewardId = parseInt(String(b?.reward_id ?? ''));
    if (!Number.isFinite(rewardId) || rewardId <= 0) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }
    const sql = getSql();
    const { today } = await getHkNow();

    // 單句 CTE：條件全部 gate 喺 code 子查詢，避免「抽咗碼但扣唔到分」嘅不一致。
    // Neon HTTP driver 無互動 transaction，呢個 pattern 係原子嘅。
    const rows = (await sql.query(
      `WITH me AS (
         SELECT COALESCE(SUM(delta), 0) AS bal
           FROM game_point_ledger WHERE identity_key = $1
       ),
       rw AS (
         SELECT id, cost_points FROM rewards WHERE id = $2 AND active = true
       ),
       today_redeem AS (
         SELECT COUNT(*) AS c FROM game_redemptions
          WHERE identity_key = $1
            AND (created_at AT TIME ZONE 'Asia/Hong_Kong')::date = $3::date
       ),
       code AS (
         SELECT id, code FROM reward_codes
          WHERE reward_id = $2 AND status = 'available'
            AND (SELECT bal FROM me) >= (SELECT cost_points FROM rw)
            AND (SELECT c FROM today_redeem) < $4
          ORDER BY id ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
       ),
       claim AS (
         UPDATE reward_codes
            SET status = 'issued', assigned_identity = $1, assigned_at = now()
          WHERE id IN (SELECT id FROM code)
          RETURNING id, code
       ),
       deduct AS (
         INSERT INTO game_point_ledger (identity_key, delta, reason, day_hk, ref)
         SELECT $1, -(SELECT cost_points FROM rw), 'redeem', $3::date,
                jsonb_build_object('reward_id', $2, 'code_id', claim.id)
           FROM claim
         RETURNING id
       ),
       red AS (
         INSERT INTO game_redemptions (identity_key, reward_id, code_id, cost_points)
         SELECT $1, $2, claim.id, (SELECT cost_points FROM rw)
           FROM claim
         RETURNING id
       )
       SELECT claim.code AS code, (SELECT cost_points FROM rw) AS cost_points
         FROM claim`,
      [player.identity_key, rewardId, today, REDEEM_DAILY_LIMIT]
    )) as any[];

    if (rows.length === 0) {
      // 分辨失敗原因（只為俾訊息用，非原子讀）
      const info = (await sql.query(
        `SELECT
           (SELECT COALESCE(SUM(delta),0)::int FROM game_point_ledger WHERE identity_key=$1) AS bal,
           (SELECT cost_points FROM rewards WHERE id=$2 AND active=true) AS cost,
           (SELECT COUNT(*)::int FROM game_redemptions
             WHERE identity_key=$1 AND (created_at AT TIME ZONE 'Asia/Hong_Kong')::date = $3::date) AS today_cnt,
           (SELECT COUNT(*)::int FROM reward_codes WHERE reward_id=$2 AND status='available') AS codes_left`,
        [player.identity_key, rewardId, today]
      )) as any[];
      const i = info[0];
      if (i.cost == null) return NextResponse.json({ error: '獎品唔存在' }, { status: 404 });
      if (i.today_cnt >= REDEEM_DAILY_LIMIT) {
        return NextResponse.json({ error: '今日已兌換過一次，聽日再嚟', limit: true }, { status: 409 });
      }
      if (i.codes_left === 0) return NextResponse.json({ error: '暫時兌完，稍後再試' }, { status: 409 });
      return NextResponse.json({ error: '積分唔夠', balance: i.bal, cost: i.cost }, { status: 409 });
    }

    return NextResponse.json({
      success: true, code: rows[0].code, cost_points: rows[0].cost_points,
    });
  } catch (e) {
    console.error('game redeem error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
