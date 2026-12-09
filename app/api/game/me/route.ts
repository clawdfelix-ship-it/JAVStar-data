import { NextRequest, NextResponse } from 'next/server';
import {
  ensurePlayer, getBalance, getHkNow, getTodayStats, getPlayedDays,
} from '@/lib/game/db';
import { computeStreak } from '@/lib/game/points';
import {
  LIKE_POINTS, SUPER_POINTS, LIKE_POINTS_DAILY_CAP, SUPER_DAILY_LIMIT, REDEEM_DAILY_LIMIT,
} from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const [balance, hk, days] = await Promise.all([
      getBalance(player.identity_key),
      getHkNow(),
      getPlayedDays(player.identity_key),
    ]);
    const stats = await getTodayStats(player.identity_key, hk.today);
    const streak = computeStreak(days, hk.today);

    return NextResponse.json({
      balance,
      today: {
        earned: stats.earned,
        likePoints: stats.likePoints,
        likeCap: LIKE_POINTS_DAILY_CAP,
        superUsed: stats.superCount,
        superLimit: SUPER_DAILY_LIMIT,
      },
      streak,
      config: { likePoints: LIKE_POINTS, superPoints: SUPER_POINTS, redeemDailyLimit: REDEEM_DAILY_LIMIT },
    });
  } catch (e) {
    console.error('game me error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
