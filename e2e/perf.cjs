// Leistungsmessung mit Playwright und Chrome DevTools (ohne Zusatzwerkzeuge):
// LCP, CLS, Übertragungsgröße (HTML, JS, CSS, Schrift), Zeit bis DOMContentLoaded und Load.
// Handy-Profil: 390 x 844, CPU 4x gedrosselt, Netz „schnelles 4G“ (9 Mbit/s, 170 ms RTT). Je Seite Median aus 3 Läufen.
//   BASE=http://localhost:3000 WEB=http://127.0.0.1:3000 node e2e/perf.cjs
const { chromium } = require("playwright");

const BASE = process.env.BASE ?? "http://localhost:3000";
const WEB = process.env.WEB ?? "http://127.0.0.1:3000";
const PW = process.env.PW ?? "stundling-lokal-2026";
const RUNS = Number(process.env.RUNS ?? 3);
const PAGES = [["Startseite", WEB, "/", false], ["Anmeldung", WEB, "/login", false], ["Übersicht", BASE, "/app", true], ["Stempeln", BASE, "/app/zeit", true], ["Monat", BASE, "/app/zeit/monat", true]];

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// Einmal anmelden und die Sitzung wiederverwenden (die Anmeldung ist pro Adresse ratenbegrenzt)
let session = null;
async function login(browser) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`); await p.fill("#email", process.env.PERF_USER ?? "mira@demo.stundling.app"); await p.fill("#password", PW);
  await Promise.all([p.waitForURL(/\/app/), p.locator("form button.primary").first().click()]);
  session = await ctx.storageState();
  await ctx.close();
}

async function measure(browser, base, path, auth) {
  if (auth && !session) await login(browser);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", storageState: auth ? session : undefined });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 170, downloadThroughput: 9e6 / 8, uploadThroughput: 9e6 / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const bytes = { html: 0, js: 0, css: 0, font: 0, other: 0 };
  const types = new Map();
  cdp.on("Network.responseReceived", (e) => types.set(e.requestId, e.type));
  cdp.on("Network.loadingFinished", (e) => {
    const t = types.get(e.requestId);
    const k = t === "Document" ? "html" : t === "Script" ? "js" : t === "Stylesheet" ? "css" : t === "Font" ? "font" : "other";
    bytes[k] += e.encodedDataLength;
  });
  await page.addInitScript(() => {
    window.__lcp = 0; window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(base + path, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    return { lcp: window.__lcp, cls: window.__cls, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd };
  });
  await ctx.close();
  return { ...r, ...bytes };
}

(async () => {
  const browser = await chromium.launch();
  const rows = [];
  for (const [name, base, path, auth] of PAGES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, base, path, auth));
    const m = (k) => median(runs.map((x) => x[k]));
    rows.push({ Seite: name, "LCP ms": Math.round(m("lcp")), CLS: m("cls").toFixed(3), "DCL ms": Math.round(m("dcl")), "Load ms": Math.round(m("load")), "HTML kB": (m("html") / 1024).toFixed(1), "JS kB": (m("js") / 1024).toFixed(1), "CSS kB": (m("css") / 1024).toFixed(1), "Schrift kB": (m("font") / 1024).toFixed(1) });
  }
  await browser.close();
  console.table(rows);
  console.log(JSON.stringify(rows));
})();
