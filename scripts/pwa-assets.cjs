// Erzeugt alle PWA-Bilder aus public/icon.svg (Handarbeit einmalig, Ergebnis liegt im Repo):
//   node scripts/pwa-assets.cjs
// Icons (any + maskable), Apple-Touch-Icon und iOS-Startbilder (hell + dunkel).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const pub = path.join(__dirname, "..", "public");
const svg = fs.readFileSync(path.join(pub, "icon.svg"), "utf8");
const glyph = svg.match(/<g transform="">([\s\S]*)<\/g>/)[1]; // Balken + Haken ohne Hintergrund
const devices = require("./splash-devices.json");

const BG = { hell: "#f5f7f6", dunkel: "#0f1514" };
const GLYPH_DARK = (s) => s.replaceAll("#0f766e", "#2dd4bf").replaceAll('stroke="#fff"', 'stroke="#042f2e"');

const wrap = (inner, w, h) => `<html><body style="margin:0">${inner.replace("<svg", `<svg width="${w}" height="${h}"`)}</body></html>`;
const iconAny = svg;
// Maskable: Vollfläche weiß, Motiv liegt schon in der sicheren Zone (Radius 40 %)
const iconMask = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff"/>${glyph}</svg>`;
const splashSvg = (w, h, dark) => {
  const g = dark ? GLYPH_DARK(glyph) : glyph;
  const size = Math.round(Math.min(w, h) * 0.3);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${dark ? BG.dunkel : BG.hell}"/><svg x="${(w - size) / 2}" y="${(h - size) / 2 - size * 0.05}" width="${size}" height="${size}" viewBox="0 0 512 512">${g}</svg></svg>`;
};

(async () => {
  const b = await chromium.launch();
  const shot = async (html, w, h, file, transparent) => {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.setContent(html);
    await p.screenshot({ path: file, omitBackground: !!transparent });
    await p.close();
  };
  for (const s of [48, 72, 96, 128, 144, 192, 256, 384, 512]) {
    await shot(wrap(iconAny, s, s), s, s, path.join(pub, `icon-${s}.png`), true);
  }
  for (const s of [192, 512]) await shot(wrap(iconMask, s, s), s, s, path.join(pub, `icon-maskable-${s}.png`));
  await shot(wrap(iconMask, 180, 180), 180, 180, path.join(pub, "apple-touch-icon.png"));
  fs.mkdirSync(path.join(pub, "splash"), { recursive: true });
  for (const d of devices) {
    const w = d.w * d.r, h = d.h * d.r;
    for (const [name, dark] of [["hell", false], ["dunkel", true]]) {
      await shot(`<html><body style="margin:0">${splashSvg(w, h, dark)}</body></html>`, w, h, path.join(pub, "splash", `${w}x${h}-${name}.png`));
    }
  }
  await b.close();
})();
