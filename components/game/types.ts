export interface DeckCard {
  id: string;
  name_ja: string;
  name_cn: string | null;
  avatar_url: string | null;
  year_2026_events: number;
  next_event_title?: string | null;
  next_event_date?: string | null;
}

export type SwipeAction = 'skip' | 'like' | 'super';
