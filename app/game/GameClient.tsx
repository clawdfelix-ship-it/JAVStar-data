'use client';

import { useCallback, useEffect, useState } from 'react';
import SwipeDeck from '@/components/game/SwipeDeck';
import MatchOverlay from '@/components/game/MatchOverlay';
import SettleSheet from '@/components/game/SettleSheet';
import RewardList, { type Reward } from '@/components/game/RewardList';
import type { DeckCard, SwipeAction } from '@/components/game/types';

const TOKEN_KEY = 'javstar_game_token';
const ROUND = 12;

interface MatchedActress {
  actress_id: string;
  name_ja: string;
  name_cn: string | null;
  avatar_url: string | null;
}

interface GameClientProps {
  /** 預覽試玩模式：毋須 Telegram，直接用 demo 帳號玩（拍片／示範用）。 */
  preview?: boolean;
}

// 預覽用嘅 token 用獨立 key，唔好污染真實玩家嘅 token。
const PREVIEW_TOKEN_KEY = 'javstar_game_preview_token';

export default function GameClient({ preview = false }: GameClientProps) {
  const [token, setToken] = useState<string | null>(null);
  const [needsTelegram, setNeedsTelegram] = useState(false);
  const [ready, setReady] = useState(false);
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [roundEarned, setRoundEarned] = useState(0);
  const [balance, setBalance] = useState(0);
  const [streak, setStreak] = useState(0);
  const [superUsed, setSuperUsed] = useState(0);
  const [superLimit, setSuperLimit] = useState(3);
  const [matchCard, setMatchCard] = useState<DeckCard | null>(null);
  const [settled, setSettled] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showMatches, setShowMatches] = useState(false);
  const [matches, setMatches] = useState<MatchedActress[]>([]);

  // 預覽模式：唔載入 Telegram SDK，直接拎 demo token。
  // 正式模式：Telegram Mini App 用 initData 換 game_token；唔喺 Telegram 就擋住。
  useEffect(() => {
    let cancelled = false;

    // Telegram 客戶端唔會自動注入 window.Telegram，必須載入官方 script，
    // 否則 window.Telegram.WebApp 唔存在、initData 永遠係空，會一直卡喺「請經 Telegram 開啟」。
    function ensureTelegramSdk(): Promise<void> {
      return new Promise((resolve) => {
        if ((window as any)?.Telegram?.WebApp) return resolve();
        const prev = document.querySelector<HTMLScriptElement>('script[data-tg-webapp]');
        if (prev) {
          prev.addEventListener('load', () => resolve(), { once: true });
          prev.addEventListener('error', () => resolve(), { once: true });
          return;
        }
        const s = document.createElement('script');
        s.src = 'https://telegram.org/js/telegram-web-app.js';
        s.async = true;
        s.dataset.tgWebapp = '1';
        s.onload = () => resolve();
        s.onerror = () => resolve();
        document.head.appendChild(s);
      });
    }

    (async () => {
      if (preview) {
        try {
          // 重用之前嘅 preview token，冇就問 server 拎新嘅。
          const cached = localStorage.getItem(PREVIEW_TOKEN_KEY) || '';
          let tok = cached;
          if (!tok) {
            const r = await fetch('/api/game/preview-token');
            if (!r.ok) throw new Error('preview token failed');
            tok = (await r.json()).game_token;
            if (tok) localStorage.setItem(PREVIEW_TOKEN_KEY, tok);
          }
          if (!cancelled && tok) setToken(tok);
        } catch {
          /* ignore，下面 ready 會顯示 needsTelegram 頁兜底 */
        } finally {
          if (!cancelled) setReady(true);
        }
        return;
      }

      await ensureTelegramSdk();
      if (cancelled) return;
      const tg: any = (window as any)?.Telegram?.WebApp;
      const initData: string = tg?.initData || '';
      if (!initData) {
        setNeedsTelegram(true);
        setReady(true);
        return;
      }
      try { tg.ready?.(); tg.expand?.(); } catch { /* ignore */ }
      try {
        const r = await fetch('/api/telegram/auth', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ init_data: initData }),
        });
        if (!r.ok) throw new Error('auth failed');
        const j = await r.json();
        localStorage.setItem(TOKEN_KEY, j.game_token);
        setToken(j.game_token);
      } catch {
        setNeedsTelegram(true);
      } finally {
        setReady(true);
      }
    })();

    return () => { cancelled = true; };
  }, [preview]);

  const authHeaders = useCallback(
    () => ({ 'content-type': 'application/json', 'x-game-token': token || '' }),
    [token]
  );

  const loadMe = useCallback(async () => {
    if (!token) return;
    const r = await fetch('/api/game/me', { headers: { 'x-game-token': token } });
    if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); setToken(null); return; }
    if (!r.ok) return;
    const j = await r.json();
    setBalance(j.balance);
    setStreak(j.streak);
    setSuperUsed(j.today?.superUsed ?? 0);
    setSuperLimit(j.today?.superLimit ?? 3);
  }, [token]);

  const loadDeck = useCallback(async () => {
    if (!token) return;
    const r = await fetch(`/api/game/deck?size=${ROUND}`, { headers: { 'x-game-token': token } });
    if (!r.ok) return;
    const j = await r.json();
    setCards(j.data);
    setResolvedCount(0);
    setRoundEarned(0);
    setSettled(false);
  }, [token]);

  const loadRewards = useCallback(async () => {
    const r = await fetch('/api/game/rewards');
    if (r.ok) setRewards((await r.json()).data);
  }, []);

  const loadMatches = useCallback(async () => {
    if (!token) return;
    const r = await fetch('/api/game/matches', { headers: { 'x-game-token': token } });
    if (r.ok) setMatches((await r.json()).data);
  }, [token]);

  useEffect(() => { if (token) { loadMe(); loadDeck(); } }, [token, loadMe, loadDeck]);

  const onResolve = useCallback(
    async (card: DeckCard, action: SwipeAction) => {
      try {
        const r = await fetch('/api/game/swipe', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ actress_id: card.id, action, round_id: 'client' }),
        });
        if (r.ok) {
          const j = await r.json();
          setRoundEarned((v) => v + (j.points_delta || 0));
          setBalance(j.balance);
          if (action === 'super') setSuperUsed((v) => v + 1);
          if (j.matched) setMatchCard(card);
        } else {
          const j = await r.json().catch(() => ({}));
          if (j.error) alert(j.error);
          if (action === 'super') loadMe();
        }
      } catch {
        // 網絡異常：吞掉，下面仍要計已解決張數，避免卡池與結算計數錯位
      } finally {
        // 卡片已由 SwipeDeck 消耗，無論成功與否都要計數，否則清完 12 張都唔會結算
        setResolvedCount((c) => {
          const next = c + 1;
          if (next >= cards.length) setSettled(true);
          return next;
        });
      }
    },
    [authHeaders, cards.length, loadMe]
  );

  async function redeem(reward: Reward) {
    setBusyId(reward.id);
    try {
      const r = await fetch('/api/game/redeem', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ prize_key: reward.id }),
      });
      const j = await r.json();
      if (!r.ok) { alert(j.error || '兌換失敗'); return; }
      alert(`兌換成功！${j.label || '獎品已入「🎁 福利背包」'} 🎉`);
      loadMe(); loadRewards();
    } finally {
      setBusyId(null);
    }
  }

  // 未 ready 之前（載入 Telegram SDK、換 token）唔好一片空白，畀個載入中提示。
  if (!ready) {
    return (
      <main className="p-6 max-w-md mx-auto text-center">
        <p className="text-3xl mb-3">💘</p>
        <p className="text-sm text-text-secondary mt-2">載入中…</p>
      </main>
    );
  }

  if (needsTelegram || !token) {
    // 預覽模式拎唔到 token：唔好叫人開 Telegram，直接提示。
    if (preview) {
      return (
        <main className="p-6 max-w-md mx-auto text-center">
          <p className="text-3xl mb-3">💘</p>
          <h1 className="text-lg font-bold text-text-primary">女優配對小遊戲 · 預覽</h1>
          <p className="text-sm text-text-secondary mt-2">預覽帳號暫時未能載入，請刷新頁面重試。</p>
          <button
            onClick={() => location.reload()}
            className="mt-6 inline-block rounded-xl bg-[#229ED9] px-6 py-3 text-sm font-bold text-white active:opacity-90"
          >
            🔄 重新載入
          </button>
        </main>
      );
    }
    return (
      <main className="p-6 max-w-md mx-auto text-center">
        <p className="text-3xl mb-3">💘</p>
        <h1 className="text-lg font-bold text-text-primary">女優配對小遊戲</h1>
        <p className="text-sm text-text-secondary mt-2">
          請經 Telegram bot 嘅「💘 女優配對」開啟，就可以直接玩同儲分。
        </p>
        <a
          href="https://t.me/javstarmeet_vvip_bot"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-block rounded-xl bg-[#229ED9] px-6 py-3 text-sm font-bold text-white active:opacity-90"
        >
          ✈️ 開啟 Telegram Bot
        </a>
        <p className="mt-6 text-xs text-text-secondary">此遊戲由 Javstarmeet 贊助</p>
      </main>
    );
  }

  return (
    <main className="p-4 max-w-md mx-auto pb-28">
      {preview && (
        <div className="mb-3 rounded-xl bg-amber-100 text-amber-900 px-3 py-2 text-center text-xs font-bold">
          🎬 預覽試玩模式（示範用，積分唔會計入真實帳號）
        </div>
      )}
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold text-text-primary">女優配對</h1>
        <div className="text-sm text-text-secondary">
          積分 <b className="text-[rgb(var(--color-wine))]">{balance}</b> ・ 連續 {streak} 日 ・
          <span className="ml-1">★ {Math.max(0, superLimit - superUsed)}/{superLimit}</span>
        </div>
      </div>

      <SwipeDeck cards={cards} onResolve={onResolve} superLeft={Math.max(0, superLimit - superUsed)} />

      <div className="mt-28 flex items-center justify-center gap-6 text-center">
        <button onClick={() => { const next = !showRewards; setShowRewards(next); if (next) loadRewards(); }} className="text-sm text-[rgb(var(--color-wine))] underline">
          {showRewards ? '收起獎品' : '睇獎品／兌換 →'}
        </button>
        <button onClick={() => { const next = !showMatches; setShowMatches(next); if (next) loadMatches(); }} className="text-sm text-[rgb(var(--color-wine))] underline">
          {showMatches ? '收起配對' : '我的配對 →'}
        </button>
      </div>

      {showRewards && (
        <div className="mt-4">
          {rewards.length ? (
            <RewardList rewards={rewards} balance={balance} onRedeem={redeem} busyId={busyId} />
          ) : (
            <p className="text-sm text-text-secondary">暫無獎品。</p>
          )}
        </div>
      )}

      {showMatches && (
        <div className="mt-4">
          {matches.length ? (
            <ul className="space-y-2">
              {matches.map((m) => (
                <li key={m.actress_id} className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-full overflow-hidden bg-[rgb(var(--color-sakura-gray))] shrink-0">
                    {m.avatar_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.avatar_url} alt={m.name_ja} className="w-full h-full object-cover" />
                    )}
                  </span>
                  <span className="text-sm text-text-primary">
                    {m.name_ja}{m.name_cn ? `（${m.name_cn}）` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-secondary">暫無配對。</p>
          )}
        </div>
      )}

      {matchCard && <MatchOverlay card={matchCard} onClose={() => setMatchCard(null)} />}
      {settled && (
        <SettleSheet
          earned={roundEarned} balance={balance} streak={streak}
          onAgain={() => loadDeck()}
          onClose={() => { setSettled(false); setShowRewards(true); loadRewards(); }}
        />
      )}
    </main>
  );
}
