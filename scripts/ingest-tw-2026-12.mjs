#!/usr/bin/env node
// 台灣 2026-12 活動表 ingest（2026-11-23 已 apply：36 列/19 女優）。重跑安全（upsert）。
// 每日一列；同日多節目合併 title。venue 未公佈統一 placeholder，url 留空。
// 用法：node scripts/tmp-ingest-tw-dec.mjs         (dry-run)
//       node scripts/tmp-ingest-tw-dec.mjs --apply
import { Client } from 'pg';
import { readFileSync } from 'fs';
const APPLY = process.argv.includes('--apply');
const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
const m = env.match(/^DATABASE_URL="?([^"\n]+)"?/m);
const c = new Client({ connectionString: m[1], ssl: { rejectUnauthorized: false } });
await c.connect();

// [actress_id, 開始日, 結束日, kind, 主辦, title, prefecture]
const T = [
  ['945093','2026-12-04','2026-12-04','other','國立宜蘭大學學生會','宜夜未眠聖誕晚會','宜蘭'],
  ['241366','2026-12-04','2026-12-06','photo','Foraver','一般攝影會','台北'],
  ['897152','2026-12-05','2026-12-06','photo','跳進兔子洞','攝影會、感謝即售會、晚餐會','台北'],
  ['545516','2026-12-05','2026-12-06','meet','HAVEN TOKYO','粉絲見面會','台北'],
  ['166795','2026-12-12','2026-12-13','photo','Foraver','一般攝影會（ForAVer No.148）','台北'],
  ['935069','2026-12-12','2026-12-13','photo','Secret9','攝影會、見面會、餐會','台北'],
  ['736066','2026-12-12','2026-12-13','meet','HAVEN TOKYO','粉絲見面會','台北'],
  ['614804','2026-12-12','2026-12-12','other','SOXSOCKS','SOXSOCKS 潮牌聯名活動（松本いちか × 小野六花）','台北'],
  ['822902','2026-12-12','2026-12-12','other','SOXSOCKS','SOXSOCKS 潮牌聯名活動（松本いちか × 小野六花）','台北'],
  ['305758','2026-12-13','2026-12-13','other','SOXSOCKS','SOXSOCKS 潮牌聯名活動','台北'],
  ['370864','2026-12-19','2026-12-20','photo','野人文庫','攝影會、見面會、餐會','台北'],
  ['469359','2026-12-19','2026-12-20','other','MaisonX','紀念攝影會、極上聖誕會、慶功晚餐會','台北'],
  ['708761','2026-12-19','2026-12-20','other','Foraver','一番賞','台北'],
  ['989925','2026-12-19','2026-12-20','meet','12the 高雄場','初見特典會、互動見面會、女神晚宴、攝影會','高雄'],
  ['297977','2026-12-19','2026-12-20','photo','未來飛翔','珍珠之王一日店長、攝影會','台北'],
  ['71901','2026-12-19','2026-12-20','meet','HAVEN TOKYO','見面會、攝影會、私密會','台北'],
  ['464486','2026-12-19','2026-12-20','photo','wanner event','攝影會、粉絲見面會、女神聚會','台北'],
  ['671983','2026-12-25','2026-12-27','other','Foraver','尊榮會','台北'],
  ['280872','2026-12-26','2026-12-27','meet','ace','攝影會、見面會、互動會、餐會','台北'],
];
const VENUE_TBD = '台灣（場地依官方公佈）';
const pad = (n) => String(n).padStart(2,'0');
const addDay = (s) => {
  const [Y,M,D] = s.split('-').map(Number);
  const q = new Date(Date.UTC(Y,M-1,D) + 86400000);
  return `${q.getUTCFullYear()}-${pad(q.getUTCMonth()+1)}-${pad(q.getUTCDate())}`;
};
const dates = (a,b) => { const out=[]; let d=a; while(d<=b){ out.push(d); d=addDay(d); } return out; };

const rows = [];
for (const [aid,d0,d1,kind,org,titleBase,pref] of T) {
  const a = await c.query(`SELECT name_ja FROM actresses WHERE id=$1`,[aid]);
  if (!a.rowCount) throw new Error('actress missing: '+aid);
  for (const d of dates(d0,d1)) {
    const mmdd = d.slice(5,7)+d.slice(8,10);
    const id = `javstar-tw-${mmdd}-${aid}`;
    const title = `【${org}】${titleBase}（${Number(d.slice(5,7))}/${Number(d.slice(8,10))}）`;
    rows.push({ id, aid, d, kind, org, title, pref, name: a.rows[0].name_ja });
  }
}
console.log(`共 ${rows.length} 列（${new Set(rows.map(r=>r.aid)).size} 位女優）`);
for (const r of rows) console.log(r.d, r.name.padEnd(10), r.kind.padEnd(5), r.org.padEnd(16), r.title);

if (!APPLY) { await c.end(); console.log('\nDRY-RUN — 加 --apply 正式寫入'); process.exit(0); }

await c.query('BEGIN');
await c.query(`SET LOCAL jching.trust_caller_geo_type = 'on'`);
for (const r of rows) {
  await c.query(`
    INSERT INTO events (id, actress_id, datetime, date_iso, title, venue, prefecture, event_type, organizer, url, created_at)
    VALUES ($1::text,$2::text,$3::text,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,'',now())
    ON CONFLICT (id) DO UPDATE SET
      actress_id=EXCLUDED.actress_id, datetime=EXCLUDED.datetime, date_iso=EXCLUDED.date_iso,
      title=EXCLUDED.title, venue=EXCLUDED.venue, prefecture=EXCLUDED.prefecture,
      event_type=EXCLUDED.event_type, organizer=EXCLUDED.organizer`,
    [r.id,r.aid,r.d,r.title,VENUE_TBD,r.pref,r.kind,r.org]);
}

const aids = [...new Set(rows.map(r=>r.aid))];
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
await c.query('COMMIT');
console.log(`\n✅ 已寫入 ${rows.length} 列，rebuild ${aids.length} 位女優 count`);
await c.end();
