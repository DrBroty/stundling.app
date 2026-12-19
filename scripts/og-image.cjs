// Erzeugt das Vorschaubild für Links (Open Graph, 1200 x 630) aus der Marke: node scripts/og-image.cjs
// Ergebnis: public/og.png (liegt im Repo). Schrift Nunito aus public/fonts, Bildmarke aus public/icon.svg.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const pub = path.join(__dirname, "..", "public");
// Als data-URL eingebettet: setContent-Seiten dürfen keine file://-Schriften laden
const font = `data:font/woff2;base64,${fs.readFileSync(path.join(pub, "fonts", "nunito-latin-wght-normal.woff2")).toString("base64")}`;
const icon = fs.readFileSync(path.join(pub, "icon.svg"), "utf8").replace("<svg", '<svg width="84" height="84"');

const html = `<!doctype html><html><head><style>
@font-face { font-family: N; src: url("${font}") format("woff2"); font-weight: 200 1000; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; background: #0b3a36; color: #fff; font-family: N, sans-serif; display: grid; grid-template-columns: 1.15fr 1fr; align-items: center; gap: 56px; padding: 72px 80px; }
.brand { display: flex; align-items: center; gap: 18px; font-weight: 850; font-size: 40px; letter-spacing: -.02em; margin-bottom: 44px; }
h1 { font-size: 68px; line-height: 1.04; font-weight: 850; letter-spacing: -.035em; margin-bottom: 26px; }
p { font-size: 27px; line-height: 1.35; color: #cfe3df; font-weight: 600; }
.strips { display: grid; gap: 22px; }
.s { height: 74px; border-radius: 999px; display: flex; align-items: center; gap: 18px; padding: 0 30px; font-size: 27px; font-weight: 750; }
.s b { font-variant-numeric: tabular-nums; font-weight: 850; }
.a { background: #fcd34d; color: #3b2f00; width: 86%; }
.b { background: rgba(255,255,255,.12); width: 100%; margin-left: 0; }
.c { background: #e4f1ef; color: #0b3a36; width: 64%; }
</style></head><body>
<div><div class="brand">${icon}Stundling</div><h1>Arbeitszeit erfassen, ohne Zettel.</h1><p>Stempeluhr für kleine und mittlere Betriebe. Auch ohne Netz. Server in Deutschland.</p></div>
<div class="strips"><div class="s a"><b>06:28</b>Eingestempelt</div><div class="s b"><b>11:45</b>Pause</div><div class="s c"><b>14:35</b>Feierabend</div></div>
</body></html>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.setContent(html, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(pub, "og.png") });
  await b.close();
  console.log("public/og.png geschrieben");
})();
