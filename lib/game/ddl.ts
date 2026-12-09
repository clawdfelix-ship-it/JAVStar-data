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
      tg_user_id    BIGINT,
      device_token  TEXT,
      ip_address    TEXT,
      status        TEXT NOT NULL DEFAULT 'active',
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS game_players_token_idx ON game_players(game_token)`;
  // Telegram Mini App 身份（統一錢包用）。舊庫補欄，新庫上面已建。
  await sql`ALTER TABLE game_players ADD COLUMN IF NOT EXISTS tg_user_id BIGINT`;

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
