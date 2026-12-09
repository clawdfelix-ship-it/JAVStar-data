// 女優配對小遊戲：「統一錢包」經 Tailscale bridge 讀寫 VVIP bot（NAS）嘅 SQLite。
//
// bot（vvip-bot-deploy）擁有唯一真帳；bridge.py 以 Bearer 認證將錢包 API 暴露
// 出嚟（同 /lookup、/membership/* 同一條 Funnel）。身份鍵 = Telegram user_id。
// 積分帳本、獎品目錄、兌換邏輯全部都係 bot 側「🎮 小遊戲」同一套，唔會兩本帳。
//
// 讀寫全部 fail-soft：未設定 / 連唔到 → 回 null 或 []，令前端降級而唔係 500。
// （唯一例外：redeem 要話俾前端知成功定失敗，所以會回 ok:false。）

const DEFAULT_TIMEOUT_MS = 8000;

export interface WalletToday {
  earned: number;
  likePoints: number;
  superUsed: number;
}

export interface WalletMe {
  balance: number;
  streak: number;
  today: WalletToday;
  days: string[];
  /** bridge 未設定 / 連唔到時為 true，前端可據此提示「錢包暫時離線」。 */
  degraded?: boolean;
}

export interface WalletReward {
  id: string;
  title: string;
  description: string | null;
  cost_points: number;
  codes_left: number;
}

export interface RedeemResult {
  ok: boolean;
  /** unknown（獎品唔存在）/ insufficient（積分唔夠）/ unavailable（bridge 未設定或連唔到）。 */
  reason?: string;
  balance?: number;
  cost_points?: number | null;
  asset_type?: string;
  label?: string;
}

export function bridgeBase(): string | null {
  const url = process.env.VVIP_BRIDGE_URL?.trim();
  if (!url) return null;
  return url.replace(/\/+$/, '');
}

/** 帶 Bearer token + 硬性 timeout。傳輸失敗 / 非 2xx 會 throw，由上層決定點降級。 */
async function bridgeFetch(
  path: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const base = bridgeBase();
  if (!base) throw new Error('VVIP_BRIDGE_URL 未設定');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${base}${path}`, {
      ...init,
      cache: 'no-store',
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${process.env.VVIP_BRIDGE_TOKEN ?? ''}`,
        ...(init.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function offlineMe(): WalletMe {
  return { balance: 0, streak: 0, today: { earned: 0, likePoints: 0, superUsed: 0 }, days: [], degraded: true };
}

function shapeMe(j: any): WalletMe {
  return {
    balance: Number(j?.balance ?? 0),
    streak: Number(j?.streak ?? 0),
    today: {
      earned: Number(j?.today?.earned ?? 0),
      likePoints: Number(j?.today?.likePoints ?? 0),
      superUsed: Number(j?.today?.superUsed ?? 0),
    },
    days: Array.isArray(j?.days) ? j.days.map((d: unknown) => String(d)) : [],
  };
}

/** GET /wallet/me?user_id= —— 讀統一錢包餘額 / 今日 / 連續日數。失敗回 degraded 空錢包。 */
export async function walletMe(userId: number): Promise<WalletMe> {
  if (!bridgeBase() || !Number.isFinite(userId)) return offlineMe();
  try {
    const res = await bridgeFetch(`/wallet/me?user_id=${encodeURIComponent(String(userId))}`, {
      method: 'GET',
    });
    if (!res.ok) {
      console.error('[vvipBridge] wallet me HTTP', res.status);
      return offlineMe();
    }
    return shapeMe(await res.json());
  } catch (e) {
    console.error('[vvipBridge] wallet me failed:', (e as Error).message);
    return offlineMe();
  }
}

/** POST /wallet/credit —— 加分（或負分減分），原子記帳。失敗回 null。 */
export async function walletCredit(
  userId: number,
  delta: number,
  reason: string,
  ref?: string
): Promise<WalletMe | null> {
  if (!bridgeBase() || !Number.isFinite(userId) || !Number.isFinite(delta)) return null;
  try {
    const res = await bridgeFetch('/wallet/credit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, delta, reason, ref: ref ?? '' }),
    });
    if (!res.ok) {
      console.error('[vvipBridge] wallet credit HTTP', res.status);
      return null;
    }
    return shapeMe(await res.json());
  } catch (e) {
    console.error('[vvipBridge] wallet credit failed:', (e as Error).message);
    return null;
  }
}

/** GET /wallet/rewards —— bot 嘅獎品目錄（同「🎮 小遊戲」同一張表）。失敗回 []。 */
export async function walletRewards(): Promise<WalletReward[]> {
  if (!bridgeBase()) return [];
  try {
    const res = await bridgeFetch('/wallet/rewards', { method: 'GET' });
    if (!res.ok) {
      console.error('[vvipBridge] wallet rewards HTTP', res.status);
      return [];
    }
    const j = (await res.json()) as { data?: any[] };
    return (j.data ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      description: r.description ?? null,
      cost_points: Number(r.cost_points ?? 0),
      codes_left: Number(r.codes_left ?? 0),
    }));
  } catch (e) {
    console.error('[vvipBridge] wallet rewards failed:', (e as Error).message);
    return [];
  }
}

/**
 * POST /wallet/redeem —— 原子條件扣分 + 入福利背包（bot GameStore.redeem）。
 * 200 ok；404 unknown；409 insufficient / unavailable。連唔到 → ok:false, reason:'unavailable'。
 */
export async function walletRedeem(userId: number, prizeKey: string): Promise<RedeemResult> {
  if (!bridgeBase() || !Number.isFinite(userId) || !prizeKey) {
    return { ok: false, reason: 'unavailable' };
  }
  try {
    const res = await bridgeFetch('/wallet/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, prize_key: prizeKey }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j?.ok) {
      return {
        ok: true,
        asset_type: j.asset_type,
        label: j.label,
        balance: Number(j.balance ?? 0),
      };
    }
    return {
      ok: false,
      reason: j?.reason || (res.status === 404 ? 'unknown' : 'insufficient'),
      balance: j?.balance != null ? Number(j.balance) : undefined,
      cost_points: j?.cost_points != null ? Number(j.cost_points) : null,
    };
  } catch (e) {
    console.error('[vvipBridge] wallet redeem failed:', (e as Error).message);
    return { ok: false, reason: 'unavailable' };
  }
}

/** POST /wallet/notify —— 寫一筆通知入 outbox，由 bot 定時私訊。失敗回 false。 */
export async function walletNotify(userId: number, text: string): Promise<boolean> {
  if (!bridgeBase() || !Number.isFinite(userId) || !text) return false;
  try {
    const res = await bridgeFetch('/wallet/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, text }),
    });
    return res.ok;
  } catch (e) {
    console.error('[vvipBridge] wallet notify failed:', (e as Error).message);
    return false;
  }
}

/** 診斷：bridge 有冇設定 / 通唔通（throw 令 caller 見到真錯誤，好似 probeVvip）。 */
export async function probeWallet(): Promise<{ configured: boolean }> {
  if (!bridgeBase()) return { configured: false };
  const res = await bridgeFetch('/wallet/rewards', { method: 'GET' });
  if (!res.ok) throw new Error(`bridge wallet HTTP ${res.status}`);
  return { configured: true };
}
