# 女優配對小遊戲（Swipe Match）— 設計規格

**日期：** 2026-12-09
**專案：** JAVStar-data（`av-intelligence`，Vercel `jav-star-data` + Neon Postgres）
**狀態：** 待 Felix 審閱，未寫任何 production code
**方向：** 方案 A — 分層整合 + 分階段交付

---

## 1. 目標

喺現有情報平台加一個「交友 app 式」小遊戲：粉絲以左滑 skip、右滑 like、中間 super like 嘅方式
去「配對」女優。每日玩可以儲積分，積分可以即時兌換優惠碼／折扣碼。

**核心閉環：** 玩（swipe）→ 賺分（points）→ 換獎（redeem）。

**已拍板決策（Felix 2026-12-09）：**

| 決策點 | 結論 |
|---|---|
| 右滑 Like 之後 | ① 加入追蹤女優 ② 有「配對成功」概念 ③ Super Like 同時計入排名投票 |
| 玩家身份 | 綁 TG / IG / email（複用現有 fan 系統 `identity_key` 思路），可跨裝置 |
| 賺分機制 | Like 少分、Super Like 高分 |
| 獎品類型 | 優惠券 / 折扣碼 |
| 兌換流程 | 積分夠即時自動發碼（後台預先入好 code pool） |
| 卡池來源 | 混合：優先近期有活動女優，不足補全庫隨機 |
| 交付方式 | 先出本 spec，審閱通過先寫 code |

**數值參數（Felix 2026-12-09 確認，全部寫成常數方便調整）：**

| 參數 | 值 |
|---|---|
| 一輪卡數 | 12 張 |
| Super Like 每日次數 | 3 次 |
| Like 積分 | +2 |
| Super Like 積分 | +10 |
| Like 分每日封頂 | 40 分（即每日最多 20 個 Like 計分） |
| Like 配對成功機率 | 20%（Super Like 100%） |
| 每人每日兌換上限 | 1 次 |

---

## 2. 唔做嘅嘢（YAGNI / 風險）

- 唔做完整帳戶系統（帳密 / OAuth）——用輕量聯絡方法身份。
- 唔做 swipe 動畫庫（唔加 `react-tinder-card` 等依賴）——自製 pointer 手勢。
- 唔做即時聊天 / 訊息（配對只係娛樂 + 追蹤，唔係真人對話）。
- 唔做實體獎品物流。
- Phase 2 才做 admin 後台（獎品 / 發碼 / analytics / 排行榜）；Phase 1 code pool 用 script 預入。
- 唔改現有投票規則（每月每女優 1 票 / 每日 10 票維持不變）——Super Like 投票只係「借用」呢個機制。

---

## 3. 現成基建（實查確認，無需重建）

- **身份範式已有：** `app/api/follow/route.ts` 用 `identity_key`（`e:` email / `t:` tg / `i:` ig）做 upsert key，`fan_subscriptions` 已存聯絡方法。遊戲沿用同一命名。
- **投票 API 已有：** `app/api/actresses/[id]/vote/route.ts`，規則為 `UNIQUE(actress_id, ip, vote_month)`、每月每女優 1 票、每日每 IP 上限 `DAILY_VOTE_LIMIT = 10`；`vote_month` 以 `Asia/Hong_Kong` 時區計。
- **綜合分已有：** `app/api/actresses/route.ts` 用 `final_score = year_2026_events*0.7 + 本月票數*0.3`；女優卡資料欄位（`avatar_url`、`name_ja`、`year_2026_events`、下場活動）已現成。
- **IP / 鑑權工具：** `lib/client-ip.ts`（`getClientIp()`）、`lib/auth.ts`（`requireAdmin()`，header `x-admin-token`，fail-closed）。
- **DDL 冪等範式：** `lib/db`（Neon `sql` tagged template）、`/api/follow` module-level DDL guard、`scripts/migrate-*.ts` 用 `CREATE TABLE IF NOT EXISTS` 可重跑。
- **前端基建：** React 19 + SWR（`lib/swr.ts`）、Tailwind 主題 token、`BottomNav`（手機）/ `TopNav`（桌面）、`AgeGate`。
- **導航入口現況：** `BottomNav` 4 格（grid-cols-4）、`TopNav` 4 項。

---

## 4. 架構總覽

```
/game                    → 遊戲主頁（全屏卡堆 + 三個掣）
/game 內部 state          → 「結算」同「我的配對」以 overlay / section 呈現（Phase 1）
入口：
  - BottomNav 由 4 格 → 5 格（加「配對」，lucide 圖示）
  - TopNav 加一項
  - 首頁加 CTA banner

API：/api/game/*
玩家身份：game_players（identity_key + device_token）；前端持 game_token
動作整合：follow 邏輯、vote 邏輯（Super Like 用）
```

**玩家身份流程：**
1. 首次進入 `/game` 無 `game_token` → 彈輕量登記（TG / IG / email 任一）。
2. `POST /api/game/register` 建 / 取 `game_players`，回一個 `game_token`（random）。
3. 前端存 `game_token` 於 localStorage，之後每個 game API 帶 header `x-game-token`。
4. Server 由 token → `identity_key`，所有積分 / 次數 / 兌換綁 identity。

---

## 5. 核心玩法（Core loop）

- 進入時向 `GET /api/game/deck` 取一輪 12 張卡（混合：優先近期有活動，不足補全庫隨機）。
- 卡面：頭像 + 名（`name_ja` / `name_cn`）+ 年度活動數 +（如有）下場活動名 / 地區。
- 手勢（自製，`pointerdown/move/up`）：跟手拖曳 + 輕微旋轉；放開過閾值（例如水平位移 > 螢幕 30%）判定；未過閾值回彈。
- 三個掣：左 ✕ skip、中 ★ Super Like（每日限 3）、右 ♥ Like。
- 每 swipe 一個 POST `/api/game/swipe`，即時回 `{ points_delta, matched, vote_result, following }`。
- 配對動畫：Super Like 必中；Like 20% 機率顯示「佢都揀咗你 ♥」。
- 12 張清完 → 結算 overlay：今日得分、累計積分、連續日數、可兌換獎品入口。

---

## 6. 資料模型

migration 寫成 `scripts/migrate-game.ts`（`process.loadEnvFile()` + `CREATE TABLE IF NOT EXISTS`，冪等可重跑）。
若唔想另開 script，亦可仿 `/api/follow` 用 route 內 module-level DDL guard。兩者都做：script 供本機／首次建表，route 內兜底。

```sql
-- 玩家
CREATE TABLE IF NOT EXISTS game_players (
  id            BIGSERIAL PRIMARY KEY,
  identity_key  TEXT NOT NULL UNIQUE,          -- e:xxx / t:xxx / i:xxx
  email         TEXT,
  tg_handle     TEXT,
  ig_handle     TEXT,
  channel_pref  TEXT NOT NULL DEFAULT 'tg',    -- 首選聯絡渠道（發獎/通知用）
  game_token    TEXT NOT NULL UNIQUE,          -- 前端持 token
  device_token  TEXT,
  ip_address    TEXT,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_players_token_idx ON game_players(game_token);

-- 每次 swipe 記錄（analytics + 去重）
CREATE TABLE IF NOT EXISTS game_swipes (
  id            BIGSERIAL PRIMARY KEY,
  identity_key  TEXT NOT NULL,
  actress_id    TEXT NOT NULL,
  action        TEXT NOT NULL,                 -- skip / like / super
  round_id      TEXT,
  ip_address    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_swipes_id_idx    ON game_swipes(identity_key, created_at DESC);
CREATE INDEX IF NOT EXISTS game_swipes_act_idx   ON game_swipes(actress_id, action);

-- 積分帳本（append-only；餘額 = SUM(delta)）
CREATE TABLE IF NOT EXISTS game_point_ledger (
  id            BIGSERIAL PRIMARY KEY,
  identity_key  TEXT NOT NULL,
  delta         INTEGER NOT NULL,              -- 正=賺，負=兌換
  reason        TEXT NOT NULL,                 -- like / super / redeem / ...
  day_hk        DATE NOT NULL,                 -- Asia/Hong_Kong 當日（每日上限用）
  ref           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_ledger_id_idx  ON game_point_ledger(identity_key, day_hk);
CREATE INDEX IF NOT EXISTS game_ledger_day_idx ON game_point_ledger(identity_key, day_hk, reason);

-- 配對結果
CREATE TABLE IF NOT EXISTS game_matches (
  id            BIGSERIAL PRIMARY KEY,
  identity_key  TEXT NOT NULL,
  actress_id    TEXT NOT NULL,
  source        TEXT NOT NULL,                 -- super / like
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT game_match_unique UNIQUE (identity_key, actress_id)
);

-- 獎品定義
CREATE TABLE IF NOT EXISTS rewards (
  id            BIGSERIAL PRIMARY KEY,
  title         TEXT NOT NULL,
  description   TEXT,
  cost_points   INTEGER NOT NULL,
  active        BOOLEAN NOT NULL DEFAULT true,
  sort          INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 優惠碼 pool
CREATE TABLE IF NOT EXISTS reward_codes (
  id                BIGSERIAL PRIMARY KEY,
  reward_id         BIGINT NOT NULL REFERENCES rewards(id) ON DELETE CASCADE,
  code              TEXT NOT NULL UNIQUE,
  status            TEXT NOT NULL DEFAULT 'available',  -- available / issued
  assigned_identity TEXT,
  assigned_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reward_codes_pick_idx ON reward_codes(reward_id, status);

-- 兌換記錄
CREATE TABLE IF NOT EXISTS game_redemptions (
  id            BIGSERIAL PRIMARY KEY,
  identity_key  TEXT NOT NULL,
  reward_id     BIGINT NOT NULL REFERENCES rewards(id),
  code_id       BIGINT NOT NULL REFERENCES reward_codes(id),
  cost_points   INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_redemptions_id_idx ON game_redemptions(identity_key, created_at DESC);
```

設計說明：
- **積分用 append-only ledger**，唔存「餘額欄」——避免 race 同方便審計；餘額即時 `SUM(delta)`。
- `game_point_ledger.day_hk` 用香港日期，每日上限查足一條 query 就得。
- `game_matches` 有 UNIQUE，重複配對唔會爆。
- `reward_codes` 消耗式（`available` → `issued`），抽碼用 `FOR UPDATE SKIP LOCKED`。

---

## 7. API 設計

全部 `export const dynamic = 'force-dynamic'`。玩家身份由 header `x-game-token` 帶入。

### 7.1 `POST /api/game/register`
- body：`{ contact_type: 'tg'|'ig'|'email', contact, device_token? }`
- 驗證聯絡方法格式（email regex / TG handle `^@?[a-zA-Z0-9_]{4,}$` / IG handle）。
- `pickIdentity()`（複用 follow 邏輯：email > tg > ig）→ upsert `game_players`（已存在就更新 `last_seen_at` 並回原本 token）。
- 回 `{ game_token, points, player }`。

### 7.2 `GET /api/game/me`
- header `x-game-token` → 玩家資料 + 餘額（`SUM(delta)`）+ 今日已賺分 / Like 分 / Super 次數 + 連續日數。
- 連續日數定義：由 `game_point_ledger.day_hk` 嘅 distinct 日期，由今日往前數連續有活動嘅日數。

### 7.3 `GET /api/game/deck?size=12`
- 取一輪卡：優先「近期有活動」女優（`actress_events_count` 或 `events.date_iso >= CURRENT_DATE`），不足補全庫隨機（有 `avatar_url` 者）。
- 排除本輪 / 近期已 swipe 過嘅（用 `game_swipes` 近 N 日）。
- 回女優卡欄位（`id, name_ja, name_cn, avatar_url, year_2026_events, next_event_title/date`）。

### 7.4 `POST /api/game/swipe`
- body：`{ actress_id, action: 'skip'|'like'|'super', round_id? }`
- Server 流程（單一 transaction 範圍內盡量原子）：
  1. 寫 `game_swipes`。
  2. `skip`：完。
  3. `like`：follow upsert（複用 follow 邏輯 / `fan_subscriptions`）→ 若 `day_hk` 內 Like 分未達 40 → 寫 ledger `+2`（達頂就唔加，但照 follow）。
  4. `super`：follow upsert ＋（通知偏好 `region_pref=hk`）→ 寫 ledger `+10` → **投一票**（受現有每月 / 每日上限）；投票被拒（本月已投 / 達每日上限）唔算錯，回 `vote_result:'skipped'`。
  5. 配對判定：`super` 必中；`like` 以 20% 機率中 → 寫 `game_matches`（UNIQUE 衝突即已配對，視為已中）。
- 回 `{ points_delta, balance, matched, match_source?, following, vote_result }`。

### 7.5 `GET /api/game/rewards`
- 回 `active = true` 獎品清單 + `cost_points` + 剩餘碼數（可選）。

### 7.6 `POST /api/game/redeem`
- body：`{ reward_id }`
- 流程（transaction）：
  1. 檢查每人每日兌換上限（1 次）。
  2. 檢查餘額 `SUM(delta) >= cost_points`。
  3. `SELECT ... FROM reward_codes WHERE reward_id=$1 AND status='available' LIMIT 1 FOR UPDATE SKIP LOCKED`；冇 → 回「暫時兌完」（409）。
  4. 寫負數 ledger（`-cost_points`）。
  5. 更新 code → `issued` + `assigned_identity` / `assigned_at`。
  6. 寫 `game_redemptions`。
- 回 `{ code, reward }`。

### 7.7 `GET /api/game/matches`
- 回「我的配對」女優清單（join `actresses`）。

### 7.8（Phase 2）Admin
- `GET/POST /api/admin/game/rewards`、`GET/POST /api/admin/game/codes`（批量入碼）、`GET /api/admin/game/players`、`GET /api/admin/game/stats`。全部 `requireAdmin`。

錯誤碼：400 欄位問題、401 未登記 / token 無效、404 女優不存在、409 無碼可兌 / 已達每日兌換上限、429 每日 swipe 上限、500 兜底。

---

## 8. 積分規則 & 動作分工

| 動作 | follow | 港台場通知 | 正式投票 | 積分 | 配對 |
|---|---|---|---|---|---|
| 左滑 skip | ✗ | ✗ | ✗ | 0 | ✗ |
| 右滑 Like | ✓ | ✗ | ✗ | +2（每日封頂 40） | 20% |
| Super Like | ✓ | ✓ | ✓（受上限） | +10 | 100%（每日 3 次） |

- 常數集中喺 `lib/game/config.ts`：`ROUND_SIZE`、`SUPER_DAILY_LIMIT`、`LIKE_POINTS`、`SUPER_POINTS`、`LIKE_POINTS_DAILY_CAP`、`MATCH_RATE_LIKE`。
- 每日上限**伺服器端**計（唔信前端）；`day_hk` 以 `Asia/Hong_Kong` 為準（同 vote 一致）。

---

## 9. 兌換流程

積分夠 → 即時抽碼發出（見 7.6）。防濫用：
- 每人每日兌換上限 1 次。
- code pool 消耗式（每個 code 只能發一次）。
- 冇碼時優雅報錯，唔扣分。
- **交付方式**：兌換成功後 code 直接喺結算 / 兌換畫面即時顯示（同時喺 `game_redemptions` 留底，方便日後用同一 TG/IG/email 查詢）。Phase 1 唔另做 email / push 發送。
- Phase 1 用 `scripts/seed-game-rewards.ts` 預先入獎品 + 碼；Phase 2 由 admin 後台管理。

---

## 10. 前端 / UI

- 新頁 `app/game/page.tsx`（server）+ `app/game/GameClient.tsx`（client，React 19 + SWR）。
- 元件：`SwipeDeck.tsx`（卡堆 + 手勢）、`GameCard.tsx`（卡面）、`MatchOverlay.tsx`（配對動畫）、`SettleSheet.tsx`（結算）、`RewardList.tsx`（兌換）。
- 登記 modal：複用 `ActressSelectField` 以外嘅簡單表單風格；TG/IG/email 三選一 + 輸入。
- 動效：跟現有 `plans/000-motion-tokens.md` 嘅 token（spring / fade）。
- 響應式：手機優先全屏；桌面置中一張卡 + 側欄說明。
- 導航：`BottomNav` grid-cols-4 → 5（加「配對」）；`TopNav` 加一項；首頁加 CTA banner（`components/` 新增或複用 `AuctionPromoBanner` 風格）。

---

## 11. 安全 / 防刷

1. **身份**：TG/IG/email（`identity_key`）+ `game_token` + IP 三重。
2. **所有上限喺伺服器端**：Like 分封頂、Super 每日次數、每日兌換次數。
3. **投票借用**：Super Like 投正式票仍受現有每月 / 每日上限，唔會打爆排名。
4. **輸入收緊**：`actress_id` 必須真存在；`action` 白名單；`reward_id` 真存在。
5. **限流**：`GET /api/game/deck` 同 `POST /api/game/swipe` 可選加每 IP 頻率限制（沿用 fan 10 分鐘 N 宗思路）。
6. **隱私**：公開 API 唔回 IP / 完整聯絡方法。

---

## 12. 分階段交付

**Phase 1（完整玩樂閉環，可上線）**
1. `scripts/migrate-game.ts` 建 7 張表。
2. `lib/game/config.ts` 常數。
3. API 7.1–7.7。
4. 前端 `/game` + 元件 + 導航入口。
5. `scripts/seed-game-rewards.ts` 預入獎品 + 少量測試碼。
6. 本機 `npm run build` + 端到端手動測試。

**Phase 2（後台 + 數據）**
7. admin game 分頁（獎品 / 碼 / 玩家 / stats）。
8. 排行榜 / analytics。
9. 反刷強化（device fingerprint、code 用量告警）。

---

## 13. 驗收準則

- [ ] 未登記無法拿卡 / 賺分 / 兌換（401）。
- [ ] 一輪剛好 12 張；卡池優先近期有活動女優，不足時補全庫。
- [ ] Like 觸發 follow，且累計 Like 分到 40 後唔再加（照 follow）。
- [ ] Super Like 觸發 follow + 通知 + 投一票；本月已投 / 達每日上限時優雅略過投票，仍加分。
- [ ] 配對率：Super 100%、Like 約 20%；重複配對唔爆錯。
- [ ] 兌換：餘額唔夠 409、達每日上限 409、無碼 409；成功時扣分準確、code 只發一次。
- [ ] `game_point_ledger` 餘額與 `game_redemptions` 對帳一致。
- [ ] code pool 消耗後唔會重複發出（並發測試 `FOR UPDATE SKIP LOCKED`）。
- [ ] `BottomNav` 5 格喺手機、`TopNav` 新項喺桌面正常。
- [ ] 手機 swipe 手勢順暢（跟手 + 回彈），無明顯 lag。

---

## 14. 未做 / 後續

- swipe 動畫進階（堆疊 z-index 物理、卡片飛出曲線）。
- 女優「主動 like 你」嘅模擬廣播 / push 通知。
- 積分跨裝置同步以外嘅帳戶合併。
- 獎品庫存管理 / 自動補貨。
- 排行榜（地區 / 全站）。
