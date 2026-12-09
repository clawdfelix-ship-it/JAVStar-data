import { NextRequest, NextResponse } from 'next/server';
import { ensurePlayer, getHkNow } from '@/lib/game/db';
import { computeStreak } from '@/lib/game/points';
import { walletMe } from '@/lib/vvipBridge';
import {
  LIKE_POINTS, SUPER_POINTS, LIKE_POINTS_DAILY_CAP, SUPER_DAILY_LIMIT, REDEEM_DAILY_LIMIT,
} from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });
    if (!player.tg_user_id) return NextResponse.json({ error: 'need_telegram' }, { status: 403 });

    // 統一錢包：餘額 / 今日 / 活躍日 全部由 bot（NAS bridge）做真帳。
    const [wallet, hk] = await Promise.all([walletMe(player.tg_user_id), getHkNow()]);
    const streak = computeStreak(wallet.days, hk.today);

    return NextResponse.json({
      balance: wallet.balance,
      streak,
      today: {
        earned: wallet.today.earned,
        likePoints: wallet.today.likePoints,
        likeCap: LIKE_POINTS_DAILY_CAP,
        superUsed: wallet.today.superUsed,
        superLimit: SUPER_DAILY_LIMIT,
      },
      config: { likePoints: LIKE_POINTS, superPoints: SUPER_POINTS, redeemDailyLimit: REDEEM_DAILY_LIMIT },
      degraded: wallet.degraded ?? false,
    });
  } catch (e) {
    console.error('game me error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
