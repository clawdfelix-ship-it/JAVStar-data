// 2026-12-12/13 香港活動 C 款 Feed（1080×1350）— 白上咲花/西宮ゆめ/一乃あおい/Yoru+三位
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const FONT_DIR = `${process.env.HOME}/.hermes/fonts`;
const fonts = [
  { name: "Noto", data: readFileSync(`${FONT_DIR}/NotoSansTC-Regular.otf`), weight: 400 },
  { name: "Noto", data: readFileSync(`${FONT_DIR}/NotoSansTC-Bold.otf`), weight: 700 },
];
const W = 1080, H = 1350;
const C = { gold: "#F0C078", rose: "#C75B5B", cream: "#F0F0D8" };
const h = (t, p = {}, ...c) => ({ type: t, props: { ...p, children: c.flat() } });

// orgTag: 燒入海報底部；handle 未查證前先用主辦名（唔寫 @，發佈前必須換成已核實 handle）
const posts = [
  {
    file: "C_dec12_shirakami_emika.png",
    imgId: "646601",
    name: "白上咲花",
    romaji: "白上咲花 · Shirakami Emika",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港攝影會" },
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港見面會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港攝影會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @sixtoy6　·　@emika_shirakami",
    actressHandle: "emika_shirakami",
  },
  {
    file: "C_dec12_nishimiya_yume.png",
    imgId: "973203",
    name: "西宮ゆめ",
    romaji: "西宮夢 · Nishimiya Yume",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港見面會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @avkonger　·　@nishimiya_yume",
    actressHandle: "nishimiya_yume",
  },
  {
    file: "C_dec12_ichino_aoi.png",
    imgId: "280872",
    name: "一乃あおい",
    romaji: "一乃葵 · Ichino Aoi",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港見面會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @fanzo_limited　·　@ichino_aoi",
    actressHandle: "ichino_aoi",
  },
  {
    file: "C_dec12_yakino_marina.png",
    imgId: "334346",
    name: "役野満里奈",
    romaji: "役野滿里奈 · Yakino Marina",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港攝影會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @yoru.event　·　@marina_yakuno",
    actressHandle: "marina_yakuno",
  },
  {
    file: "C_dec12_sakura_yuno.png",
    imgId: "538781",
    name: "桜ゆの",
    romaji: "櫻柚乃 · Sakura Yuno",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港攝影會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @yoru.event　·　@yunodayou._.u",
    actressHandle: "yunodayou._.u",
  },
  {
    file: "C_dec12_okui_chiharu.png",
    imgId: "573711",
    name: "奥井千晴",
    romaji: "奧井千晴 · Okui Chiharu",
    badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.12", wd: "六", time: "時間待公布", kind: "香港攝影會" },
      { date: "12.13", wd: "日", time: "時間待公布", kind: "香港見面會" },
    ],
    note: "兩日限定　·　場地及票務詳情見主辦公布",
    orgLine: "主辦 @yoru.event　·　@okui_chiharu0",
    actressHandle: "okui_chiharu0",
  },
];

function Row(r) {
  return h("div", { style: {
    display: "flex", alignItems: "center",
    background: "rgba(255,255,255,0.08)",
    border: "1.5px solid rgba(240,192,120,0.55)", borderRadius: 12,
    padding: "11px 20px", marginBottom: 10 } },
    h("div", { style: { display: "flex", alignItems: "baseline", minWidth: 128 } },
      h("div", { style: { fontSize: 29, fontWeight: 700, color: C.gold } }, r.date),
      h("div", { style: { fontSize: 17, fontWeight: 700, color: "#D8C8A8", marginLeft: 6 } }, `(${r.wd})`)),
    h("div", { style: { width: 1.5, height: 32, background: "rgba(216,200,168,0.3)", marginRight: 15 } }),
    h("div", { style: { display: "flex", flexDirection: "column", flex: 1 } },
      h("div", { style: { fontSize: 23, fontWeight: 700, color: C.cream } }, r.kind),
      h("div", { style: { fontSize: 15, fontWeight: 400, color: "#D8C8A8", marginTop: 2 } }, r.time)));
}

for (const post of posts) {
  const PROMO = join(process.cwd(), "public/actress-promos", `${post.imgId}.jpg`);
  const photo = existsSync(PROMO)
    ? `data:image/jpeg;base64,${readFileSync(PROMO).toString("base64")}` : null;

  const tree = h("div", { style: { width: W, height: H, position: "relative", fontFamily: "Noto", background: "#000", overflow: "hidden" } },
    photo
      ? h("img", { src: photo, width: W, height: H, style: { position: "absolute", top: 0, left: 0, objectFit: "cover", objectPosition: "top center" } })
      : h("div", { style: { position: "absolute", inset: 0, background: "linear-gradient(160deg,#F0C078,#A87850)" } }),
    h("div", { style: { position: "absolute", left: 0, right: 0, bottom: 0, height: 880,
      background: "linear-gradient(180deg, rgba(20,14,4,0) 0%, rgba(20,14,4,0.62) 26%, rgba(20,14,4,0.96) 100%)" } }),
    h("div", { style: { position: "absolute", top: 48, left: 56, padding: "9px 20px", borderRadius: 999, background: C.gold } },
      h("div", { style: { fontSize: 19, fontWeight: 700, color: "#1A1208", letterSpacing: 2 } }, "JCHING 活動快訊")),
    h("div", { style: { position: "absolute", top: 48, right: 56, padding: "9px 20px", borderRadius: 999, background: "rgba(199,91,91,0.95)" } },
      h("div", { style: { fontSize: 19, fontWeight: 700, color: "#fff" } }, post.badge)),
    h("div", { style: { position: "absolute", left: 56, right: 56, bottom: 44, display: "flex", flexDirection: "column" } },
      h("div", { style: { fontSize: 60, fontWeight: 700, color: C.gold, letterSpacing: 1, lineHeight: 1 } }, post.name),
      h("div", { style: { fontSize: 26, fontWeight: 700, color: C.cream, marginTop: 10 } }, post.romaji),
      h("div", { style: { width: 64, height: 4, background: C.rose, borderRadius: 2, marginTop: 15 } }),
      h("div", { style: { marginTop: 16 } }, ...post.rows.map(Row)),
      h("div", { style: { fontSize: 15, color: "#D8C8A8", marginTop: 2, paddingLeft: 4 } }, post.note),
      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 13 } },
        h("div", { style: { fontSize: 16, color: "#D8C8A8" } }, post.orgLine),
        h("div", { style: { fontSize: 16, fontWeight: 700, color: C.gold } }, "@jching.calendar")),
    ));

  const svg = await satori(tree, { width: W, height: H, fonts });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
  const out = `${process.env.HOME}/JAVStar/shared/artifacts/ig-posts/${post.file}`;
  writeFileSync(out, png);
  console.log("saved", post.file, png.length, photo ? "(promo相)" : "(⚠️無相，用漸層佔位)");
}
