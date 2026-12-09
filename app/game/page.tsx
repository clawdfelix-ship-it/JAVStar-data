import type { Metadata } from 'next';
import GameClient from './GameClient';

export const metadata: Metadata = {
  title: '女優配對小遊戲 | JCHING CALENDAR',
  description: '左滑 skip、右滑 like、中間 super like，配對你心水女優，儲分換獎。',
};

export default function GamePage() {
  return <GameClient />;
}
