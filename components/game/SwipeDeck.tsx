'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import GameCard from './GameCard';
import type { DeckCard, SwipeAction } from './types';

const THRESHOLD = 110; // px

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
  const dragging = useRef(false);
  const startX = useRef(0);
  const superDisabled = superLeft !== undefined && superLeft <= 0;

  // 換新卡池（例如「再玩一輪」）時重設位置，否則 index 會指向舊卡池外而變空白。
  useEffect(() => {
    setIndex(0);
    setDx(0);
  }, [cards]);

  const commit = useCallback(
    (action: SwipeAction) => {
      const card = cards[index];
      if (!card) return;
      if (action === 'super' && superDisabled) return;
      setDx(0);
      onResolve(card, action);
      setIndex((i) => i + 1);
    },
    [cards, index, onResolve, superDisabled]
  );

  const onDown = (e: React.PointerEvent) => {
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

  return (
    <div className="relative w-full max-w-sm mx-auto aspect-[3/4.6]">
      {next && (
        <div className="absolute inset-0 scale-[0.96] translate-y-2">
          <GameCard card={next} />
        </div>
      )}
      {top && (
        <div
          className="absolute inset-0 touch-none select-none"
          style={{ transform: `translateX(${dx}px) rotate(${dx / 22}deg)`, transition: dragging.current ? 'none' : 'transform .2s ease' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <GameCard card={top} />
        </div>
      )}

      <div className="absolute -bottom-20 inset-x-0 flex items-center justify-center gap-6">
        <button
          aria-label="skip"
          onClick={() => commit('skip')}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-text-secondary active:scale-95"
        >✕</button>
        <button
          aria-label="super like"
          onClick={() => commit('super')}
          disabled={superDisabled}
          className={`relative w-16 h-16 rounded-full shadow-lg text-2xl text-white active:scale-95 ${superDisabled ? 'bg-[rgba(var(--color-wine),0.4)] cursor-not-allowed' : 'bg-[rgb(var(--color-wine))]'}`}
        >
          ★
          {superLeft !== undefined && (
            <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-white border border-border text-[11px] leading-5 text-[rgb(var(--color-wine))] font-bold">{superLeft}</span>
          )}
        </button>
        <button
          aria-label="like"
          onClick={() => commit('like')}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-[rgb(var(--color-wine))] active:scale-95"
        >♥</button>
      </div>
    </div>
  );
}
