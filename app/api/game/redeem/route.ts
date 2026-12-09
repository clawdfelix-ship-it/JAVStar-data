import { NextRequest, NextResponse } from 'next/server';
import { ensurePlayer } from '@/lib/game/db';
import { walletRedeem } from '@/lib/vvipBridge';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });
    if (!player.tg_user_id) return NextResponse.json({ error: 'need_telegram' }, { status: 403 });

    const b = await req.json().catch(() => ({}));
    const prizeKey = String(b?.prize_key ?? '').trim();
    if (!prizeKey) return NextResponse.json({ error: '參數錯誤' }, { status: 400 });

    // 兌換同樣交由 bot 做（原子條件扣分 + 入「🎁 福利背包」，同 bot 共用一本帳）。
    const r = await walletRedeem(player.tg_user_id, prizeKey);
    if (r.ok) {
      return NextResponse.json({
        success: true, label: r.label, asset_type: r.asset_type, balance: r.balance,
      });
    }
    if (r.reason === 'unknown') return NextResponse.json({ error: '獎品唔存在' }, { status: 404 });
    if (r.reason === 'unavailable') {
      return NextResponse.json({ error: '錢包暫時離線，請稍後再試' }, { status: 503 });
    }
    return NextResponse.json(
      { error: '積分唔夠', balance: r.balance, cost: r.cost_points },
      { status: 409 }
    );
  } catch (e) {
    console.error('game redeem error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
