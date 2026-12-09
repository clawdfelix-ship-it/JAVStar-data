import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { ensureGameTables, ensurePlayer, getHkNow } from '@/lib/game/db';
import { likePointsFor, isMatch } from '@/lib/game/points';
import { SUPER_POINTS, SUPER_DAILY_LIMIT } from '@/lib/game/config';
import { walletMe, walletCredit, walletNotify } from '@/lib/vvipBridge';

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
    if (!player.tg_user_id) return NextResponse.json({ error: 'need_telegram' }, { status: 403 });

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

    // 統一錢包（bot 做真帳）：先讀今日狀態，用嚟計 Like 封頂同 Super 上限；順便拎餘額。
    const wallet = await walletMe(player.tg_user_id);
    if (wallet.degraded) {
      return NextResponse.json({ error: '錢包暫時離線，請稍後再試' }, { status: 503 });
    }

    // Super Like 每日上限（伺服器端強制，唔信前端）
    if (action === 'super' && wallet.today.superUsed >= SUPER_DAILY_LIMIT) {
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
        points_delta: 0, balance: wallet.balance,
        matched: false, following: false, vote_result: 'none',
      });
    }

    // 追蹤（like / super）——寫入現有 fan_subscriptions。
    // identity_key 統一用 tgchat:<tg_user_id>（private chat 嘅 chat_id == user_id），
    // 同網站「一鍵 Telegram 訂閱」一致，亦係港台場通知管道（notify-create 揾 tgchat:%）識嘅 key。
    const followKey = 'tgchat:' + player.tg_user_id;
    await sql.query(
      `INSERT INTO fan_subscriptions
         (actress_id, email, tg_handle, ig_handle, identity_key, channel_pref, region_pref, source, ip_address, status)
       VALUES ($1,$2,$3,$4,$5,'tg','hk','game',$6,'active')
       ON CONFLICT (actress_id, identity_key)
       DO UPDATE SET status = 'active', channel_pref = 'tg', updated_at = now()`,
      [actressId, player.email, player.tg_handle, player.ig_handle, followKey, ip]
    );

    // 積分：交由 bot 統一記帳（like 受每日封頂；super 定額）
    let delta = 0;
    if (action === 'like') {
      delta = likePointsFor(wallet.today.likePoints);
    } else if (action === 'super') {
      delta = SUPER_POINTS;
    }
    let balance = wallet.balance;
    if (delta > 0) {
      const after = await walletCredit(player.tg_user_id, delta, action, JSON.stringify({ actress_id: actressId }));
      if (after) balance = after.balance;
    }

    // 投票（只 super；受現有每月/每日上限）
    const { today } = await getHkNow();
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

    // 配對成功 → 經 bridge 入 bot outbox，由 bot 定時私訊推播
    if (matched) {
      const nm = (await sql.query(`SELECT name_ja FROM actresses WHERE id = $1 LIMIT 1`, [actressId])) as any[];
      const name = nm[0]?.name_ja || '女優';
      await walletNotify(
        player.tg_user_id,
        `💘 配對成功！你同「${name}」互相心動咗～\n入去「💘 女優配對」睇吓你嘅配對啦！`
      );
    }

    return NextResponse.json({
      points_delta: delta, balance,
      matched, following: true, vote_result: voteResult,
    });
  } catch (e) {
    console.error('game swipe error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
