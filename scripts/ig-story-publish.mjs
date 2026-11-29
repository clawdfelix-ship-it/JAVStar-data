#!/usr/bin/env node
/**
 * IG 限時動態（Stories）發佈器
 *
 * 與 feed 分開：Graph API 的 STORIES 媒體「不接受 caption」，故只有圖片。
 * 規格：建議 9:16；4:5 圖亦可通過（app 內上下留空，非全屏）。
 * 流程同 ig-publish.mjs：本地檔→Vercel Blob→STORIES container→輪詢→media_publish
 *
 * 用法：
 *   node scripts/ig-story-publish.mjs --account jching --image p.jpg [--dry-run]
 *   node scripts/ig-story-publish.mjs --image p.jpg --tag alice --tag bob
 *   node scripts/ig-story-publish.mjs --image p.jpg --tags-file tags.json   # [{username,...}] 或 ["alice"]
 * 憑證：IG_ACCOUNTS_FILE 環境變數指向登記庫；Blob token 由 .env.local 提供
 *
 * Story mention 用官方 user_tags（2025-07-09 起 image/video stories 支援）：
 *   user_tags=[{"username":"alice","x":0.5,"y":0.5}, ...]，直接用 username，唔使 resolve IG id。
 */
import { readFileSync, existsSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { put } from "@vercel/blob";
import { getAccount, graph } from "./lib/ig-accounts.mjs";

const DRY = process.argv.includes("--dry-run");
function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function args(name) {
  const out = [];
  for (let i = 0; i < process.argv.length; i++) if (process.argv[i] === name) out.push(process.argv[i + 1]);
  return out;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadEnvLocal() {
  const p = join(process.cwd(), ".env.local");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnvLocal();

async function ensurePublicUrl(fileOrUrl, prefix) {
  if (/^https?:\/\//.test(fileOrUrl)) return fileOrUrl;
  const p = resolve(fileOrUrl);
  if (!existsSync(p)) throw new Error(`搵唔到檔案：${p}`);
  if (!process.env.BLOB_READ_WRITE_TOKEN)
    throw new Error("缺 BLOB_READ_WRITE_TOKEN（.env.local），無法上傳本地檔案到 Blob");
  const pathname = `ig/${prefix}/${new Date().toISOString().slice(0, 10)}-story-${basename(p)}`;
  const blob = await put(pathname, readFileSync(p), {
    access: "public", allowOverwrite: true, token: process.env.BLOB_READ_WRITE_TOKEN,
  });
  console.log("☁️  Story Blob：", blob.url);
  return blob.url;
}

async function main() {
  const accountKey = arg("--account") || process.env.IG_ACCOUNT || "jching";
  const image = arg("--image");
  if (!image) throw new Error("要畀 --image <圖片>");
  const acc = getAccount(accountKey);
  const token = acc.page_token, ig = acc.ig_user_id;
  const prefix = acc.blob_prefix || accountKey;
  console.log(`🎯 Story 目標：${accountKey} → @${acc.ig_username}`);

  // mention usernames → user_tags（x/y 可選，默認放底部 handle 文字附近）
  let usernames = args("--tag");
  const tagsFile = arg("--tags-file");
  const tagPositions = {}; // username → {x,y}
  if (tagsFile) {
    const raw = JSON.parse(readFileSync(resolve(tagsFile), "utf8"));
    for (const item of Array.isArray(raw) ? raw : [raw]) {
      if (typeof item === "string") usernames.push(item);
      else if (item && item.username) {
        usernames.push(item.username);
        if (typeof item.x === "number") tagPositions[item.username] = { x: item.x, y: item.y };
      }
    }
  }
  usernames = [...new Set(usernames.map((u) => u.replace(/^@/, "")))];
  // Story 上限 26 個 user_tags
  if (usernames.length > 26) throw new Error(`user_tags ${usernames.length} 個超出 Story 上限 26`);
  const userTags = usernames.map((u) => {
    const pos = tagPositions[u] || { x: 0.5, y: 0.9 };
    return { username: u, x: pos.x, y: pos.y };
  });
  if (usernames.length) console.log(`🏷️  user_tags：${usernames.map((u) => "@" + u).join(" ")}`);

  const url = await ensurePublicUrl(image, prefix);
  const body = {
    access_token: token, image_url: url, media_type: "STORIES",
  };
  if (userTags.length) body.user_tags = JSON.stringify(userTags);
  const creationId = (await graph(`${ig}/media`, body, "POST")).id;
  console.log("story container:", creationId);

  for (let i = 0; i < 30; i++) {
    const st = await graph(creationId, { access_token: token, fields: "status_code,status" });
    process.stdout.write(`\rstatus [${i + 1}/30]: ${st.status_code}   `);
    if (st.status_code === "FINISHED") break;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED")
      throw new Error("story container 失敗：" + st.status);
    await sleep(2000);
  }
  process.stdout.write("\n");

  if (DRY) {
    console.log("🔒 dry-run：story container 就緒但冇公開發佈。id =", creationId);
    return;
  }
  const pub = await graph(`${ig}/media_publish`, { access_token: token, creation_id: creationId }, "POST");
  console.log("✅ Story 已發佈 media id:", pub.id, "（story 24h 後自動消失，無永久 permalink）");
}

main().catch((e) => { console.error("❌", e.message); process.exit(1); });
