'use client';

import type { DeckCard } from './types';

export default function GameCard({ card }: { card: DeckCard }) {
  return (
    <div className="w-full h-full rounded-3xl overflow-hidden bg-white border border-border shadow-lg flex flex-col">
      <div className="relative flex-1 bg-[rgb(var(--color-sakura-gray))]">
        {card.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.avatar_url} alt={card.name_ja} className="absolute inset-0 w-full h-full object-cover" draggable={false} />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-text-secondary">冇相</div>
        )}
      </div>
      <div className="p-4">
        <h3 className="text-lg font-bold text-text-primary">{card.name_ja}</h3>
        {card.name_cn && <p className="text-sm text-text-secondary">{card.name_cn}</p>}
        <p className="text-xs text-text-secondary mt-1">
          {card.year_2026_events} 場活動
          {card.next_event_date ? ` ・ 下場 ${card.next_event_date}` : ''}
        </p>
      </div>
    </div>
  );
}
