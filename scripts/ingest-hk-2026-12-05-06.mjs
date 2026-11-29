#!/usr/bin/env node
// 2026-12-05/06 香港活動更新（2026-11-26 已 apply：沙月取消3列＋紫堂/石川各2列）。重跑安全（冪等）。所有寫入包單一交易，dry-run ROLLBACK：
// 1) 沙月恵奈 D DRIVE HK 三列標記【已取消】（官方 IG 公布暫時取消）
// 2) 新增 紫堂るい / 石川澪 香港活動，每日一列
import { Client } from 'pg';
import { readFileSync } from 'fs';
const APPLY = process.argv.includes('--apply');
const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const m = env.match(/^DATABASE_URL="?([^"\n]+)"?/m);
const c = new Client({ connectionString: m[1], ssl: { rejectUnauthorized: false } });
await c.connect();

const cancelIds = [
  'javstar-hk-20261205-245138-other-1',
  'javstar-hk-20261205-245138-photo-1',
  'javstar-hk-20261206-245138-meet-1',
];

// [id, actress_id, date, kind, organizer, title, venue, prefecture, url]
const events = [
  ['javstar-hk-20261205-186639-photo-1','186639','2026-12-05','photo','OMG',
   '紫堂るい 香港初訪攝影會（第一部至第四部）（OMG）','場地稍後公佈','香港',
   'https://www.onemoregoat.com/events/shido-rui-hong-kong-2026/'],
  ['javstar-hk-20261206-186639-meet-1','186639','2026-12-06','meet','OMG',
   '紫堂るい 香港見面會及指定互動項目（OMG）','場地稍後公佈','香港',
   'https://www.onemoregoat.com/events/shido-rui-hong-kong-2026/'],
  ['javstar-hk-20261205-51226-meet-1','51226','2026-12-05','meet',"Lovin' You",
   '石川澪 香港見面活動（爆卡約會／VIP攝影會／Poker派對）（Lovin\' You）','場地稍後公佈','香港',
   'https://x.com/Lovinyouevent/status/2125899335577772085'],
  ['javstar-hk-20261206-51226-meet-1','51226','2026-12-06','meet',"Lovin' You",
   '石川澪 香港粉絲見面會（Lovin\' You）','場地稍後公佈','香港',
   'https://x.com/Lovinyouevent/status/2125899335577772085'],
];

await c.query('BEGIN');
await c.query(`SET LOCAL jching.trust_caller_geo_type='on'`);

console.log('--- 取消 ---');
for (const id of cancelIds) {
  const r = await c.query(
    `UPDATE events SET title = CASE WHEN title LIKE '【已取消】%' THEN title ELSE '【已取消】' || title END
     WHERE id=$1 RETURNING id, date_iso::text AS d, title, prefecture, event_type`, [id]);
  console.log(r.rows[0] || { id, missing: true });
}

console.log('\n--- 新增/更新 ---');
for (const [id, aid, d, kind, org, title, venue, pref, url] of events) {
  await c.query(`
    INSERT INTO events (id, actress_id, datetime, date_iso, title, venue, prefecture, event_type, organizer, url, created_at)
    VALUES ($1::text,$2::text,$3::text,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,now())
    ON CONFLICT (id) DO UPDATE SET
      actress_id=EXCLUDED.actress_id, datetime=EXCLUDED.datetime, date_iso=EXCLUDED.date_iso,
      title=EXCLUDED.title, venue=EXCLUDED.venue, prefecture=EXCLUDED.prefecture,
      event_type=EXCLUDED.event_type, organizer=EXCLUDED.organizer, url=EXCLUDED.url`,
    [id, aid, d, title, venue, pref, kind, org, url]);
  console.log(d, aid, kind, org, title);
}
const aids = [...new Set(['245138', ...events.map(e => e[1])])];
await c.query(`
  INSERT INTO actress_events_count (actress_id, year_2025_events, year_2026_events, month_04_2026_events)
  SELECT actress_id,
    COUNT(*) FILTER (WHERE date_iso >= '2025-01-01' AND date_iso <  '2026-01-01')::int,
    COUNT(*) FILTER (WHERE date_iso >= '2026-01-01' AND date_iso <  '2027-01-01')::int,
    COUNT(*) FILTER (WHERE date_iso >= date_trunc('month', CURRENT_DATE)::date
                      AND date_iso <  (date_trunc('month', CURRENT_DATE) + interval '1 month')::date)::int
  FROM events WHERE actress_id = ANY($1)
  GROUP BY actress_id
  ON CONFLICT (actress_id) DO UPDATE SET
    year_2025_events=EXCLUDED.year_2025_events,
    year_2026_events=EXCLUDED.year_2026_events,
    month_04_2026_events=EXCLUDED.month_04_2026_events`, [aids]);

if (APPLY) {
  await c.query('COMMIT');
  console.log(`\n✅ APPLIED：取消 ${cancelIds.length} 列，新增/更新 ${events.length} 列，rebuild ${aids.length} 位女優 count`);
} else {
  await c.query('ROLLBACK');
  console.log('\nDRY-RUN — 已 ROLLBACK，DB 未改動；加 --apply 正式寫入');
}
await c.end();
