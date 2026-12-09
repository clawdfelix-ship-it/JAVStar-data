# 女優配對小遊戲（Swipe Match）Phase 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 喺現有 Next.js 情報平台加一個交友 app 式 swipe 小遊戲：左滑 skip / 右滑 like / 中 super like，Like 駁追蹤、Super Like 額外投票，儲積分即時兌換優惠碼。

**Architecture:** 分層整合。遊戲為獨立 `/game` 頁 + `/api/game/*`，用 `game_players`（`identity_key` + `game_token`）做玩家身份；積分用 append-only `game_point_ledger`；成功動作分工駁去現有 `fan_subscriptions`（追蹤）同 `votes`（Super Like 借用現有每月/每日上限投票）。兌換用單句 CTE SQL 原子抽碼，避開 Neon HTTP driver 無互動 transaction 嘅限制。

**Tech Stack:** Next.js 15 App Router、React 19、TypeScript、Tailwind、Neon Postgres（`@neondatabase/serverless`）、SWR、node:test（經 esbuild bundle，仿 `tests/run-date-tests.cjs`）。

**設計文檔：** `docs/superpowers/specs/2026-12-09-swipe-match-game-design.md`

---

## 檔案結構（Phase 1）

**新增 — 後端共用層**
- `lib/game/config.ts` — 遊戲常數
- `lib/game/points.ts` — 純邏輯（加分封頂、配對機率、連續日數）
- `lib/game/identity.ts` — 聯絡方法正規化 + `identity_key` + token
- `lib/game/ddl.ts` — 7 張新表 + `fan_subscriptions` 兜底 DDL（純函數收 sql client）
- `lib/game/db.ts` — `ensureGameTables()` / `ensurePlayer()` / `getBalance()` / `getHkNow()` / `getTodayStats()` / `getStreak()`

**新增 — migration / seed**
- `scripts/migrate-game.ts`
- `scripts/seed-game-rewards.ts`

**新增 — API**
- `app/api/game/register/route.ts`
- `app/api/game/me/route.ts`
- `app/api/game/deck/route.ts`
- `app/api/game/swipe/route.ts`
- `app/api/game/rewards/route.ts`
- `app/api/game/redeem/route.ts`
- `app/api/game/matches/route.ts`

**新增 — 前端**
- `app/game/page.tsx`、`app/game/GameClient.tsx`
- `components/game/GameCard.tsx`
- `components/game/SwipeDeck.tsx`
- `components/game/RegisterModal.tsx`
- `components/game/MatchOverlay.tsx`
- `components/game/SettleSheet.tsx`
- `components/game/RewardList.tsx`

**新增 — 測試**
- `tests/game-logic.test.ts`
- `tests/run-game-tests.cjs`

**修改**
- `package.json` — 加 `test:game`，`test` 串連兩個 runner
- `components/BottomNav.tsx` — 4 格 → 5 格
- `components/TopNav.tsx` — 加「配對」項
- `app/page.tsx` 或 `app/HomeClient.tsx` — 加 CTA banner

---

## Task 1: 安裝依賴 + 基線建置

**Files:** 無（環境）

- [ ] **Step 1: 安裝依賴**

Run: `npm install`
Expected: 完成、無 error，生成 `node_modules`。

- [ ] **Step 2: 基線建置確認現狀可 build**

Run: `npm run build`
Expected: Next.js build 成功（若因缺 `DATABASE_URL` 而 page 報錯，記低係 build-time 動態 route，可接受；API route build 應 OK）。

- [ ] **Step 3: 基線測試跑得通**

Run: `npm test`
Expected: 現有 date 測試全部 pass。

*（無 commit：只係環境準備）*

---

## Task 2: DDL 共用模組 + migration script

**Files:**
- Create: `lib/game/ddl.ts`
- Create: `scripts/migrate-game.ts`

- [ ] **Step 1: 寫 `lib/game/ddl.ts`**

```ts
// 遊戲相關 DDL，收一個 sql tagged-template client 做參數，
// 令 migration script（自建 neon client）同 API route（@/lib/db）都可以共用。
type SqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;

export async function createGameTables(sql: SqlTag): Promise<void> {
  // 玩家
  await sql`
    CREATE TABLE IF NOT EXISTS game_players (
      id            BIGSERIAL PRIMARY KEY,
      identity_key  TEXT NOT NULL UNIQUE,
      email         TEXT,
      tg_handle     TEXT,
      ig_handle     TEXT,
      channel_pref  TEXT NOT NULL DEFAULT 'tg',
      game_token    TEXT NOT NULL UNIQUE,
      device_token  TEXT,
      ip_address    TEXT,
      status        TEXT NOT NULL DEFAULT 'active',
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS game_players_token_idx ON game_players(game_token)`;

  // 每次 swipe 記錄
  await sql`
    CREATE TABLE IF NOT EXISTS game_swipes (
      id            BIGSERIAL PRIMARY KEY,
      identity_key  TEXT NOT NULL,
      actress_id    TEXT NOT NULL,
      action        TEXT NOT NULL,
      round_id      TEXT,
      ip_address    TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS game_swipes_id_idx  ON game_swipes(identity_key, created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS game_swipes_act_idx ON game_swipes(actress_id, action)`;

  // 積分帳本（append-only）
  await sql`
    CREATE TABLE IF NOT EXISTS game_point_ledger (
      id            BIGSERIAL PRIMARY KEY,
      identity_key  TEXT NOT NULL,
      delta         INTEGER NOT NULL,
      reason        TEXT NOT NULL,
      day_hk        DATE NOT NULL,
      ref           JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS game_ledger_id_idx  ON game_point_ledger(identity_key, day_hk)`;
  await sql`CREATE INDEX IF NOT EXISTS game_ledger_day_idx ON game_point_ledger(identity_key, day_hk, reason)`;

  // 配對
  await sql`
    CREATE TABLE IF NOT EXISTS game_matches (
      id            BIGSERIAL PRIMARY KEY,
      identity_key  TEXT NOT NULL,
      actress_id    TEXT NOT NULL,
      source        TEXT NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT game_match_unique UNIQUE (identity_key, actress_id)
    )
  `;

  // 獎品
  await sql`
    CREATE TABLE IF NOT EXISTS rewards (
      id            BIGSERIAL PRIMARY KEY,
      title         TEXT NOT NULL,
      description   TEXT,
      cost_points   INTEGER NOT NULL,
      active        BOOLEAN NOT NULL DEFAULT true,
      sort          INTEGER NOT NULL DEFAULT 0,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  // 優惠碼 pool
  await sql`
    CREATE TABLE IF NOT EXISTS reward_codes (
      id                BIGSERIAL PRIMARY KEY,
      reward_id         BIGINT NOT NULL REFERENCES rewards(id) ON DELETE CASCADE,
      code              TEXT NOT NULL UNIQUE,
      status            TEXT NOT NULL DEFAULT 'available',
      assigned_identity TEXT,
      assigned_at       TIMESTAMPTZ,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS reward_codes_pick_idx ON reward_codes(reward_id, status)`;

  // 兌換記錄
  await sql`
    CREATE TABLE IF NOT EXISTS game_redemptions (
      id            BIGSERIAL PRIMARY KEY,
      identity_key  TEXT NOT NULL,
      reward_id     BIGINT NOT NULL REFERENCES rewards(id),
      code_id       BIGINT NOT NULL REFERENCES reward_codes(id),
      cost_points   INTEGER NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS game_redemptions_id_idx ON game_redemptions(identity_key, created_at DESC)`;

  // fan_subscriptions 兜底（同 app/api/follow 共用；IF NOT EXISTS 故無害）。
  // 遊戲 Like/Super 要寫入追蹤，唔想依賴 follow route 曾經被叫過。
  await sql`
    CREATE TABLE IF NOT EXISTS fan_subscriptions (
      id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      actress_id      TEXT NOT NULL,
      email           TEXT,
      tg_handle       TEXT,
      ig_handle       TEXT,
      identity_key    TEXT,
      channel_pref    TEXT NOT NULL DEFAULT 'tg',
      region_pref     TEXT NOT NULL DEFAULT 'hk',
      source          TEXT NOT NULL DEFAULT 'jching',
      fan_token       TEXT,
      ip_address      TEXT,
      status          TEXT NOT NULL DEFAULT 'active',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS fan_subs_token_idx   ON fan_subscriptions(fan_token)`;
  await sql`CREATE INDEX IF NOT EXISTS fan_subs_actress_idx ON fan_subscriptions(actress_id, status)`;
  try {
    await sql`ALTER TABLE fan_subscriptions
              ADD CONSTRAINT fan_subs_identity_unique UNIQUE (actress_id, identity_key)`;
  } catch (e: any) {
    if (e?.code !== '42P07' && e?.code !== '42710' && e?.code !== '23505') throw e;
  }
}
```

- [ ] **Step 2: 寫 `scripts/migrate-game.ts`**

```ts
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
```

- [ ] **Step 3: 跑 migration**

Run: `npx tsx scripts/migrate-game.ts`
Expected: 印 `🎮 game migration` → `✅ game tables ready` → `done`（需 `.env.local` 有 `DATABASE_URL`）。

- [ ] **Step 4: Commit**

```bash
git add lib/game/ddl.ts scripts/migrate-game.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 新增 swipe 遊戲 7 張表 DDL 同 migration script"
```

---

## Task 3: 常數 + 純邏輯 + 測試 runner

**Files:**
- Create: `lib/game/config.ts`
- Create: `lib/game/points.ts`
- Create: `tests/game-logic.test.ts`
- Create: `tests/run-game-tests.cjs`
- Modify: `package.json`

- [ ] **Step 1: 寫 `lib/game/config.ts`**

```ts
// 遊戲參數（集中可調）
export const ROUND_SIZE = 12;              // 一輪卡數
export const SUPER_DAILY_LIMIT = 3;        // Super Like 每日次數
export const LIKE_POINTS = 2;              // 每 Like 分
export const SUPER_POINTS = 10;            // 每 Super Like 分
export const LIKE_POINTS_DAILY_CAP = 40;   // Like 分每日封頂
export const MATCH_RATE_LIKE = 0.2;        // Like 配對機率
export const REDEEM_DAILY_LIMIT = 1;       // 每人每日兌換上限
export const DECK_REFRESH_EXCLUDE_DAYS = 7; // 卡池排除近 N 日已 swipe 過
```

- [ ] **Step 2: 寫 `lib/game/points.ts`**

```ts
import { LIKE_POINTS, LIKE_POINTS_DAILY_CAP, MATCH_RATE_LIKE } from './config';

/** 呢次 like 實際可加幾分（受每日封頂限制）。earnedToday = 今日已賺嘅 like 分（≥0） */
export function likePointsFor(earnedToday: number): number {
  const remaining = LIKE_POINTS_DAILY_CAP - earnedToday;
  if (remaining <= 0) return 0;
  return Math.min(LIKE_POINTS, remaining);
}

/** 配對判定：super 必中；like 按機率。random 為外插 0..1 方便測試 */
export function isMatch(action: 'like' | 'super', random: number): boolean {
  if (action === 'super') return true;
  if (action === 'like') return random < MATCH_RATE_LIKE;
  return false;
}

/** days: distinct 'YYYY-MM-DD'（香港日期，無序）；today: 'YYYY-MM-DD'。回連續天數。 */
export function computeStreak(days: string[], today: string): number {
  const set = new Set(days);
  if (set.size === 0) return 0;
  let cursor = today;
  if (!set.has(cursor)) {
    cursor = addDays(cursor, -1);
    if (!set.has(cursor)) return 0;
  }
  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function addDays(iso: string, delta: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
```

- [ ] **Step 3: 寫測試 `tests/game-logic.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { likePointsFor, isMatch, computeStreak } from '../lib/game/points';
import { LIKE_POINTS, LIKE_POINTS_DAILY_CAP } from '../lib/game/config';

test('likePointsFor 正常加 LIKE_POINTS', () => {
  assert.equal(likePointsFor(0), LIKE_POINTS);
  assert.equal(likePointsFor(10), LIKE_POINTS);
});

test('likePointsFor 接近封頂時只補剩餘', () => {
  const cap = LIKE_POINTS_DAILY_CAP; // 40
  assert.equal(likePointsFor(cap - 1), 1);
  assert.equal(likePointsFor(cap), 0);
  assert.equal(likePointsFor(cap + 5), 0);
});

test('isMatch：super 必中', () => {
  assert.equal(isMatch('super', 0.999), true);
});

test('isMatch：like 20% 機率邊界', () => {
  assert.equal(isMatch('like', 0), true);
  assert.equal(isMatch('like', 0.199999), true);
  assert.equal(isMatch('like', 0.2), false);
  assert.equal(isMatch('like', 0.9), false);
});

test('computeStreak：連續日數（含今日）', () => {
  assert.equal(computeStreak([], '2026-12-09'), 0);
  assert.equal(computeStreak(['2026-12-09'], '2026-12-09'), 1);
  assert.equal(computeStreak(['2026-12-08', '2026-12-09'], '2026-12-09'), 2);
  assert.equal(
    computeStreak(['2026-12-07', '2026-12-08', '2026-12-09'], '2026-12-09'),
    3
  );
});

test('computeStreak：今日未玩但昨日有玩，由昨日計', () => {
  assert.equal(computeStreak(['2026-12-07', '2026-12-08'], '2026-12-09'), 2);
});

test('computeStreak：中間斷日即停', () => {
  assert.equal(
    computeStreak(['2026-12-01', '2026-12-08', '2026-12-09'], '2026-12-09'),
    2
  );
});
```

- [ ] **Step 4: 寫 runner `tests/run-game-tests.cjs`**

```js
const { spawnSync, execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve(__dirname, '..');
const outputDir = mkdtempSync(join(tmpdir(), 'jching-game-tests-'));
const bundle = join(outputDir, 'game-logic.test.cjs');
try {
  const build = spawnSync(resolve(root, 'node_modules/.bin/esbuild'), [
    resolve(root, 'tests/game-logic.test.ts'),
    '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${bundle}`,
  ], { cwd: root, encoding: 'utf8' });
  process.stdout.write(build.stdout || '');
  process.stderr.write(build.stderr || '');
  if (build.error) throw build.error;
  assert.equal(build.status, 0, 'Test bundle build failed');

  const output = execFileSync(process.execPath, ['--test', '--test-reporter=tap', bundle], {
    cwd: root, env: { ...process.env, FORCE_COLOR: '0' }, encoding: 'utf8',
  });
  process.stdout.write(output);
  const tests = output.match(/^# tests (\d+)$/m)?.[1];
  const passes = output.match(/^# pass (\d+)$/m)?.[1];
  const failures = output.match(/^# fail (\d+)$/m)?.[1];
  assert.ok(Number(tests) >= 7, `Expected game cases to run; got ${tests}`);
  assert.equal(passes, tests, 'Every game case must pass');
  assert.equal(failures, '0', 'No game failures allowed');
} finally {
  rmSync(outputDir, { recursive: true, force: true });
}
```

- [ ] **Step 5: 改 `package.json` scripts**

將 `"test"` 一行改成：

```json
"test": "node tests/run-date-tests.cjs && node tests/run-game-tests.cjs",
"test:game": "node tests/run-game-tests.cjs",
```

- [ ] **Step 6: 跑測試確認通過**

Run: `npm run test:game`
Expected: 7 個 case 全 pass，`# fail 0`。

- [ ] **Step 7: Commit**

```bash
git add lib/game/config.ts lib/game/points.ts tests/game-logic.test.ts tests/run-game-tests.cjs package.json
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 積分/配對/連續日數純邏輯 + 單元測試"
```

---

## Task 4: 身份正規化 + token

**Files:**
- Create: `lib/game/identity.ts`
- Modify: `tests/game-logic.test.ts`（加 identity 測試）

- [ ] **Step 1: 加 identity 測試（append 落 `tests/game-logic.test.ts`）**

```ts
import { normalizeContact, pickIdentity, isValidTg, isValidIg, newGameToken } from '../lib/game/identity';

test('normalizeContact：email / tg / ig 產生正確 identity_key', () => {
  assert.deepEqual(
    normalizeContact({ contact_type: 'email', contact: ' Fan@Example.com ' }),
    { identityKey: 'e:fan@example.com', email: 'fan@example.com', tg: '', ig: '' }
  );
  assert.deepEqual(
    normalizeContact({ contact_type: 'tg', contact: '@coolfan' }),
    { identityKey: 't:coolfan', email: '', tg: 'coolfan', ig: '' }
  );
  assert.deepEqual(
    normalizeContact({ contact_type: 'ig', contact: 'My.Handle' }),
    { identityKey: 'i:my.handle', email: '', tg: '', ig: 'My.Handle' }
  );
});

test('normalizeContact：格式錯回 null', () => {
  assert.equal(normalizeContact({ contact_type: 'email', contact: 'not-an-email' }), null);
  assert.equal(normalizeContact({ contact_type: 'tg', contact: 'ab' }), null);
});

test('pickIdentity：email 最優先', () => {
  assert.equal(pickIdentity('a@b.com', 'tgx', 'igx'), 'e:a@b.com');
  assert.equal(pickIdentity('', 'tgx', 'igx'), 't:tgx');
  assert.equal(pickIdentity('', '', 'igx'), 'i:igx');
  assert.equal(pickIdentity('', '', ''), null);
});

test('handle 驗證 + token 產生', () => {
  assert.equal(isValidTg('coolfan'), true);
  assert.equal(isValidTg('a'), false);
  assert.equal(isValidIg('my.handle'), true);
  assert.match(newGameToken(), /^[0-9a-f]{48}$/);
});
```

- [ ] **Step 2: 跑測試確認 fail**

Run: `npm run test:game`
Expected: FAIL — `Cannot find module '../lib/game/identity'`。

- [ ] **Step 3: 寫 `lib/game/identity.ts`**

```ts
import { randomBytes } from 'node:crypto';

export type ContactType = 'tg' | 'ig' | 'email';

export function cleanHandle(s: unknown): string {
  return String(s ?? '').trim().replace(/^@/, '');
}

export function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function isValidTg(s: string): boolean {
  return /^[a-zA-Z0-9_]{4,32}$/.test(s);
}

export function isValidIg(s: string): boolean {
  return /^[a-zA-Z0-9._]{1,30}$/.test(s);
}

export interface NormalizedContact {
  identityKey: string;
  email: string;
  tg: string;
  ig: string;
}

export function normalizeContact(input: { contact_type: string; contact: string }): NormalizedContact | null {
  const c = cleanHandle(input.contact);
  if (input.contact_type === 'email') {
    if (!isValidEmail(c)) return null;
    return { identityKey: 'e:' + c.toLowerCase(), email: c.toLowerCase(), tg: '', ig: '' };
  }
  if (input.contact_type === 'tg') {
    if (!isValidTg(c)) return null;
    return { identityKey: 't:' + c.toLowerCase(), email: '', tg: c, ig: '' };
  }
  if (input.contact_type === 'ig') {
    if (!isValidIg(c)) return null;
    return { identityKey: 'i:' + c.toLowerCase(), email: '', tg: '', ig: c };
  }
  return null;
}

export function pickIdentity(email: string, tg: string, ig: string): string | null {
  if (email) return 'e:' + email.toLowerCase();
  if (tg) return 't:' + tg.toLowerCase();
  if (ig) return 'i:' + ig.toLowerCase();
  return null;
}

export function newGameToken(): string {
  return randomBytes(24).toString('hex');
}
```

- [ ] **Step 4: 跑測試確認 pass**

Run: `npm run test:game`
Expected: 全部 pass（11 個 case），`# fail 0`。

- [ ] **Step 5: Commit**

```bash
git add lib/game/identity.ts tests/game-logic.test.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 玩家身份正規化 + token 產生 + 測試"
```

---

## Task 5: 共用 DB 存取層

**Files:**
- Create: `lib/game/db.ts`

- [ ] **Step 1: 寫 `lib/game/db.ts`**

```ts
import { getSql } from '@/lib/db';
import { createGameTables } from './ddl';

let _ddlDone = false;

export async function ensureGameTables(): Promise<void> {
  if (_ddlDone) return;
  await createGameTables(getSql());
  _ddlDone = true;
}

export interface GamePlayer {
  identity_key: string;
  email: string | null;
  tg_handle: string | null;
  ig_handle: string | null;
  channel_pref: string;
  game_token: string;
}

/** 由 header token 取玩家；順便 touch last_seen_at。冇 / 無效 → null。 */
export async function ensurePlayer(token: string): Promise<GamePlayer | null> {
  if (!token) return null;
  await ensureGameTables();
  const rows = (await getSql().query(
    `UPDATE game_players SET last_seen_at = now()
      WHERE game_token = $1 AND status = 'active'
      RETURNING identity_key, email, tg_handle, ig_handle, channel_pref, game_token`,
    [token]
  )) as GamePlayer[];
  return rows[0] ?? null;
}

export async function getBalance(identityKey: string): Promise<number> {
  const rows = (await getSql().query(
    `SELECT COALESCE(SUM(delta), 0)::int AS balance
       FROM game_point_ledger WHERE identity_key = $1`,
    [identityKey]
  )) as any[];
  return Number(rows[0]?.balance ?? 0);
}

/** 香港時區今日 / 本月 */
export async function getHkNow(): Promise<{ today: string; month: string }> {
  const rows = (await getSql().query(
    `SELECT to_char((now() AT TIME ZONE 'Asia/Hong_Kong')::date, 'YYYY-MM-DD') AS today,
            to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') AS month`,
    []
  )) as any[];
  return { today: rows[0].today, month: rows[0].month };
}

export interface TodayStats {
  likePoints: number;  // 今日已賺 Like 分
  superCount: number;  // 今日已用 Super 次數
  earned: number;      // 今日總賺分
}

export async function getTodayStats(identityKey: string, today: string): Promise<TodayStats> {
  const rows = (await getSql().query(
    `SELECT
        COALESCE(SUM(CASE WHEN reason = 'like'  AND delta > 0 THEN delta ELSE 0 END), 0)::int AS like_points,
        COALESCE(SUM(CASE WHEN reason = 'super' AND delta > 0 THEN 1     ELSE 0 END), 0)::int AS super_count,
        COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0)::int AS earned
       FROM game_point_ledger
      WHERE identity_key = $1 AND day_hk = $2`,
    [identityKey, today]
  )) as any[];
  return {
    likePoints: Number(rows[0]?.like_points ?? 0),
    superCount: Number(rows[0]?.super_count ?? 0),
    earned: Number(rows[0]?.earned ?? 0),
  };
}

/** 有活動嘅 distinct 香港日期（近期，供連續日數用） */
export async function getPlayedDays(identityKey: string): Promise<string[]> {
  const rows = (await getSql().query(
    `SELECT DISTINCT to_char(day_hk, 'YYYY-MM-DD') AS d
       FROM game_point_ledger WHERE identity_key = $1
      ORDER BY d DESC LIMIT 400`,
    [identityKey]
  )) as any[];
  return rows.map((r) => r.d);
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: 無新 error（`lib/game/db.ts` 編譯通過）。

- [ ] **Step 3: Commit**

```bash
git add lib/game/db.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 共用 DB 存取層（玩家/餘額/今日統計/連續日數）"
```

---

## Task 6: 登記 API

**Files:**
- Create: `app/api/game/register/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { ensureGameTables, getBalance } from '@/lib/game/db';
import { normalizeContact, newGameToken, cleanHandle } from '@/lib/game/identity';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const b = await req.json();
    const norm = normalizeContact({
      contact_type: String(b?.contact_type ?? ''),
      contact: String(b?.contact ?? ''),
    });
    if (!norm) {
      return NextResponse.json({ error: '聯絡方法格式唔啱（TG / IG / Email 任一）' }, { status: 400 });
    }
    const deviceToken = cleanHandle(b?.device_token).slice(0, 128) || null;
    const ip = getClientIp(req);
    const sql = getSql();

    const rows = (await sql.query(
      `INSERT INTO game_players
         (identity_key, email, tg_handle, ig_handle, channel_pref, game_token, device_token, ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (identity_key) DO UPDATE SET
         email = EXCLUDED.email, tg_handle = EXCLUDED.tg_handle, ig_handle = EXCLUDED.ig_handle,
         channel_pref = EXCLUDED.channel_pref,
         device_token = COALESCE(EXCLUDED.device_token, game_players.device_token),
         ip_address = EXCLUDED.ip_address, last_seen_at = now()
       RETURNING game_token, identity_key`,
      [
        norm.identityKey,
        norm.email || null,
        norm.tg || null,
        norm.ig || null,
        b.contact_type === 'email' || b.contact_type === 'tg' || b.contact_type === 'ig'
          ? b.contact_type
          : 'tg',
        newGameToken(),
        deviceToken,
        ip,
      ]
    )) as any[];

    const r = rows[0];
    const balance = await getBalance(r.identity_key);
    return NextResponse.json({ game_token: r.game_token, points: balance });
  } catch (e) {
    console.error('game register error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: 本機 smoke test（dev server）**

Run: `npm run dev`（另開終端），然後：

```bash
curl -s -X POST http://localhost:3000/api/game/register \
  -H 'content-type: application/json' \
  -d '{"contact_type":"email","contact":"test@example.com"}'
```
Expected: JSON 有 `game_token`（48 hex）同 `points: 0`。同一個 email 再打一次 → 回**同一個** `game_token`。

- [ ] **Step 3: Commit**

```bash
git add app/api/game/register/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 玩家登記 API"
```

---

## Task 7: 玩家資訊 API（me）

**Files:**
- Create: `app/api/game/me/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import {
  ensurePlayer, getBalance, getHkNow, getTodayStats, getPlayedDays,
} from '@/lib/game/db';
import { computeStreak } from '@/lib/game/points';
import {
  LIKE_POINTS, SUPER_POINTS, LIKE_POINTS_DAILY_CAP, SUPER_DAILY_LIMIT, REDEEM_DAILY_LIMIT,
} from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const [balance, hk, days] = await Promise.all([
      getBalance(player.identity_key),
      getHkNow(),
      getPlayedDays(player.identity_key),
    ]);
    const stats = await getTodayStats(player.identity_key, hk.today);
    const streak = computeStreak(days, hk.today);

    return NextResponse.json({
      balance,
      today: {
        earned: stats.earned,
        likePoints: stats.likePoints,
        likeCap: LIKE_POINTS_DAILY_CAP,
        superUsed: stats.superCount,
        superLimit: SUPER_DAILY_LIMIT,
      },
      streak,
      config: { likePoints: LIKE_POINTS, superPoints: SUPER_POINTS, redeemDailyLimit: REDEEM_DAILY_LIMIT },
    });
  } catch (e) {
    console.error('game me error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: smoke test**

```bash
TOKEN=<上一步嘅 game_token>
curl -s http://localhost:3000/api/game/me -H "x-game-token: $TOKEN"
```
Expected: `{ balance: 0, today: {...}, streak: 0, config: {...} }`。無 token → 401。

- [ ] **Step 3: Commit**

```bash
git add app/api/game/me/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 玩家資訊 API（餘額/今日統計/連續日數）"
```

---

## Task 8: 卡池 API（deck）

**Files:**
- Create: `app/api/game/deck/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensurePlayer } from '@/lib/game/db';
import { ROUND_SIZE, DECK_REFRESH_EXCLUDE_DAYS } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const sizeParam = parseInt(req.nextUrl.searchParams.get('size') || String(ROUND_SIZE));
    const size = Math.min(Math.max(Number.isFinite(sizeParam) ? sizeParam : ROUND_SIZE, 1), 24);

    const sql = getSql();
    // 近 N 日已 swipe 過嘅女優，排除避免重複
    const recent = (await sql.query(
      `SELECT DISTINCT actress_id FROM game_swipes
        WHERE identity_key = $1
          AND created_at >= now() - ($2 || ' days')::interval`,
      [player.identity_key, String(DECK_REFRESH_EXCLUDE_DAYS)]
    )) as any[];
    const exclude = recent.map((r) => r.actress_id);

    const rows = await sql.query(
      `SELECT a.id, a.name_ja, a.name_cn, a.avatar_url,
              COALESCE(ec.year_2026_events, 0)::int AS year_2026_events,
              ne.title AS next_event_title,
              TO_CHAR(ne.date_iso, 'YYYY-MM-DD') AS next_event_date
         FROM actresses a
         LEFT JOIN actress_events_count ec ON ec.actress_id = a.id
         LEFT JOIN LATERAL (
           SELECT title, date_iso FROM events
            WHERE events.actress_id = a.id
              AND events.date_iso IS NOT NULL
              AND events.date_iso >= CURRENT_DATE
            ORDER BY events.date_iso ASC LIMIT 1
         ) ne ON true
        WHERE a.avatar_url IS NOT NULL
          AND NOT (a.id = ANY($1))
        ORDER BY (ne.date_iso IS NOT NULL) DESC, RANDOM()
        LIMIT $2`,
      [exclude, size]
    );

    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game deck error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: smoke test**

```bash
curl -s "http://localhost:3000/api/game/deck?size=12" -H "x-game-token: $TOKEN"
```
Expected: `data` 陣列，優先有 `next_event_date` 嘅女優，全部有 `avatar_url`。

- [ ] **Step 3: Commit**

```bash
git add app/api/game/deck/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 卡池 API（活動優先 + 全庫補）"
```

---

## Task 9: Swipe API（核心）

**Files:**
- Create: `app/api/game/swipe/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import {
  ensureGameTables, ensurePlayer, getBalance, getHkNow, getTodayStats,
} from '@/lib/game/db';
import { likePointsFor, isMatch } from '@/lib/game/points';
import { SUPER_POINTS } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

const ACTIONS = new Set(['skip', 'like', 'super']);
const DAILY_VOTE_LIMIT = 10;
const HK_MONTH = "to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM')";
const VOTED_TODAY =
  "to_char((voted_at::timestamp AT TIME ZONE 'Asia/Hong_Kong')::date, 'YYYY-MM-DD')";

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const b = await req.json();
    const actressId = String(b?.actress_id ?? '').trim();
    const action = String(b?.action ?? '').trim();
    const roundId = b?.round_id ? String(b.round_id).slice(0, 64) : null;
    if (!/^\d+$/.test(actressId) || !ACTIONS.has(action)) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }

    const sql = getSql();
    const ip = getClientIp(req);
    const exists = (await sql.query(`SELECT 1 FROM actresses WHERE id = $1 LIMIT 1`, [actressId])) as any[];
    if (exists.length === 0) return NextResponse.json({ error: '女優不存在' }, { status: 404 });

    await sql.query(
      `INSERT INTO game_swipes (identity_key, actress_id, action, round_id, ip_address)
       VALUES ($1,$2,$3,$4,$5)`,
      [player.identity_key, actressId, action, roundId, ip]
    );

    if (action === 'skip') {
      return NextResponse.json({
        points_delta: 0, balance: await getBalance(player.identity_key),
        matched: false, following: false, vote_result: 'none',
      });
    }

    const { today } = await getHkNow();

    // 追蹤（like / super）——寫入現有 fan_subscriptions
    await sql.query(
      `INSERT INTO fan_subscriptions
         (actress_id, email, tg_handle, ig_handle, identity_key, channel_pref, region_pref, source, ip_address, status)
       VALUES ($1,$2,$3,$4,$5,$6,'hk','game',$7,'active')
       ON CONFLICT (actress_id, identity_key)
       DO UPDATE SET status = 'active', updated_at = now()`,
      [actressId, player.email, player.tg_handle, player.ig_handle, player.identity_key, player.channel_pref, ip]
    );

    // 積分
    const stats = await getTodayStats(player.identity_key, today);
    let delta = 0;
    if (action === 'like') {
      delta = likePointsFor(stats.likePoints);
    } else if (action === 'super') {
      delta = SUPER_POINTS; // 次數上限喺前端 + match/vote 之外唔重複扣，見下
    }
    if (delta > 0) {
      await sql.query(
        `INSERT INTO game_point_ledger (identity_key, delta, reason, day_hk, ref)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [player.identity_key, delta, action, today, JSON.stringify({ actress_id: actressId })]
      );
    }

    // 投票（只 super；受現有每月/每日上限）
    let voteResult = 'none';
    if (action === 'super') {
      const voted = (await sql.query(
        `INSERT INTO votes (actress_id, ip_address, vote_month)
         SELECT $1, $2, ${HK_MONTH}
          WHERE (SELECT COUNT(*) FROM votes
                  WHERE ip_address = $2 AND ${VOTED_TODAY} = $3) < ${DAILY_VOTE_LIMIT}
            AND NOT EXISTS (SELECT 1 FROM votes
                  WHERE actress_id = $1 AND ip_address = $2 AND vote_month = ${HK_MONTH})
         RETURNING id`,
        [actressId, ip, today]
      )) as any[];
      voteResult = voted.length > 0 ? 'voted' : 'skipped';
    }

    // 配對
    let matched = false;
    if (isMatch(action as 'like' | 'super', Math.random())) {
      const ins = (await sql.query(
        `INSERT INTO game_matches (identity_key, actress_id, source)
         VALUES ($1,$2,$3)
         ON CONFLICT (identity_key, actress_id) DO NOTHING
         RETURNING id`,
        [player.identity_key, actressId, action]
      )) as any[];
      matched = ins.length > 0;
    }

    return NextResponse.json({
      points_delta: delta, balance: await getBalance(player.identity_key),
      matched, following: true, vote_result: voteResult,
    });
  } catch (e) {
    console.error('game swipe error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: smoke test（like）**

```bash
curl -s -X POST http://localhost:3000/api/game/swipe \
  -H "x-game-token: $TOKEN" -H 'content-type: application/json' \
  -d '{"actress_id":"<真實id>","action":"like","round_id":"r1"}'
```
Expected: `points_delta: 2`（首次）、`balance: 2`、`following: true`。

- [ ] **Step 3: smoke test（super → 應投票）**

```bash
curl -s -X POST http://localhost:3000/api/game/swipe \
  -H "x-game-token: $TOKEN" -H 'content-type: application/json' \
  -d '{"actress_id":"<另一真實id>","action":"super"}'
```
Expected: `points_delta: 10`、`vote_result: "voted"`（若本月未投過）、`matched: true`（super 必中）。

- [ ] **Step 4: 驗證 Like 每日封頂**

連續打 25 次唔同 `actress_id` 嘅 like → 到第 21 次起 `points_delta` 應該變 0（`likePointsFor` 封頂）。可用 script 或重複 curl。

- [ ] **Step 5: Commit**

```bash
git add app/api/game/swipe/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): swipe API（追蹤/積分/投票/配對）"
```

---

## Task 10: 獎品列表 API + seed script

**Files:**
- Create: `app/api/game/rewards/route.ts`
- Create: `scripts/seed-game-rewards.ts`

- [ ] **Step 1: 寫 rewards route**

```ts
import { NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensureGameTables } from '@/lib/game/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureGameTables();
    const rows = (await getSql().query(
      `SELECT r.id, r.title, r.description, r.cost_points,
              (SELECT COUNT(*) FROM reward_codes c
                WHERE c.reward_id = r.id AND c.status = 'available')::int AS codes_left
         FROM rewards r
        WHERE r.active = true
        ORDER BY r.sort ASC, r.id ASC`,
      []
    )) as any[];
    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game rewards error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: 寫 `scripts/seed-game-rewards.ts`**

```ts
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
```

- [ ] **Step 3: 跑 seed**

Run: `npx tsx scripts/seed-game-rewards.ts`
Expected: 印 3 個獎品同碼數，`done`。

- [ ] **Step 4: smoke test**

```bash
curl -s http://localhost:3000/api/game/rewards
```
Expected: 3 個獎品，`codes_left` 分別 20 / 10 / 5。

- [ ] **Step 5: Commit**

```bash
git add app/api/game/rewards/route.ts scripts/seed-game-rewards.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 獎品列表 API + 獎品/優惠碼 seed script"
```

---

## Task 11: 兌換 API（單句 CTE 原子抽碼）

**Files:**
- Create: `app/api/game/redeem/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensureGameTables, ensurePlayer, getHkNow } from '@/lib/game/db';
import { REDEEM_DAILY_LIMIT } from '@/lib/game/config';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    await ensureGameTables();
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const b = await req.json();
    const rewardId = parseInt(String(b?.reward_id ?? ''));
    if (!Number.isFinite(rewardId) || rewardId <= 0) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }
    const sql = getSql();
    const { today } = await getHkNow();

    // 單句 CTE：條件全部 gate 喺 code 子查詢，避免「抽咗碼但扣唔到分」嘅不一致。
    // Neon HTTP driver 無互動 transaction，呢個 pattern 係原子嘅。
    const rows = (await sql.query(
      `WITH me AS (
         SELECT COALESCE(SUM(delta), 0) AS bal
           FROM game_point_ledger WHERE identity_key = $1
       ),
       rw AS (
         SELECT id, cost_points FROM rewards WHERE id = $2 AND active = true
       ),
       today_redeem AS (
         SELECT COUNT(*) AS c FROM game_redemptions
          WHERE identity_key = $1
            AND (created_at AT TIME ZONE 'Asia/Hong_Kong')::date = $3::date
       ),
       code AS (
         SELECT id, code FROM reward_codes
          WHERE reward_id = $2 AND status = 'available'
            AND (SELECT bal FROM me) >= (SELECT cost_points FROM rw)
            AND (SELECT c FROM today_redeem) < $4
          ORDER BY id ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
       ),
       claim AS (
         UPDATE reward_codes
            SET status = 'issued', assigned_identity = $1, assigned_at = now()
          WHERE id IN (SELECT id FROM code)
          RETURNING id, code
       ),
       deduct AS (
         INSERT INTO game_point_ledger (identity_key, delta, reason, day_hk, ref)
         SELECT $1, -(SELECT cost_points FROM rw), 'redeem', $3::date,
                jsonb_build_object('reward_id', $2, 'code_id', claim.id)
           FROM claim
         RETURNING id
       ),
       red AS (
         INSERT INTO game_redemptions (identity_key, reward_id, code_id, cost_points)
         SELECT $1, $2, claim.id, (SELECT cost_points FROM rw)
           FROM claim
         RETURNING id
       )
       SELECT claim.code AS code, (SELECT cost_points FROM rw) AS cost_points
         FROM claim`,
      [player.identity_key, rewardId, today, REDEEM_DAILY_LIMIT]
    )) as any[];

    if (rows.length === 0) {
      // 分辨失敗原因（只為俾訊息用，非原子讀）
      const info = (await sql.query(
        `SELECT
           (SELECT COALESCE(SUM(delta),0)::int FROM game_point_ledger WHERE identity_key=$1) AS bal,
           (SELECT cost_points FROM rewards WHERE id=$2 AND active=true) AS cost,
           (SELECT COUNT(*)::int FROM game_redemptions
             WHERE identity_key=$1 AND (created_at AT TIME ZONE 'Asia/Hong_Kong')::date = $3::date) AS today_cnt,
           (SELECT COUNT(*)::int FROM reward_codes WHERE reward_id=$2 AND status='available') AS codes_left`,
        [player.identity_key, rewardId, today]
      )) as any[];
      const i = info[0];
      if (i.cost == null) return NextResponse.json({ error: '獎品唔存在' }, { status: 404 });
      if (i.today_cnt >= REDEEM_DAILY_LIMIT) {
        return NextResponse.json({ error: '今日已兌換過一次，聽日再嚟', limit: true }, { status: 409 });
      }
      if (i.codes_left === 0) return NextResponse.json({ error: '暫時兌完，稍後再試' }, { status: 409 });
      return NextResponse.json({ error: '積分唔夠', balance: i.bal, cost: i.cost }, { status: 409 });
    }

    return NextResponse.json({
      success: true, code: rows[0].code, cost_points: rows[0].cost_points,
    });
  } catch (e) {
    console.error('game redeem error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: smoke test（積分唔夠）**

```bash
curl -s -X POST http://localhost:3000/api/game/redeem \
  -H "x-game-token: $TOKEN" -H 'content-type: application/json' \
  -d '{"reward_id":1}'
```
Expected: 409 `積分唔夠`（新玩家餘額 0）。

- [ ] **Step 3: smoke test（成功）**

先用 swipe 累積 ≥50 分（或直接 SQL insert 若干 `game_point_ledger` 行），再打 redeem → 200，`code` 有值。再打一次 → 409「今日已兌換過」。

- [ ] **Step 4: 驗證碼只發一次**

`GET /api/game/rewards` 嘅 `codes_left` 應減 1；DB `reward_codes` 該 code `status='issued'`。

- [ ] **Step 5: Commit**

```bash
git add app/api/game/redeem/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 兌換 API（CTE 原子抽碼 + 每日上限）"
```

---

## Task 12: 我的配對 API

**Files:**
- Create: `app/api/game/matches/route.ts`

- [ ] **Step 1: 寫 route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getSql } from '@/lib/db';
import { ensurePlayer } from '@/lib/game/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const player = await ensurePlayer(req.headers.get('x-game-token') || '');
    if (!player) return NextResponse.json({ error: '未登記' }, { status: 401 });

    const rows = (await getSql().query(
      `SELECT m.actress_id, m.source, m.created_at,
              a.name_ja, a.name_cn, a.avatar_url
         FROM game_matches m
         JOIN actresses a ON a.id = m.actress_id
        WHERE m.identity_key = $1
        ORDER BY m.created_at DESC`,
      [player.identity_key]
    )) as any[];
    return NextResponse.json({ data: rows });
  } catch (e) {
    console.error('game matches error', e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: smoke test**

```bash
curl -s http://localhost:3000/api/game/matches -H "x-game-token: $TOKEN"
```
Expected: 之前 super like 過嘅女優出現喺清單。

- [ ] **Step 3: Commit**

```bash
git add app/api/game/matches/route.ts
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 我的配對 API"
```

---

## Task 13: 前端 GameCard + SwipeDeck

**Files:**
- Create: `components/game/GameCard.tsx`
- Create: `components/game/SwipeDeck.tsx`

- [ ] **Step 1: 寫 `components/game/GameCard.tsx`**

```tsx
'use client';

import type { DeckCard } from './types';

export default function GameCard({ card }: { card: DeckCard }) {
  return (
    <div className="w-full h-full rounded-3xl overflow-hidden bg-card border border-border shadow-lg flex flex-col">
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
```

- [ ] **Step 2: 寫 `components/game/types.ts`**

```ts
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
```

- [ ] **Step 3: 寫 `components/game/SwipeDeck.tsx`**

```tsx
'use client';

import { useCallback, useRef, useState } from 'react';
import GameCard from './GameCard';
import type { DeckCard, SwipeAction } from './types';

const THRESHOLD = 110; // px

export default function SwipeDeck({
  cards,
  onResolve,
}: {
  cards: DeckCard[];
  onResolve: (card: DeckCard, action: SwipeAction) => void;
}) {
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  const dragging = useRef(false);
  const startX = useRef(0);

  const commit = useCallback(
    (action: SwipeAction) => {
      const card = cards[index];
      if (!card) return;
      setDx(0);
      onResolve(card, action);
      setIndex((i) => i + 1);
    },
    [cards, index, onResolve]
  );

  const onDown = (e: React.PointerEvent) => {
    dragging.current = true;
    startX.current = e.clientX;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    setDx(e.clientX - startX.current);
  };
  const onUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (dx > THRESHOLD) commit('like');
    else if (dx < -THRESHOLD) commit('skip');
    else setDx(0);
  };

  const top = cards[index];
  const next = cards[index + 1];

  return (
    <div className="relative w-full max-w-sm mx-auto aspect-[3/4.6]">
      {next && (
        <div className="absolute inset-0 scale-[0.96] translate-y-2">
          <GameCard card={next} />
        </div>
      )}
      {top && (
        <div
          className="absolute inset-0 touch-none select-none"
          style={{ transform: `translateX(${dx}px) rotate(${dx / 22}deg)`, transition: dragging.current ? 'none' : 'transform .2s ease' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <GameCard card={top} />
        </div>
      )}

      <div className="absolute -bottom-20 inset-x-0 flex items-center justify-center gap-6">
        <button
          aria-label="skip"
          onClick={() => commit('skip')}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-text-secondary active:scale-95"
        >✕</button>
        <button
          aria-label="super like"
          onClick={() => commit('super')}
          className="w-16 h-16 rounded-full bg-[rgb(var(--color-wine))] shadow-lg text-2xl text-white active:scale-95"
        >★</button>
        <button
          aria-label="like"
          onClick={() => commit('like')}
          className="w-14 h-14 rounded-full bg-white border border-border shadow text-2xl text-[rgb(var(--color-wine))] active:scale-95"
        >♥</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`
Expected: 無新 error。

- [ ] **Step 5: Commit**

```bash
git add components/game/types.ts components/game/GameCard.tsx components/game/SwipeDeck.tsx
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 前端卡面 + swipe 手勢卡堆"
```

---

## Task 14: 前端 Modal / Overlay / 抽屜 / 獎品清單

**Files:**
- Create: `components/game/RegisterModal.tsx`
- Create: `components/game/MatchOverlay.tsx`
- Create: `components/game/SettleSheet.tsx`
- Create: `components/game/RewardList.tsx`

- [ ] **Step 1: 寫 `components/game/RegisterModal.tsx`**

```tsx
'use client';

import { useState } from 'react';

export default function RegisterModal({ onDone }: { onDone: (token: string) => void }) {
  const [type, setType] = useState<'tg' | 'ig' | 'email'>('tg');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setErr('');
    try {
      const r = await fetch('/api/game/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contact_type: type, contact: value }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || '登記失敗');
      onDone(j.game_token);
    } catch (e: any) {
      setErr(e.message || '登記失敗');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5">
        <h2 className="text-lg font-bold text-text-primary">開始配對 ♥</h2>
        <p className="text-sm text-text-secondary mt-1">留低一個聯絡方法就得（用嚟儲分同發獎）。</p>
        <div className="flex gap-2 mt-4">
          {(['tg', 'ig', 'email'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={`flex-1 py-2 rounded-lg text-sm border ${type === t ? 'bg-[rgba(var(--color-nadeshiko),0.18)] border-[rgb(var(--color-wine))] text-[rgb(var(--color-wine))] font-semibold' : 'border-border text-text-secondary'}`}
            >{t.toUpperCase()}</button>
          ))}
        </div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={type === 'email' ? 'you@example.com' : '@handle'}
          className="w-full mt-3 px-3 py-2.5 rounded-lg border border-border text-sm"
        />
        {err && <p className="text-red-500 text-xs mt-2">{err}</p>}
        <button
          disabled={busy || !value.trim()}
          onClick={submit}
          className="w-full mt-4 py-3 rounded-lg bg-[rgb(var(--color-wine))] text-white font-semibold disabled:opacity-50"
        >{busy ? '登記中…' : '開始玩'}</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: 寫 `components/game/MatchOverlay.tsx`**

```tsx
'use client';

import GameCard from './GameCard';
import type { DeckCard } from './types';

export default function MatchOverlay({ card, onClose }: { card: DeckCard; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-[rgb(var(--color-wine))]/85 p-6" onClick={onClose}>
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
```

- [ ] **Step 3: 寫 `components/game/RewardList.tsx`**

```tsx
'use client';

export interface Reward {
  id: number;
  title: string;
  description: string | null;
  cost_points: number;
  codes_left: number;
}

export default function RewardList({
  rewards, balance, onRedeem, busyId,
}: {
  rewards: Reward[];
  balance: number;
  onRedeem: (r: Reward) => void;
  busyId: number | null;
}) {
  return (
    <ul className="space-y-3">
      {rewards.map((r) => {
        const enough = balance >= r.cost_points && r.codes_left > 0;
        return (
          <li key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border">
            <div>
              <p className="font-semibold text-text-primary text-sm">{r.title}</p>
              {r.description && <p className="text-xs text-text-secondary">{r.description}</p>}
              <p className="text-xs text-text-secondary mt-0.5">{r.cost_points} 分 ・ 剩 {r.codes_left} 個</p>
            </div>
            <button
              disabled={!enough || busyId === r.id}
              onClick={() => onRedeem(r)}
              className="shrink-0 px-4 py-2 rounded-lg text-sm font-semibold bg-[rgb(var(--color-wine))] text-white disabled:opacity-40"
            >{busyId === r.id ? '…' : '兌換'}</button>
          </li>
        );
      })}
    </ul>
  );
}
```

- [ ] **Step 4: 寫 `components/game/SettleSheet.tsx`**

```tsx
'use client';

export default function SettleSheet({
  earned, balance, streak, onAgain, onClose,
}: {
  earned: number; balance: number; streak: number;
  onAgain: () => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/40">
      <div className="w-full max-w-md mx-auto rounded-t-3xl bg-white p-6">
        <h2 className="text-xl font-bold text-text-primary">一輪完成 🎉</h2>
        <div className="grid grid-cols-3 gap-3 mt-4 text-center">
          <div><p className="text-2xl font-extrabold text-[rgb(var(--color-wine))]">{earned}</p><p className="text-xs text-text-secondary">今輪得分</p></div>
          <div><p className="text-2xl font-extrabold text-text-primary">{balance}</p><p className="text-xs text-text-secondary">累計積分</p></div>
          <div><p className="text-2xl font-extrabold text-text-primary">{streak}</p><p className="text-xs text-text-secondary">連續日數</p></div>
        </div>
        <button onClick={onAgain} className="w-full mt-5 py-3 rounded-xl bg-[rgb(var(--color-wine))] text-white font-semibold">再玩一輪</button>
        <button onClick={onClose} className="w-full mt-2 py-3 rounded-xl border border-border text-text-primary font-medium">去兌換獎品</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: 無新 error。

- [ ] **Step 6: Commit**

```bash
git add components/game/RegisterModal.tsx components/game/MatchOverlay.tsx components/game/RewardList.tsx components/game/SettleSheet.tsx
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 登記/配對/結算/獎品前端元件"
```

---

## Task 15: GameClient + 頁面

**Files:**
- Create: `app/game/page.tsx`
- Create: `app/game/GameClient.tsx`

- [ ] **Step 1: 寫 `app/game/page.tsx`**

```tsx
import type { Metadata } from 'next';
import GameClient from './GameClient';

export const metadata: Metadata = {
  title: '女優配對小遊戲 | JCHING CALENDAR',
  description: '左滑 skip、右滑 like、中間 super like，配對你心水女優，儲分換獎。',
};

export default function GamePage() {
  return <GameClient />;
}
```

- [ ] **Step 2: 寫 `app/game/GameClient.tsx`**

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';
import SwipeDeck from '@/components/game/SwipeDeck';
import RegisterModal from '@/components/game/RegisterModal';
import MatchOverlay from '@/components/game/MatchOverlay';
import SettleSheet from '@/components/game/SettleSheet';
import RewardList, { type Reward } from '@/components/game/RewardList';
import type { DeckCard, SwipeAction } from '@/components/game/types';

const TOKEN_KEY = 'javstar_game_token';
const ROUND = 12;

export default function GameClient() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [cards, setCards] = useState<DeckCard[]>([]);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [roundEarned, setRoundEarned] = useState(0);
  const [balance, setBalance] = useState(0);
  const [streak, setStreak] = useState(0);
  const [matchCard, setMatchCard] = useState<DeckCard | null>(null);
  const [settled, setSettled] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  // 讀 token
  useEffect(() => {
    setToken(localStorage.getItem(TOKEN_KEY));
    setReady(true);
  }, []);

  const authHeaders = useCallback(
    () => ({ 'content-type': 'application/json', 'x-game-token': token || '' }),
    [token]
  );

  const loadMe = useCallback(async () => {
    if (!token) return;
    const r = await fetch('/api/game/me', { headers: { 'x-game-token': token } });
    if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); setToken(null); return; }
    const j = await r.json();
    setBalance(j.balance);
    setStreak(j.streak);
  }, [token]);

  const loadDeck = useCallback(async () => {
    if (!token) return;
    const r = await fetch(`/api/game/deck?size=${ROUND}`, { headers: { 'x-game-token': token } });
    if (!r.ok) return;
    const j = await r.json();
    setCards(j.data);
    setResolvedCount(0);
    setRoundEarned(0);
    setSettled(false);
  }, [token]);

  const loadRewards = useCallback(async () => {
    const r = await fetch('/api/game/rewards');
    if (r.ok) setRewards((await r.json()).data);
  }, []);

  useEffect(() => { if (token) { loadMe(); loadDeck(); } }, [token, loadMe, loadDeck]);

  const onResolve = useCallback(
    async (card: DeckCard, action: SwipeAction) => {
      const r = await fetch('/api/game/swipe', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ actress_id: card.id, action, round_id: 'client' }),
      });
      if (!r.ok) return;
      const j = await r.json();
      setRoundEarned((v) => v + (j.points_delta || 0));
      setBalance(j.balance);
      if (j.matched) setMatchCard(card);
      setResolvedCount((c) => {
        const next = c + 1;
        if (next >= cards.length) setSettled(true);
        return next;
      });
    },
    [authHeaders, cards.length]
  );

  async function redeem(reward: Reward) {
    setBusyId(reward.id);
    try {
      const r = await fetch('/api/game/redeem', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ reward_id: reward.id }),
      });
      const j = await r.json();
      if (!r.ok) { alert(j.error || '兌換失敗'); return; }
      alert(`兌換成功！優惠碼：${j.code}`);
      loadMe(); loadRewards();
    } finally {
      setBusyId(null);
    }
  }

  if (!ready) return null;

  if (!token) {
    return (
      <main className="p-4 max-w-md mx-auto">
        <RegisterModal onDone={(t) => { localStorage.setItem(TOKEN_KEY, t); setToken(t); }} />
      </main>
    );
  }

  return (
    <main className="p-4 max-w-md mx-auto pb-28">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold text-text-primary">女優配對</h1>
        <div className="text-sm text-text-secondary">積分 <b className="text-[rgb(var(--color-wine))]">{balance}</b> ・ 連續 {streak} 日</div>
      </div>

      <SwipeDeck cards={cards} onResolve={onResolve} />

      <div className="mt-28 text-center">
        <button onClick={() => { setShowRewards((s) => !s); loadRewards(); }} className="text-sm text-[rgb(var(--color-wine))] underline">
          {showRewards ? '收起獎品' : '睇獎品／兌換 →'}
        </button>
      </div>

      {showRewards && (
        <div className="mt-4">
          {rewards.length ? (
            <RewardList rewards={rewards} balance={balance} onRedeem={redeem} busyId={busyId} />
          ) : (
            <p className="text-sm text-text-secondary">暫無獎品。</p>
          )}
        </div>
      )}

      {matchCard && <MatchOverlay card={matchCard} onClose={() => setMatchCard(null)} />}
      {settled && (
        <SettleSheet
          earned={roundEarned} balance={balance} streak={streak}
          onAgain={() => loadDeck()}
          onClose={() => { setSettled(false); setShowRewards(true); loadRewards(); }}
        />
      )}
    </main>
  );
}
```

- [ ] **Step 3: Build 通過**

Run: `npm run build`
Expected: build 成功，`/game` 出現喺 route 清單。

- [ ] **Step 4: Commit**

```bash
git add app/game/page.tsx app/game/GameClient.tsx
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 遊戲主頁 + client 流程（登記/swipe/結算/兌換）"
```

---

## Task 16: 導航入口（BottomNav / TopNav / 首頁 CTA）

**Files:**
- Modify: `components/BottomNav.tsx`
- Modify: `components/TopNav.tsx`
- Modify: `app/HomeClient.tsx`（加 CTA banner）

- [ ] **Step 1: 改 `components/BottomNav.tsx`**

將 `items` 加一項（放喺「比較」前），並將 `grid-cols-4` → `grid-cols-5`：

```tsx
import { Home, CalendarDays, GitCompareArrows, Newspaper, Heart } from 'lucide-react';

const items = [
  { href: '/', label: '首頁', icon: Home, match: (p: string) => p === '/' },
  { href: '/events', label: '活動', icon: CalendarDays, match: (p: string) => p.startsWith('/events') },
  { href: '/game', label: '配對', icon: Heart, match: (p: string) => p.startsWith('/game') },
  { href: '/news', label: '情報', icon: Newspaper, match: (p: string) => p.startsWith('/news') },
  { href: '/compare', label: '比較', icon: GitCompareArrows, match: (p: string) => p.startsWith('/compare') },
];
```

<div className="grid grid-cols-5 max-w-md mx-auto">

- [ ] **Step 2: 改 `components/TopNav.tsx`**

`items` 加項（放喺「女優情報」前）：

```tsx
{ href: '/game', label: '配對遊戲', match: (p: string) => p.startsWith('/game') },
```

- [ ] **Step 3: 首頁 CTA banner（`app/HomeClient.tsx`）**

喺主內容最頂加一段（用現有 Tailwind token；連去 `/game`）：

```tsx
import Link from 'next/link';

<Link
  href="/game"
  className="block mb-4 rounded-2xl p-4 bg-gradient-to-r from-[rgb(var(--color-wine))] to-[rgb(var(--color-nadeshiko))] text-white"
>
  <p className="font-bold">♥ 女優配對小遊戲</p>
  <p className="text-sm text-white/90">左滑右滑配對心水女優，儲分換優惠碼 →</p>
</Link>
```

- [ ] **Step 4: Build + 目測**

Run: `npm run build`
Expected: 成功。起 `npm run dev`，手機闊度見到 5 格 nav、桌面見到「配對遊戲」、首頁見到 banner，撳入去 `/game` 正常。

- [ ] **Step 5: Commit**

```bash
git add components/BottomNav.tsx components/TopNav.tsx app/HomeClient.tsx
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "feat(game): 加入遊戲導航入口（bottom/top nav + 首頁 CTA）"
```

---

## Task 17: 端到端驗收

**Files:** 無（驗證）

- [ ] **Step 1: 全部測試**

Run: `npm test`
Expected: date 測試 + game 測試全 pass。

- [ ] **Step 2: 端到端手動走一次（`npm run dev`）**

逐項對照 spec §13 驗收準則：
- [ ] 未登記 → 拿 deck / me / redeem 都 401。
- [ ] 登記 → 一輪出 12 張卡，優先有下場活動。
- [ ] Like → `following` 為 true；連環 like 到 40 分後 `points_delta` 變 0。
- [ ] Super Like → `vote_result: voted`（首投）、`matched: true`；本月已投後變 `skipped` 但仍加分。
- [ ] Super 每日第 4 次：`points_delta` 仍為 10（MVP 唔硬擋，靠前端限制；如要硬擋，見下方 note）。
- [ ] 兌換：分唔夠 409、成功出 code、同日再兌 409、`codes_left` 減 1。
- [ ] 手機 nav 5 格、桌面 nav 6 項、首頁 banner 正常。

> Note（Super 每日限次）：MVP 前端限制每日 3 次（`/api/game/me` 回 `superUsed/superLimit` 可作顯示）；若日後要伺服器硬擋，喺 swipe route 加 `if (action==='super' && stats.superCount >= SUPER_DAILY_LIMIT) delta = 0`。

- [ ] **Step 3: 最終 commit（如驗收有任何微調）**

```bash
git add -A
git -c user.name='Clawd Felix' -c user.email='clawdfelix@gmail.com' commit -m "chore(game): Phase 1 驗收微調"
```

---

## Self-Review 對照（spec §1–§13）

| Spec 要求 | 對應 Task |
|---|---|
| 三種動作（skip/like/super）語義 | Task 9 |
| Like=追蹤、Super=追蹤+通知+投票 | Task 9 |
| 配對（super 100% / like 20%） | Task 3, 9 |
| 積分 Like +2 / Super +10 / Like 封頂 40 | Task 3, 9 |
| 玩家身份 TG/IG/email | Task 4, 6 |
| 7 張表 | Task 2 |
| 卡池混合（活動優先+全庫補） | Task 8 |
| 即時抽碼 + 每日限額 | Task 11 |
| 獎品預入 | Task 10 |
| 我的配對 | Task 12 |
| 前端 swipe + 結算 + 兌換 | Task 13, 14, 15 |
| 導航入口（bottom 5 / top / CTA） | Task 16 |
| 連續日數 | Task 3, 7 |
| 驗收準則 | Task 17 |
| Phase 2（admin 後台） | 唔喺本計劃（另立 plan） |
