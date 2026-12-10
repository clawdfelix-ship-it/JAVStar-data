// 2026-12 香港活動（12/19-20 + 12/26-27）C 款 Feed（1080×1350）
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

// rows: date/wd/kind；time 統一「時間待公布」（DB teaser 無時段）
const posts = [
  {
    file: "C_dec19_arimura_nozomi.png", imgId: "437257",
    name: "有村のぞみ", romaji: "有村希 · Arimura Nozomi", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.19", wd: "六", kind: "香港攝影會" },
      { date: "12.20", wd: "日", kind: "香港見面會" },
    ],
    orgLine: "主辦 @yoru.event　·　@nozomi__arimura",
  },
  {
    file: "C_dec19_mitsu_konoha.png", imgId: "283996",
    name: "蜜このは", romaji: "蜜木葉 · Mitsu Konoha", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.19", wd: "六", kind: "香港見面會" },
      { date: "12.20", wd: "日", kind: "香港見面會" },
    ],
    orgLine: "主辦 @projecthikarihk　·　@mitsu_konoha",
  },
  {
    file: "C_dec19_aoba_haru.png", imgId: "310067",
    name: "青葉はる", romaji: "青葉春 · Aoba Haru", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.19", wd: "六", kind: "香港見面會" },
      { date: "12.20", wd: "日", kind: "香港見面會" },
    ],
    orgLine: "主辦 @projecthikarihk　·　@harururu_oo",
  },
  {
    file: "C_dec26_yamada_suzuna.png", imgId: "469926",
    name: "山田鈴奈", romaji: "山田鈴奈 · Yamada Suzuna", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.26", wd: "六", kind: "香港粉絲見面會" },
      { date: "12.27", wd: "日", kind: "香港粉絲見面會" },
    ],
    orgLine: "主辦 @ja.vstar.meet　·　@suzuna_yamada",
  },
  {
    file: "C_dec26_seino_saki.png", imgId: "831419",
    name: "清野咲", romaji: "清野咲 · Seino Saki", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.26", wd: "六", kind: "香港粉絲見面會" },
      { date: "12.27", wd: "日", kind: "香港粉絲見面會" },
    ],
    orgLine: "主辦 @ja.vstar.meet　·　@saki.seino",
  },
  {
    file: "C_dec26_kaede_karen.png", imgId: "545516",
    name: "楓カレン", romaji: "楓花戀 · Kaede Karen", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.26", wd: "六", kind: "香港見面會" },
      { date: "12.27", wd: "日", kind: "香港見面會" },
    ],
    orgLine: "主辦 @avkonger　·　@kaedekaren0825",
  },
  {
    file: "C_dec26_jinguji_nao.png", imgId: "211419",
    name: "神宮寺ナオ", romaji: "神宮寺奈緒 · Jinguji Nao", badge: "✦ 蒞臨香港",
    rows: [
      { date: "12.26", wd: "六", kind: "香港攝影會／見面會" },
      { date: "12.27", wd: "日", kind: "香港攝影會／見面會" },
    ],
    orgLine: "主辦 @sixtoy6　·　@jinguji_nao_official",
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
      h("div", { style: { fontSize: 15, fontWeight: 400, color: "#D8C8A8", marginTop: 2 } }, "時間待公布")));
}

for (const post of posts) {
  const PROMO = join(process.cwd(), "public/actress-promos", `${post.imgId}.jpg`);
  const photo = existsSync(PROMO)
    ? `data:image/jpeg;base64,${readFileSync(PROMO).toString("base64")}` : null;

  const tree = h("div", { style: { width: W, height: H, position: "relative", fontFamily: "Noto", background: "#000", overflow: "hidden" } },
    photo
      ? h("img", { src: photo, width: W, height: H, style: { position: "absolute", top: 0, left: 0, objectFit: "cover", objectPosition: "top center" } })
      : h("div", { style: { position: "absolute", inset: 0, background: "linear-gradient(160deg,#F0C078,#A87850)" } }),
    h("div", { style: { position: "absolute", left: 0, right: 0, bottom: 0, height: 820,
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
      h("div", { style: { fontSize: 15, color: "#D8C8A8", marginTop: 2, paddingLeft: 4 } }, "兩日限定　·　場地及票務詳情見主辦公布"),
      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 13 } },
        h("div", { style: { fontSize: 15, color: "#D8C8A8" } }, post.orgLine),
        h("div", { style: { fontSize: 16, fontWeight: 700, color: C.gold } }, "@jching.calendar")),
    ));

  const svg = await satori(tree, { width: W, height: H, fonts });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
  const out = `${process.env.HOME}/JAVStar/shared/artifacts/ig-posts/${post.file}`;
  writeFileSync(out, png);
  console.log("saved", post.file, png.length, photo ? "(相)" : "(⚠️無相)");
}
