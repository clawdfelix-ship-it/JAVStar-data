/**
 * 女優配對小遊戲 Phase 1 — 建表 migration（2026-12-09）
 * idempotent：重跑安全。
 * Usage: npx tsx scripts/migrate-game.ts
 */
import { neon } from '@neondatabase/serverless';
import { createGameTables } from '../lib/game/ddl';
try { process.loadEnvFile(); } catch {}
const sql = neon(process.env.DATABASE_URL!);

async function main() {
  console.log('🎮 game migration');
  await createGameTables(sql);
  console.log('   ✅ game tables ready');
}

main()
  .then(() => { console.log('done'); process.exit(0); })
  .catch((e) => { console.error(e); process.exit(1); });
