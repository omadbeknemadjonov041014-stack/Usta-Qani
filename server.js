"use strict";
// Usta Topish — bitta fayl: server + ichiga joylangan sayt. Tashqi kutubxona kerak emas (faqat Node 18+).
const http = require("http"), fs = require("fs"), path = require("path");
const PORT = process.env.PORT || 3000;
// BAZA: Supabase (bepul, doimiy) yoki, u sozlanmagan bo‘lsa, lokal fayl (faqat kompyuterda sinash uchun).
const SB_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, ""), SB_KEY = process.env.SUPABASE_KEY || "";
const USE_SB = !!(SB_URL && SB_KEY);
const DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const FILE = path.join(DIR, "ustalar.json"), BAK = FILE + ".bak";
// Yangi kalitlar (sb_secret_...) faqat apikey sarlavhasida yuboriladi; eski JWT kalit (service_role) ikkalasida ham.
const sbH = SB_KEY.startsWith("sb_") ? { apikey: SB_KEY, "Content-Type": "application/json" } : { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };
let DB = [], loaded = false;

function readJson(f) { try { const a = JSON.parse(fs.readFileSync(f, "utf8")); return Array.isArray(a) ? a : null; } catch (e) { return null; } }
function saveFile(arr) {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(arr));
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, BAK);
  fs.renameSync(tmp, FILE);
}
async function load() {
  if (USE_SB) {
    const r = await fetch(SB_URL + "/rest/v1/ustalar?select=*&order=t.asc&limit=100000", { headers: sbH });
    if (!r.ok) throw new Error("Supabase o‘qish xatosi: " + r.status);
    DB = await r.json();
  } else {
    fs.mkdirSync(DIR, { recursive: true });
    DB = readJson(FILE) || readJson(BAK) || [];
  }
  loaded = true;
  console.log("Baza: " + (USE_SB ? "Supabase" : FILE) + ", ustalar: " + DB.length);
}
if (USE_SB) console.log("Supabase manzili: " + SB_URL + " | kalit turi: " + (SB_KEY.startsWith("sb_secret_") ? "sb_secret" : SB_KEY.startsWith("sb_publishable_") ? "PUBLISHABLE (noto‘g‘ri, Secret kerak)" : SB_KEY.startsWith("eyJ") ? "JWT" : "NOMA’LUM"));
(function tryLoad() { load().catch(e => { console.error("Supabase'ga ulanib bo‘lmadi:", e.message, e.cause ? (e.cause.code || e.cause.message) : ""); setTimeout(tryLoad, 5000); }); })();
async function insert(rec) {
  if (!USE_SB) { saveFile(DB.concat(rec)); return; }
  const r = await fetch(SB_URL + "/rest/v1/ustalar", { method: "POST", headers: { ...sbH, Prefer: "return=minimal" }, body: JSON.stringify(rec) });
  if (r.status === 409) { const e = new Error("dup"); e.dup = true; throw e; }
  if (!r.ok) throw new Error("Supabase yozish xatosi: " + r.status + " " + await r.text());
}
// Mijozlarga aniq uy manzili ketmasligi uchun koordinata ~100 m aniqlikkacha yaxlitlanadi.
const r3 = x => Math.round(x * 1000) / 1000;
const pub = m => ({ id: m.id, cat: m.cat, name: m.name, phone: m.phone, tg: m.tg, lat: r3(m.lat), lng: r3(m.lng), rating: null, free: true, v: false });

const hits = new Map();
function limited(ip) {
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 36e5);
  if (a.length >= 20) { hits.set(ip, a); return true; }
  a.push(now); hits.set(ip, a); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 36e5)) hits.delete(k); }, 6e5).unref();

const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const send = (c, body, type) => {
    res.writeHead(c, { "Content-Type": type || "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  if (req.method === "GET" && (url === "/" || url === "/index.html")) return send(200, HTML, "text/html; charset=utf-8");
  if (req.method === "GET" && url === "/api/ustalar") return loaded ? send(200, DB.map(pub)) : send(503, { xato: "Yuklanmoqda" });
  if (req.method === "GET" && url === "/healthz") {
    (USE_SB ? fetch(SB_URL + "/rest/v1/ustalar?select=id&limit=1", { headers: sbH }).then(r => r.ok) : Promise.resolve(true))
      .catch(() => false).then(ok => send(ok ? 200 : 503, { ok, n: DB.length, baza: USE_SB ? "supabase" : "fayl" }));
    return;
  }
  if (req.method === "POST" && url === "/api/ustalar") {
    const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress;
    let b = "";
    req.on("data", c => { b += c; if (b.length > 1e4) req.destroy(); });
    req.on("end", async () => {
      if (limited(ip)) return send(429, { xato: "Juda ko’p urinish. Birozdan keyin qayta urinib ko’ring." });
      let j; try { j = JSON.parse(b); } catch (e) { return send(400, { xato: "Noto’g’ri so’rov" }); }
      const cat = Number(j.cat);
      if (!Number.isInteger(cat) || cat < 0 || cat > 63) return send(400, { xato: "Usta turi noto’g’ri" });
      const name = String(j.name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
      if (name.length < 2) return send(400, { xato: "Ismni kiriting" });
      let d = String(j.phone || "").replace(/\D/g, ""); if (d.length === 9) d = "998" + d;
      if (!/^998\d{9}$/.test(d)) return send(400, { xato: "Telefon raqami noto’g’ri" });
      const phone = `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
      let tg = String(j.tg || "").trim().replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, "");
      if (tg && !/^[A-Za-z0-9_]{4,32}$/.test(tg)) return send(400, { xato: "Telegram nomi noto’g’ri" });
      const lat = Number(j.lat), lng = Number(j.lng);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) return send(400, { xato: "Joylashuv noto’g’ri" });
      if (DB.some(m => m.phone === phone && m.cat === cat)) return send(409, { xato: "Bu raqam shu bo’limda allaqachon ro’yxatda" });
      const rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cat, name, phone, tg, lat, lng, t: Date.now() };
      if (!loaded) return send(503, { xato: "Server ishga tushmoqda, birozdan keyin urinib ko’ring" });
      try { await insert(rec); } catch (e) {
        if (e.dup) return send(409, { xato: "Bu raqam shu bo’limda allaqachon ro’yxatda" });
        console.error(e); return send(500, { xato: "Saqlashda xatolik" });
      }
      DB.push(rec);
      send(201, pub(rec));
    });
    return;
  }
  send(404, { xato: "Topilmadi" });
});

const HTML = String.raw`<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<title>Usta Topish</title>
<meta name="claude:search" content="Usta Topish: O’zbekiston bo’yicha ustalarni topish ilovasi. Santexnik, elektrik, ta’mirchi kabi bo’limlarni tanlab, yaqin ustalarning ismi, telefoni va masofasini ko’rasiz. Usta sifatida ro’yxatdan o’tish bo’limi bor. Premium, shishasimon (glass) mobil dizayn.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700;800&display=swap">
<style>
:root{--bg:#f2f0ea;--s:rgba(255,255,255,.7);--sb:rgba(30,30,90,.09);--tx:#12142b;--mu:#666c8a;--a:#6a5cff;--b:#00bcd8;--g:#c98a1c;--ok:#12a366;--sh:0 12px 40px rgba(30,30,90,.12);--grid:rgba(30,30,90,.05);box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#060916;--s:rgba(255,255,255,.055);--sb:rgba(255,255,255,.1);--tx:#eef0ff;--mu:#8a92b9;--g:#f5c26b;--ok:#3fe0a0;--sh:0 12px 40px rgba(0,0,0,.5);--grid:rgba(255,255,255,.04)}}
:root[data-theme="dark"]{--bg:#060916;--s:rgba(255,255,255,.055);--sb:rgba(255,255,255,.1);--tx:#eef0ff;--mu:#8a92b9;--g:#f5c26b;--ok:#3fe0a0;--sh:0 12px 40px rgba(0,0,0,.5);--grid:rgba(255,255,255,.04)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{scroll-padding-top:env(safe-area-inset-top,0px)}
body{margin:0;background:var(--bg);color:var(--tx);font-family:Manrope,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;min-height:100vh;overflow-x:hidden}
body:before{content:"";position:fixed;inset:0;z-index:0;background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:34px 34px;-webkit-mask:radial-gradient(ellipse at 50% 0,#000,transparent 75%);mask:radial-gradient(ellipse at 50% 0,#000,transparent 75%)}
.au{position:fixed;border-radius:50%;filter:blur(80px);z-index:0;opacity:.45;animation:fl 16s ease-in-out infinite}
.a1{width:320px;height:320px;background:var(--a);top:-120px;left:-80px}
.a2{width:300px;height:300px;background:var(--b);top:30%;right:-140px;animation-delay:-6s;opacity:.3}
.a3{width:260px;height:260px;background:var(--g);bottom:-100px;left:10%;animation-delay:-11s;opacity:.18}
@keyframes fl{50%{transform:translate(50px,60px) scale(1.2)}}
.app{position:relative;z-index:1;max-width:560px;margin:0 auto;padding:16px 16px 110px}
.gl{background:var(--s);border:1px solid var(--sb);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);box-shadow:var(--sh)}
.hero{border-radius:28px;padding:24px 20px 18px;position:relative;overflow:hidden;animation:up .7s both}
.hero:after{content:"";position:absolute;inset:0;border-radius:28px;padding:1px;background:linear-gradient(135deg,var(--a),transparent 40%,var(--g));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.eye{font-size:11px;letter-spacing:.2em;font-weight:800;color:var(--g)}
.hero h1{margin:8px 0 8px;font-size:31px;line-height:1.1;font-weight:800;letter-spacing:-.02em}
.hero h1 span{background:linear-gradient(90deg,var(--a),var(--b));-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p{margin:0;color:var(--mu);font-size:14px;line-height:1.5}
.loc{margin-top:14px;display:inline-flex;gap:8px;align-items:center;padding:9px 14px;border-radius:99px;font:700 12.5px Manrope,system-ui;cursor:pointer;color:var(--tx);border:1px solid var(--sb);background:var(--s)}
.loc i{width:8px;height:8px;border-radius:50%;background:var(--g);box-shadow:0 0 0 0 var(--g);animation:pd 2s infinite}
.loc.on i{background:var(--ok);--c:var(--ok)}
@keyframes pd{70%{box-shadow:0 0 0 9px transparent}}
.st{display:grid;grid-template-columns:repeat(3,1fr);margin-top:18px;border-top:1px solid var(--sb);padding-top:14px}
.st div{text-align:center}.st b{display:block;font-size:22px;font-weight:800}.st small{color:var(--mu);font-size:11.5px}
.srch{display:flex;align-items:center;gap:10px;border-radius:18px;padding:0 16px;margin:16px 0 8px;color:var(--mu);animation:up .7s .1s both}
input,select{width:100%;padding:14px 4px;border:0;background:none;color:var(--tx);font:600 15px Manrope,system-ui;outline:none}
select option{color:#111}
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:18px 4px 10px;font-weight:800;font-size:17px}
.sh small{color:var(--mu);font-weight:600;font-size:12px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.cat{--x:50%;--y:0%;border-radius:22px;padding:14px 6px 12px;text-align:center;cursor:pointer;color:var(--tx);font:700 12px/1.25 Manrope,system-ui;animation:up .55s both;transition:transform .25s,border-color .25s;position:relative;overflow:hidden;min-height:112px}
.cat:before{content:"";position:absolute;inset:0;background:radial-gradient(120px circle at var(--x) var(--y),hsl(var(--h) 90% 60%/.28),transparent 70%);opacity:0;transition:.3s}
.cat:hover{transform:translateY(-4px);border-color:hsl(var(--h) 90% 60%/.6)}.cat:hover:before{opacity:1}.cat:active{transform:scale(.95)}
.ic{width:46px;height:46px;margin:0 auto 9px;border-radius:15px;display:grid;place-items:center;color:hsl(var(--h) 95% 62%);background:linear-gradient(145deg,hsl(var(--h) 90% 60%/.25),hsl(var(--h) 90% 60%/.04));border:1px solid hsl(var(--h) 90% 60%/.35);position:relative;transition:transform .3s}
.cat:hover .ic{transform:rotate(-8deg) scale(1.08)}
.cat small{display:block;margin-top:3px;color:var(--mu);font-weight:600;font-size:10.5px}
@keyframes up{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:none}}
.top{display:flex;align-items:center;gap:12px;margin:6px 0 14px}
.top h2{margin:0;font-size:21px;font-weight:800;flex:1;letter-spacing:-.01em}
.rnd{width:42px;height:42px;border-radius:14px;display:grid;place-items:center;cursor:pointer;color:var(--tx);border:1px solid var(--sb);background:var(--s);flex:none}
.chips{display:flex;gap:8px;overflow-x:auto;padding:2px 0 12px;scrollbar-width:none}
.chip{flex:none;padding:9px 15px;border-radius:99px;border:1px solid var(--sb);background:var(--s);color:var(--mu);font:700 12.5px Manrope,system-ui;cursor:pointer;transition:.2s}
.chip.on{background:linear-gradient(135deg,var(--a),var(--b));color:#fff;border-color:transparent;box-shadow:0 6px 18px rgba(106,92,255,.4)}
.m{border-radius:24px;padding:16px;margin-bottom:12px;animation:up .55s both;position:relative;overflow:hidden}
.mh{display:flex;gap:13px;align-items:center}
.av{width:54px;height:54px;border-radius:50%;padding:2.5px;background:conic-gradient(from 200deg,var(--a),var(--b),var(--g),var(--a));flex:none}
.av span{display:grid;place-items:center;width:100%;height:100%;border-radius:50%;background:var(--bg);font-weight:800;font-size:20px}
.mn{font-weight:800;font-size:16px;display:flex;align-items:center;gap:6px}
.vf{color:var(--b);display:inline-flex}
.mi{display:flex;gap:10px;align-items:center;margin-top:5px;color:var(--mu);font-size:12.5px;font-weight:600}
.mi .s{color:var(--g);display:inline-flex;align-items:center;gap:3px}
.dt{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--ok);margin-right:4px}.dt.bz{background:#ff9f1a}
.km{margin-left:auto;text-align:right;font-weight:800;font-size:15px;white-space:nowrap}
.km small{display:block;color:var(--mu);font-weight:600;font-size:10.5px}
.bar{height:4px;border-radius:9px;background:var(--sb);margin:14px 0 4px;overflow:hidden}
.bar i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,var(--a),var(--b));animation:gr 1s both}
@keyframes gr{from{width:0}}
.ph{font-size:13px;color:var(--mu);font-weight:700;margin-top:8px;letter-spacing:.02em}
.row{display:flex;gap:9px;margin-top:12px}
.btn{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;text-decoration:none;border:0;padding:13px;border-radius:16px;font:800 14px Manrope,system-ui;cursor:pointer;color:#fff;background:linear-gradient(135deg,var(--a),var(--b));box-shadow:0 8px 22px rgba(106,92,255,.35);transition:transform .2s}
.btn:active{transform:scale(.96)}
.btn.o{background:var(--s);color:var(--tx);box-shadow:none;border:1px solid var(--sb)}
.btn.big{width:100%;padding:16px;font-size:16px;margin-top:6px}
.nav{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom,0px));display:flex;gap:4px;padding:6px;border-radius:99px;z-index:5}
.nav button{display:flex;align-items:center;gap:8px;border:0;background:none;color:var(--mu);padding:12px 20px;border-radius:99px;font:800 13.5px Manrope,system-ui;cursor:pointer;transition:.3s}
.nav button.on{background:linear-gradient(135deg,var(--a),var(--b));color:#fff;box-shadow:0 6px 18px rgba(106,92,255,.45)}
.fm{border-radius:26px;padding:18px;animation:up .6s both}
.pg{height:5px;border-radius:9px;background:var(--sb);overflow:hidden;margin-bottom:6px}.pg i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--a),var(--b),var(--g));transition:width .5s}
label{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--mu);margin:16px 0 4px;font-weight:800}
.fi{border-bottom:1.5px solid var(--sb);transition:.25s}.fi:focus-within{border-color:var(--a)}
.lb{width:100%;display:flex;align-items:center;gap:14px;padding:16px;border-radius:20px;border:1.5px dashed var(--sb);background:none;color:var(--tx);font:700 14px Manrope,system-ui;cursor:pointer;text-align:left;margin-top:4px}
.lb.on{border:1.5px solid var(--ok);background:rgba(18,163,102,.1)}
.lb .r{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:linear-gradient(135deg,var(--a),var(--b));color:#fff;flex:none}
.lb.on .r{background:var(--ok)}.lb small{display:block;color:var(--mu);font-weight:600;margin-top:2px;font-size:12px}
.empty{text-align:center;color:var(--mu);padding:34px 10px;font-weight:600}
.toast{position:fixed;top:calc(14px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);background:linear-gradient(135deg,var(--a),var(--b));color:#fff;padding:13px 20px;border-radius:16px;z-index:9;font-weight:800;font-size:14px;animation:up .3s both;max-width:90%;box-shadow:var(--sh)}
</style>
</head>
<body>
<div class="au a1"></div><div class="au a2"></div><div class="au a3"></div>
<div class="app" id="app"></div>
<div class="nav gl"><button id="n1" class="on"></button><button id="n2"></button></div>
<script>
// DIQQAT: bo’limlar tartibini o’zgartirmang, yangisini faqat OXIRIGA qo’shing (saqlangan ustalar raqam bo’yicha bog’langan).
var N=["Yuk tashish","Santexnik","Elektrik","Ta’mirchi (remont)","Qurilish ustasi","Konditsioner ustasi","Maishiy texnika","Payvandchi","Duradgor","Plitkachi","Malyar (bo’yoqchi)","Gipsokarton","Tom yopuvchi","Deraza va eshik","Mebel ustasi","Qulf ustasi","Gaz ustasi","Isitish tizimi","Kompyuter ustasi","Telefon ustasi","Televizor ustasi","Kamera va signalizatsiya","Wi‑Fi va internet","Avto elektrik","Avtomexanik","Vulkanizatsiya","Kuzov ustasi","Tikuvchi","Poyabzal ustasi","Soatsoz","Bog’bon","Tozalash xizmati"];
var P=["M2 6h12v10H2zM14 9h4l4 4v3h-8zM6 17.5v.01M18 17.5v.01","M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z","M13 2 4 14h7l-1 8 9-12h-7z","M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6","M3 5h18v14H3zM3 12h18M9 5v7M15 12v7","M12 2v20M4 7l16 10M20 7 4 17","M5 3h14v18H5zM5 8h14M12 18a4 4 0 1 0 0-8 4 4 0 0 0 0 8z","M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z","M3 17 17 3l4 4L7 21H3zM13 7l4 4","M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z","M18 3 9 12l3 3 9-9zM9 12c-3 0-5 2-5 5 0 2-1 3-1 3 4 1 8 0 8-4","M12 3 3 8l9 5 9-5zM3 13l9 5 9-5","M2 12 12 4l10 8M5 11v9h14v-9","M4 3h16v18H4zM12 3v18M4 12h16","M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2zM6 18v2M18 18v2","M15.5 8.5h.01M21 8a6 6 0 1 1-11.5 2.5L3 17v4h4v-2h2v-2h2l1.5-1.5","M8 3h8v3a4 4 0 0 1 4 4v9H4v-9a4 4 0 0 1 4-4zM8 3v3","M4 6h16v12H4zM8 6v12M12 6v12M16 6v12","M4 5h16v11H4zM2 20h20","M7 2h10v20H7zM11 18h2","M3 6h18v12H3zM8 21h8","M3 8h12v8H3zM15 11l6-3v8l-6-3","M2 9a15 15 0 0 1 20 0M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M12 20h.01","M3 7h18v12H3zM7 4v3M17 4v3M8 13h4M10 11v4","M15 5a4 4 0 0 0-4 5L3 18l3 3 8-8a4 4 0 0 0 5-4l-3 3-3-1-1-3z","M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z","M3 14l2-5a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 5v4H3zM3 14h18M7 18v2M17 18v2","M4 20 20 4M8 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM10 11l10 8","M3 17V7l5 3 4 1c3 0 5 2 9 3v3zM3 20h18","M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2","M5 19C5 9 10 4 20 4c0 10-5 15-15 15zM5 19l8-8","M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"];
var U={pin:"M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",ph:"M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",tg:"M21 3 3 10.5l6 2.5 2 6 3-4 5 4zM9 13l12-10",se:"M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5",st:"M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.2l-5.5 3 1-6.2L3 9.6l6.2-.9z",ck:"M5 12.5l4.5 4.5L19 7",bk:"M15 5l-7 7 7 7",us:"M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0",tg2:"M12 2l2.4 2.2 3.200-.4.800 3.100 2.800 1.700-1.100 3 1.100 3-2.800 1.700-.8 3.100-3.200-.4L12 22l-2.400-2.200-3.200.4-.8-3.100-2.800-1.700 1.100-3-1.100-3 2.800-1.700.8-3.100 3.200.4z"};
function I(d,s,w){return '<svg viewBox="0 0 24 24" width="'+(s||22)+'" height="'+(s||22)+'" fill="none" stroke="currentColor" stroke-width="'+(w||1.7)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>'}
var ME={lat:41.3111,lng:69.2797,real:false};
var view="home",cur=null,reg={lat:null,lng:null},sortBy="km",rad=0,F={};
var $=function(s){return document.querySelector(s)};
function dist(a,b,c,d){var R=6371,t=Math.PI/180,x=(c-a)*t,y=(d-b)*t;var h=Math.sin(x/2)*Math.sin(x/2)+Math.cos(a*t)*Math.cos(c*t)*Math.sin(y/2)*Math.sin(y/2);return 2*R*Math.asin(Math.sqrt(h))}
var DB=[];function all(){return DB}
function fk(d){return d<1?Math.round(d*1000)+" m":d.toFixed(1)+" km"}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function toast(t){var e=document.createElement("div");e.className="toast";e.textContent=t;document.body.appendChild(e);setTimeout(function(){e.remove()},2800)}
function locate(cb){if(!navigator.geolocation){toast("Joylashuv qo’llab-quvvatlanmaydi");return}navigator.geolocation.getCurrentPosition(function(p){cb(p.coords.latitude,p.coords.longitude)},function(){toast("Joylashuv ruxsati berilmadi")},{enableHighAccuracy:true,timeout:10000})}
function setMe(a,b){ME={lat:a,lng:b,real:true};render()}
function cnt(){document.querySelectorAll(".cnt").forEach(function(e){var t=+e.dataset.v,s=performance.now();(function f(n){var p=Math.min((n-s)/900,1);e.textContent=Math.round(t*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(f)})(s)})}
function render(){var h="",A=all();
var lb='<button class="loc'+(ME.real?" on":"")+'" id="loc"><i></i>'+(ME.real?"Joylashuv aniqlandi":"Joylashuvni yoqish")+'</button>';
if(view==="home"){
var near=A.length?Math.min.apply(null,A.map(function(m){return dist(ME.lat,ME.lng,m.lat,m.lng)})):null;
h+='<div class="hero gl"><div class="eyebrow eye">O’ZBEKISTON BO’YLAB</div><h1>Ishonchli usta — <span>yoningizda</span></h1><p>Kerakli bo’limni tanlang, eng yaqin ustalar bilan bir zumda bog’laning.</p>'+lb+'<div class="st"><div><b class="cnt" data-v="'+A.length+'">0</b><small>usta</small></div><div><b class="cnt" data-v="'+N.length+'">0</b><small>bo’lim</small></div><div><b>'+(near===null?"—":fk(near))+'</b><small>eng yaqin</small></div></div></div>';
h+='<div class="srch gl">'+I(U.se,20)+'<input id="q" placeholder="Usta turini qidiring"></div><div class="sh">Barcha bo’limlar<small>'+N.length+' ta yo’nalish</small></div><div class="grid" id="g"></div>'}
else if(view==="list"){
var list=A.filter(function(m){return m.cat===cur});
list.forEach(function(m){m.d=dist(ME.lat,ME.lng,m.lat,m.lng)});
if(rad)list=list.filter(function(m){return m.d<=rad});
list.sort(function(a,b){return sortBy==="km"?a.d-b.d:(b.rating||0)-(a.rating||0)});
h+='<div class="top"><div class="rnd gl" id="bk">'+I(U.bk)+'</div><h2>'+N[cur]+'</h2><div class="ic" style="--h:'+(cur*37%360)+';margin:0;width:42px;height:42px">'+I(P[cur])+'</div></div>';
h+='<div class="chips">'+[[0,"Hammasi"],[3,"3 km"],[5,"5 km"],[10,"10 km"],[25,"25 km"]].map(function(r){return '<button class="chip'+(rad===r[0]?" on":"")+'" data-r="'+r[0]+'">'+r[1]+"</button>"}).join("")+'<button class="chip'+(sortBy==="r"?" on":"")+'" id="so">Reyting bo’yicha</button></div>';
if(!ME.real)h+='<div class="m gl" style="text-align:center">'+lb+'<div class="empty" style="padding:8px 0 0;font-size:12px">Aniq masofa uchun joylashuvni yoqing</div></div>';
list.forEach(function(m,i){var t=m.tg?'<a class="btn o" target="_blank" rel="noopener" href="https://t.me/'+m.tg.replace(/[@\s]/g,"")+'">'+I(U.tg,18)+'Telegram</a>':"";
h+='<div class="m gl" style="animation-delay:'+Math.min(i*70,500)+'ms"><div class="mh"><div class="av"><span>'+esc(m.name.charAt(0))+'</span></div><div><div class="mn">'+esc(m.name)+(m.v?'<span class="vf">'+I(U.tg2,17,1.6)+'</span>':"")+'</div><div class="mi"><span class="s">'+I(U.st,13,2)+(m.rating||"Yangi")+'</span><span><i class="dt'+(m.free===false?" bz":"")+'"></i>'+(m.free===false?"Band":"Bo’sh")+'</span></div></div><div class="km">'+fk(m.d)+'<small>sizdan</small></div></div><div class="bar"><i style="width:'+Math.max(6,100-m.d/25*100)+'%"></i></div><div class="ph">'+esc(m.phone)+'</div><div class="row"><a class="btn" href="tel:'+m.phone.replace(/[^+\d]/g,"")+'">'+I(U.ph,18)+'Qo’ng’iroq</a>'+t+'</div></div>'});
if(!list.length){var tot=A.filter(function(m){return m.cat===cur}).length;h+=tot?'<div class="empty">Bu masofada usta topilmadi. Radiusni kengaytiring.</div>':'<div class="m gl empty">Bu bo’limda hali usta yo’q.<br>Birinchi bo’ling — mijozlar sizni topadi.<div class="row"><button class="btn" id="goreg">Usta bo’lish</button></div></div>'}}
else{
h+='<div class="top"><h2>Usta bo’lish</h2></div><div class="fm gl"><div class="pg"><i id="pb"></i></div><div class="eye" style="margin-top:8px">MIJOZLAR SIZNI KUTMOQDA</div><label>Usta turi</label><div class="fi"><select id="rc">'+N.map(function(c,i){return '<option value="'+i+'">'+c+"</option>"}).join("")+'</select></div><label>Ismingiz</label><div class="fi"><input id="rn" placeholder="Masalan: Akmal"></div><label>Telefon raqamingiz</label><div class="fi"><input id="rp" type="tel" placeholder="+998 90 123 45 67"></div><label>Telegram (ixtiyoriy)</label><div class="fi"><input id="rt" placeholder="@username"></div><label>Turgan joyingiz</label><button class="lb'+(reg.lat?" on":"")+'" id="rl"><span class="r">'+I(reg.lat?U.ck:U.pin)+'</span><span>'+(reg.lat?"Joylashuv belgilandi":"Joylashuvimni belgilash")+'<small>'+(reg.lat?reg.lat.toFixed(4)+", "+reg.lng.toFixed(4):"Mijozga aniq masofa chiqishi uchun")+'</small></span></button><div style="height:18px"></div><button class="btn big" id="rs">Ro’yxatdan o’tish</button></div>'}
$("#app").innerHTML=h;
$("#n1").innerHTML=I(U.se,18)+"Usta topish";$("#n2").innerHTML=I(U.us,18)+"Usta bo’lish";
$("#n1").className=view==="reg"?"":"on";$("#n2").className=view==="reg"?"on":"";
bind();cnt()}
function grid(f){var g=$("#g");if(!g)return;var A=all();g.innerHTML=N.map(function(c,i){if(f&&c.toLowerCase().indexOf(f)<0)return "";var n=A.filter(function(m){return m.cat===i}).length;return '<button class="cat gl" data-i="'+i+'" style="--h:'+(i*37%360)+';animation-delay:'+(i%12)*45+'ms"><div class="ic">'+I(P[i])+"</div>"+c+"<small>"+n+" ta usta</small></button>"}).join("");
g.onpointermove=function(e){var t=e.target.closest(".cat");if(!t)return;var r=t.getBoundingClientRect();t.style.setProperty("--x",e.clientX-r.left+"px");t.style.setProperty("--y",e.clientY-r.top+"px")};
g.querySelectorAll(".cat").forEach(function(b){b.onclick=function(){cur=+b.dataset.i;view="list";render();window.scrollTo(0,0)}})}
function prog(){var n=0;if($("#rn").value.trim())n++;if($("#rp").value.replace(/\D/g,"").length>=9)n++;if(reg.lat)n++;if($("#rt").value.trim())n+=.5;$("#pb").style.width=Math.min(100,n/3*100)+"%"}
function bind(){var l=$("#loc");if(l)l.onclick=function(){locate(setMe)};
if(view==="home"){grid("");$("#q").oninput=function(e){grid(e.target.value.toLowerCase())}}
if(view==="list"){var gr=$("#goreg");if(gr)gr.onclick=function(){view="reg";render()};$("#bk").onclick=function(){view="home";render()};$("#so").onclick=function(){sortBy=sortBy==="r"?"km":"r";render()};document.querySelectorAll("[data-r]").forEach(function(c){c.onclick=function(){rad=+c.dataset.r;render()}})}
if(view==="reg"){["rc","rn","rp","rt"].forEach(function(id){var e=$("#"+id);if(F[id]!=null)e.value=F[id];e.oninput=function(){F[id]=e.value;prog()};e.onchange=e.oninput});prog();
$("#rl").onclick=function(){locate(function(a,b){reg.lat=a;reg.lng=b;ME={lat:a,lng:b,real:true};render();toast("Joylashuv belgilandi")})};
$("#rs").onclick=function(){var n=$("#rn").value.trim(),p=$("#rp").value.trim();if(!n||p.replace(/\D/g,"").length<9){toast("Ism va to’g’ri raqam kiriting");return}if(!reg.lat){toast("Avval joylashuvni belgilang");return}
var btn=$("#rs");btn.disabled=true;btn.style.opacity=.6;var c=+$("#rc").value;
fetch("/api/ustalar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cat:c,name:n,phone:p,tg:$("#rt").value.trim(),lat:reg.lat,lng:reg.lng})}).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})}).then(function(x){if(!x.ok){toast(x.j.xato||"Xatolik yuz berdi");btn.disabled=false;btn.style.opacity=1;return}DB.push(x.j);cur=c;F={};reg={lat:null,lng:null};rad=0;view="list";render();toast("Siz ro’yxatga qo’shildingiz")}).catch(function(){toast("Server bilan aloqa yo’q");btn.disabled=false;btn.style.opacity=1})}}}
$("#n1").onclick=function(){view="home";render()};$("#n2").onclick=function(){view="reg";render()};
function pull(){fetch("/api/ustalar",{cache:"no-store"}).then(function(r){return r.json()}).then(function(a){if(!Array.isArray(a)){setTimeout(pull,3000);return}var ch=a.length!==DB.length;DB=a;if(ch&&view!=="reg")render()}).catch(function(){})}
render();pull();locate(setMe);setInterval(function(){if(!document.hidden)pull()},30000);
</script>
</body>
</html>
`;

server.listen(PORT, () => console.log("Usta Topish ishga tushdi: port " + PORT));
