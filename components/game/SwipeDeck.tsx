'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import GameCard from './GameCard';
import type { DeckCard, SwipeAction } from './types';

const THRESHOLD = 110; // px：超過就當滑咗
const FLY_OUT = 640; // px：卡片飛出畫面嘅距離
const EXIT_MS = 380; // 滑走／淡化動效時長（慢啲，令淡化睇得出）

export default function SwipeDeck({
  cards,
  onResolve,
  superLeft,
}: {
  cards: DeckCard[];
  onResolve: (card: DeckCard, action: SwipeAction) => void;
  superLeft?: number;
}) {
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<SwipeAction | null>(null);
  const dragging = useRef(false);
  const startX = useRef(0);
  const superDisabled = superLeft !== undefined && superLeft <= 0;

  // 換新卡池（例如「下一輪」）時重設位置，否則 index 會指向舊卡池外而變空白。
  useEffect(() => {
    setIndex(0);
    setDx(0);
    setLeaving(null);
  }, [cards]);

  const commit = useCallback(
    (action: SwipeAction) => {
      const card = cards[index];
      if (!card) return;
      if (action === 'super' && superDisabled) return;
      if (leaving) return; // 動效進行中，避免連點
      setLeaving(action);
      setDx(0);
      onResolve(card, action);
      // 等飛出動效播完先推進下一張
      window.setTimeout(() => {
        setIndex((i) => i + 1);
        setLeaving(null);
      }, EXIT_MS);
    },
    [cards, index, onResolve, superDisabled, leaving]
  );

  const onDown = (e: React.PointerEvent) => {
    if (leaving) return;
    dragging.current = true;
    startX.current = e.clientX;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    setDx(e.clientX - startX.current);
  };
  const onUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (dx > THRESHOLD) commit('like');
    else if (dx < -THRESHOLD) commit('skip');
    else setDx(0);
  };

  const top = cards[index];
  const next = cards[index + 1];

  // 依狀態計出卡片 transform / opacity：拖曳中即時跟手，放開或撳掣就飛出。
  let topTransform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
  let topOpacity = 1;
  if (leaving === 'skip') {
    topTransform = `translateX(${-FLY_OUT}px) rotate(-24deg)`;
    topOpacity = 0;
  } else if (leaving === 'like') {
    topTransform = `translateX(${FLY_OUT}px) rotate(24deg)`;
    topOpacity = 0;
  } else if (leaving === 'super') {
    topTransform = 'translateY(-56px) scale(1.08)';
    topOpacity = 0;
  }
  const topTransition =
    dragging.current && !leaving
      ? 'none'
      : `transform ${EXIT_MS}ms ease, opacity ${EXIT_MS}ms ease-in`;

  // 拖曳印章：向右拉得越遠 LIKE 越實，向左拉得越遠 NOPE 越實。
  const likeStamp = Math.min(1, Math.max(0, dx / THRESHOLD));
  const nopeStamp = Math.min(1, Math.max(0, -dx / THRESHOLD));

  return (
    <div className="relative w-full max-w-sm mx-auto aspect-[3/4.6]">
      {next && (
        // 後卡固定原位、唔縮放唔位移；只係淡入：拖得越開越實，滑走時淡到全實。
        // key 用卡片 id：換卡時重新掛載，避免 React 重用節點而播返位移動畫。
        <div
          key={next.id}
          className="absolute inset-0"
          style={{
            opacity: leaving ? 1 : Math.min(1, Math.abs(dx) / THRESHOLD),
            transition: leaving ? `opacity ${EXIT_MS}ms ease` : 'none',
          }}
        >
          <GameCard card={next} />
        </div>
      )}
      {top && (
        <div
          key={top.id}
          className="absolute inset-0 touch-none select-none will-change-transform"
          style={{ transform: topTransform, opacity: topOpacity, transition: topTransition }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <GameCard card={top} />
          {/* 拖曳印章：向右拉出 LIKE，向左拉出 NOPE */}
          <span
            className="pointer-events-none absolute top-6 left-6 -rotate-12 rounded-xl border-4 border-[rgb(var(--color-wine))] px-3 py-1 text-2xl font-extrabold tracking-wider text-[rgb(var(--color-wine))]"
            style={{ opacity: likeStamp }}
          >
            LIKE
          </span>
          <span
            className="pointer-events-none absolute top-6 right-6 rotate-12 rounded-xl border-4 border-[rgb(var(--color-umenezumi))] px-3 py-1 text-2xl font-extrabold tracking-wider text-[rgb(var(--color-umenezumi))]"
            style={{ opacity: nopeStamp }}
          >
            NOPE
          </span>
        </div>
      )}

      <div className="absolute -bottom-20 inset-x-0 flex items-center justify-center gap-6">
        <button
          aria-label="skip"
          onClick={() => commit('skip')}
          disabled={!!leaving}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-text-secondary active:scale-95 disabled:opacity-60"
        >
          ✕
        </button>
        <button
          aria-label="super like"
          onClick={() => commit('super')}
          disabled={superDisabled || !!leaving}
          className={`relative w-16 h-16 rounded-full shadow-lg text-2xl text-white active:scale-95 ${superDisabled ? 'bg-[rgba(var(--color-wine),0.4)] cursor-not-allowed' : 'bg-[rgb(var(--color-wine))]'}`}
        >
          ★
          {superLeft !== undefined && (
            <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-white border border-border text-[11px] leading-5 text-[rgb(var(--color-wine))] font-bold">
              {superLeft}
            </span>
          )}
        </button>
        <button
          aria-label="like"
          onClick={() => commit('like')}
          disabled={!!leaving}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-[rgb(var(--color-wine))] active:scale-95 disabled:opacity-60"
        >
          ♥
        </button>
      </div>
    </div>
  );
}
