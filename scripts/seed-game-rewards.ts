/**
 * 遊戲獎品 + 測試優惠碼 seed（2026-12-09）
 * idempotent：以 title / code 去重。
 * Usage: npx tsx scripts/seed-game-rewards.ts
 */
import { neon } from '@neondatabase/serverless';
import { createGameTables } from '../lib/game/ddl';
try { process.loadEnvFile(); } catch {}
const sql = neon(process.env.DATABASE_URL!);

const REWARDS = [
  { title: '免運費券', description: '一次購物免運費', cost_points: 50, sort: 1, codes: 20 },
  { title: '9 折優惠碼', description: '全單 9 折', cost_points: 100, sort: 2, codes: 10 },
  { title: '85 折優惠碼', description: '全單 85 折（限量）', cost_points: 200, sort: 3, codes: 5 },
];

async function main() {
  await createGameTables(sql);
  for (const r of REWARDS) {
    const found = await sql`SELECT id FROM rewards WHERE title = ${r.title} LIMIT 1`;
    let rewardId: number;
    if ((found as any[]).length > 0) {
      rewardId = (found as any[])[0].id;
      await sql`UPDATE rewards SET description=${r.description}, cost_points=${r.cost_points},
                sort=${r.sort}, active=true WHERE id=${rewardId}`;
    } else {
      const ins = await sql`INSERT INTO rewards (title, description, cost_points, sort, active)
        VALUES (${r.title}, ${r.description}, ${r.cost_points}, ${r.sort}, true) RETURNING id`;
      rewardId = (ins as any[])[0].id;
    }
    const existing = await sql`SELECT COUNT(*)::int AS c FROM reward_codes WHERE reward_id = ${rewardId}`;
    const need = r.codes - Number((existing as any[])[0].c);
    for (let i = 0; i < need; i++) {
      const code = 'GAME-' + rewardId + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      await sql`INSERT INTO reward_codes (reward_id, code) VALUES (${rewardId}, ${code})
                ON CONFLICT (code) DO NOTHING`;
    }
    console.log(`  ✅ ${r.title} (id=${rewardId})，碼數 → ${r.codes}`);
  }
}

main().then(() => { console.log('done'); process.exit(0); })
  .catch((e) => { console.error(e); process.exit(1); });
