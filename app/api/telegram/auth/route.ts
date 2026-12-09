import { NextRequest, NextResponse } from 'next/server';
import { ensureTgPlayer } from '@/lib/game/db';
import { verifyInitData } from '@/lib/telegram/initData';

export const dynamic = 'force-dynamic';

// Telegram Mini App 登入：驗 initData（HMAC）→ 以 Telegram user_id 做身份攞 / 開 game_token。
// 前端拎到 game_token 之後，就同平時一樣帶 x-game-token 打 /api/game/*。
export async function POST(req: NextRequest) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    if (!botToken) {
      console.error('TELEGRAM_BOT_TOKEN 未設定，無法驗證 initData');
      return NextResponse.json({ error: 'server_not_configured' }, { status: 500 });
    }

    const b = await req.json().catch(() => ({}));
    const initData = String(b?.init_data ?? '');
    const v = verifyInitData(initData, botToken);
    if (!v.ok || !v.user) {
      return NextResponse.json({ error: 'init_data_invalid', reason: v.error }, { status: 401 });
    }

    const player = await ensureTgPlayer(v.user.id, v.user.username || null);
    return NextResponse.json({ game_token: player.game_token });
  } catch (e) {
    console.error('telegram auth error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
