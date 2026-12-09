'use client';

import GameCard from './GameCard';
import type { DeckCard } from './types';

export default function MatchOverlay({ card, onClose }: { card: DeckCard; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-[rgba(var(--color-wine),0.85)] p-6" onClick={onClose}>
      <div className="text-center">
        <p className="text-white text-3xl font-extrabold mb-4">配對成功 ♥</p>
        <div className="w-56 mx-auto aspect-[3/4.6]">
          <GameCard card={card} />
        </div>
        <p className="text-white/90 mt-4">佢都揀咗你！</p>
        <button className="mt-4 px-6 py-2 rounded-full bg-white text-[rgb(var(--color-wine))] font-semibold">繼續</button>
      </div>
    </div>
  );
}
