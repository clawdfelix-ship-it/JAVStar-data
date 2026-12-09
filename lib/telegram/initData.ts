import { createHmac, timingSafeEqual } from 'node:crypto';

// Telegram Mini App initData 驗證。
// 參考：https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
//   data_check_string = 所有欄位（除咗 hash）按 key 排序，格式 `key=value`，用 '\n' 串埋
//   secret = HMAC_SHA256(key='WebAppData', msg=bot_token)
//   hash   = HMAC_SHA256(key=secret, msg=data_check_string) 嘅 hex
// 注意：signature 欄位（Ed25519 第三方驗證用）仍然要計入 data_check_string，只剔除 hash。

export interface TgInitUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface InitDataResult {
  ok: boolean;
  user?: TgInitUser;
  error?: 'empty' | 'no_token' | 'no_hash' | 'bad_hash' | 'expired' | 'no_user';
}

const DEFAULT_MAX_AGE_SEC = 60 * 60 * 24; // 24 小時

/**
 * 驗證 Telegram.WebApp.initData。成功回 { ok:true, user }。
 * opts 可注入 nowSec / maxAgeSec 方便測試；maxAgeSec <= 0 代表唔檢查時效。
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  opts: { maxAgeSec?: number; nowSec?: number } = {}
): InitDataResult {
  if (!initData) return { ok: false, error: 'empty' };
  if (!botToken) return { ok: false, error: 'no_token' };

  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  if (!hash) return { ok: false, error: 'no_hash' };
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computed = createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, error: 'bad_hash' };

  const maxAgeSec = opts.maxAgeSec ?? DEFAULT_MAX_AGE_SEC;
  if (maxAgeSec > 0) {
    const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
    const authDate = Number(params.get('auth_date') || 0);
    if (!authDate || nowSec - authDate > maxAgeSec) return { ok: false, error: 'expired' };
  }

  let user: TgInitUser | undefined;
  const rawUser = params.get('user');
  if (rawUser) {
    try {
      user = JSON.parse(rawUser) as TgInitUser;
    } catch {
      /* 冇 user 或壞 JSON → 下面當 no_user */
    }
  }
  if (!user || !Number.isFinite(user.id)) return { ok: false, error: 'no_user' };

  return { ok: true, user };
}
