'use client';

import { useCallback, useEffect, useState } from 'react';
import SwipeDeck from '@/components/game/SwipeDeck';
import RegisterModal from '@/components/game/RegisterModal';
import MatchOverlay from '@/components/game/MatchOverlay';
import SettleSheet from '@/components/game/SettleSheet';
import RewardList, { type Reward } from '@/components/game/RewardList';
import type { DeckCard, SwipeAction } from '@/components/game/types';

const TOKEN_KEY = 'javstar_game_token';
const ROUND = 12;

export default function GameClient() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [roundEarned, setRoundEarned] = useState(0);
  const [balance, setBalance] = useState(0);
  const [streak, setStreak] = useState(0);
  const [matchCard, setMatchCard] = useState<DeckCard | null>(null);
  const [settled, setSettled] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  // 讀 token
  useEffect(() => {
    setToken(localStorage.getItem(TOKEN_KEY));
    setReady(true);
  }, []);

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
          if (j.matched) setMatchCard(card);
        } else {
          const j = await r.json().catch(() => ({}));
          if (j.error) alert(j.error);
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
    [authHeaders, cards.length]
  );

  async function redeem(reward: Reward) {
    setBusyId(reward.id);
    try {
      const r = await fetch('/api/game/redeem', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ reward_id: reward.id }),
      });
      const j = await r.json();
      if (!r.ok) { alert(j.error || '兌換失敗'); return; }
      alert(`兌換成功！優惠碼：${j.code}`);
      loadMe(); loadRewards();
    } finally {
      setBusyId(null);
    }
  }

  if (!ready) return null;

  if (!token) {
    return (
      <main className="p-4 max-w-md mx-auto">
        <RegisterModal onDone={(t) => { localStorage.setItem(TOKEN_KEY, t); setToken(t); }} />
      </main>
    );
  }

  return (
    <main className="p-4 max-w-md mx-auto pb-28">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold text-text-primary">女優配對</h1>
        <div className="text-sm text-text-secondary">積分 <b className="text-[rgb(var(--color-wine))]">{balance}</b> ・ 連續 {streak} 日</div>
      </div>

      <SwipeDeck cards={cards} onResolve={onResolve} />

      <div className="mt-28 text-center">
        <button onClick={() => { const next = !showRewards; setShowRewards(next); if (next) loadRewards(); }} className="text-sm text-[rgb(var(--color-wine))] underline">
          {showRewards ? '收起獎品' : '睇獎品／兌換 →'}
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
