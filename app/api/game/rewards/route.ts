import { NextResponse } from 'next/server';
import { walletRewards } from '@/lib/vvipBridge';

export const dynamic = 'force-dynamic';

// 獎品目錄統一由 bot 出（同一張 REDEEM_TABLE，同「🎮 小遊戲」一致）。
// id 係字串 key（例：merch10 / ticket / coupon），兌換時原樣回傳。
export async function GET() {
  try {
    const data = await walletRewards();
    return NextResponse.json({ data });
  } catch (e) {
    console.error('game rewards error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
