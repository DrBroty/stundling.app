// Icons der Stempeluhr-App (terminal.stundling.app) aus public/terminal-icon.svg:
//   node scripts/terminal-icons.cjs
// Petrol-Fläche mit weißen Balken und gelbem Haken, damit man sie auf dem Tablet von der App unterscheidet.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const pub = path.join(__dirname, "..", "public");
const svg = fs.readFileSync(path.join(pub, "terminal-icon.svg"), "utf8");
const glyph = svg.match(/<g>([\s\S]*)<\/g>/)[1];
// Maskable/Apple: Vollfläche petrol, Motiv liegt in der sicheren Zone
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f766e"/>${glyph}</svg>`;
const wrap = (inner, s) => `<html><body style="margin:0">${inner.replace("<svg", `<svg width="${s}" height="${s}"`)}</body></html>`;
(async () => {
  const b = await chromium.launch();
  const shot = async (html, s, file, transparent) => {
    const p = await b.newPage({ viewport: { width: s, height: s }, deviceScaleFactor: 1 });
    await p.setContent(html);
    await p.screenshot({ path: path.join(pub, file), omitBackground: !!transparent });
    await p.close();
  };
  for (const s of [192, 512]) await shot(wrap(svg, s), s, `terminal-icon-${s}.png`, true);
  await shot(wrap(full, 512), 512, "terminal-icon-maskable-512.png");
  await shot(wrap(full, 180), 180, "terminal-apple-touch-icon.png");
  await b.close();
})();
