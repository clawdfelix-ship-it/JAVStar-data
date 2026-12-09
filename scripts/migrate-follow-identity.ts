/**
 * 追蹤身份統一 migration（2026-12-09）
 * 將遊戲滑右寫入嘅 fan_subscriptions 舊 row（identity_key='tg:<user_id>'）
 * 搬去 'tgchat:<user_id>'，同網站「一鍵 Telegram 訂閱」／港台場通知管道一致。
 * idempotent：重跑安全。
 * Usage: npx tsx scripts/migrate-follow-identity.ts
 */
import { neon } from '@neondatabase/serverless';
try { process.loadEnvFile(); } catch {}
const sql = neon(process.env.DATABASE_URL!);

async function main() {
  console.log('🔗 follow identity migration');

  // 1) 冇衝突嘅：直接改 key 做 tgchat:<id>
  const moved = (await sql`
    UPDATE fan_subscriptions s
    SET identity_key = 'tgchat:' || split_part(s.identity_key, ':', 2),
        channel_pref = 'tg',
        updated_at = now()
    WHERE s.identity_key LIKE 'tg:%'
      AND s.source = 'game'
      AND NOT EXISTS (
        SELECT 1 FROM fan_subscriptions t
        WHERE t.actress_id = s.actress_id
          AND t.identity_key = 'tgchat:' || split_part(s.identity_key, ':', 2)
      )
    RETURNING id`) as any[];
  console.log('   ✅ 搬去 tgchat:', moved.length);

  // 2) 有衝突嘅（同一女優已有 tgchat 版）：舊 tg: row 標記 unsubscribed，避免重複。
  const dedup = (await sql`
    UPDATE fan_subscriptions
    SET status = 'unsubscribed', updated_at = now()
    WHERE identity_key LIKE 'tg:%'
      AND source = 'game'
    RETURNING id`) as any[];
  console.log('   ✅ 去重（標記 unsubscribed）:', dedup.length);
}

main()
  .then(() => { console.log('done'); process.exit(0); })
  .catch((e) => { console.error(e); process.exit(1); });
