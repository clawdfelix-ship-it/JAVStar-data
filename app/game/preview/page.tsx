import type { Metadata } from 'next';
import GameClient from '../GameClient';

export const metadata: Metadata = {
  title: '女優配對小遊戲 · 預覽試玩 | JCHING CALENDAR',
  description: '預覽試玩：毋須 Telegram 都可以體驗女優配對小遊戲（示範用）。',
  robots: { index: false, follow: false },
};

export default function GamePreviewPage() {
  return <GameClient preview />;
}
