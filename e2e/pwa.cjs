// PWA-Prüfung mit Playwright (Chromium): Installierbarkeit, Offline, Update-Hinweis, Install-Hinweis, Viewports.
//   Server mit Produktionsbuild auf BASE starten (siehe docs/PWA.md), dann: node e2e/pwa.cjs
// Bilder landen in e2e/bilder/pwa/ (nicht im Repo).
const { chromium, devices } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE ?? "http://localhost:3100";
const OUT = path.join(__dirname, "bilder", "pwa");
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, msg) => { console.log(`${c ? "OK  " : "FEHLER"} ${msg}`); if (!c) fails++; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // --- Konto anlegen
  const email = `pwa-${Date.now()}@example.com`;
  await page.goto(`${BASE}/register`);
  await page.fill("#companyName", "PWA Test GmbH");
  await page.fill("#name", "Pia Wa");
  await page.fill("#email", email);
  await page.fill("#password", "Geheimes-Passwort-1");
  await page.click("button:has-text('Konto erstellen')");
  await page.waitForURL(/\/app/, { timeout: 15000 });
  ok(true, "Registrierung und Weiterleitung nach /app");

  // --- Installierbarkeit
  const m = await (await ctx.request.get(`${BASE}/manifest.webmanifest`)).json();
  ok(m.display === "standalone" && m.start_url === "/app", "Manifest: standalone, start_url /app");
  for (const i of m.icons) {
    const r = await ctx.request.get(BASE + i.src);
    if (r.status() !== 200) ok(false, `Icon ${i.src} lädt (${r.status()})`);
  }
  ok(true, `alle ${m.icons.length} Icons laden`);
  for (const [name, sel] of [["manifest", 'link[rel="manifest"]'], ["apple-touch-icon", 'link[rel="apple-touch-icon"]'], ["apple-touch-startup-image", 'link[rel="apple-touch-startup-image"]'], ["theme-color hell", 'meta[name="theme-color"][media*="light"]'], ["theme-color dunkel", 'meta[name="theme-color"][media*="dark"]'], ["apple-mobile-web-app-capable", 'meta[name="apple-mobile-web-app-capable"]']]) {
    ok((await page.locator(sel).count()) > 0, `Head: ${name}`);
  }
  ok(/viewport-fit=cover/.test(await page.locator('meta[name="viewport"]').getAttribute("content")), "viewport-fit=cover (Safe-Areas auf dem iPhone)");
  for (const f of await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((a) => a.slice(0, 40).map((x) => x.href))) {
    const r = await ctx.request.get(f);
    if (r.status() !== 200) ok(false, `Startbild ${f}`);
  }
  ok(true, "Startbilder laden");

  // --- Service Worker
  await page.goto(`${BASE}/app/zeit`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const ctrl = await page.evaluate(async () => { await navigator.serviceWorker.ready; return !!navigator.serviceWorker.controller; });
  ok(ctrl, "Service Worker aktiv und steuert die Seite");
  const caches1 = await page.evaluate(async () => (await caches.keys()).sort());
  ok(["stundling-pages-v2", "stundling-shell-v2", "stundling-static-v2"].every((k) => caches1.includes(k)), `Caches vorhanden: ${caches1.join(", ")}`);
  await page.screenshot({ path: path.join(OUT, "zeit-online-390.png") });

  // --- Offline: Stempeluhr startet, Stempeln bleibt erhalten, Sync danach
  await ctx.setOffline(true);
  await page.reload();
  ok(await page.getByRole("button", { name: "Einstempeln" }).isVisible(), "Offline: Stempeluhr lädt aus dem Speicher");
  await page.getByRole("button", { name: "Einstempeln" }).click();
  await page.waitForSelector("text=wartet auf Übertragung");
  ok(true, "Offline: Einstempeln wird in die Warteschlange gelegt");
  await page.screenshot({ path: path.join(OUT, "zeit-offline-390.png") });
  await page.reload();
  ok(await page.getByRole("button", { name: "Ausstempeln" }).isVisible() && (await page.locator("text=wartet auf Übertragung").count()) > 0, "Offline: Neuladen behält Stempelung (Warteschlange)");
  await page.goto(`${BASE}/app/start-bitte-nicht-da`).catch(() => {});
  ok(await page.locator("text=Keine Verbindung").isVisible(), "Offline: andere Seite zeigt die Offline-Seite");
  ok((await page.locator("#queue").textContent()).includes("wartet"), "Offline-Seite zeigt wartende Stempelungen");
  await page.screenshot({ path: path.join(OUT, "offline-seite-390.png") });
  await page.click("text=Zur Stempeluhr");
  await page.waitForURL(/\/app\/zeit$/);
  ok(await page.getByRole("button", { name: "Ausstempeln" }).isVisible(), "Offline-Seite: „Zur Stempeluhr“ führt zur gemerkten Stempeluhr");
  await ctx.setOffline(false);
  await page.waitForFunction(() => !document.body.innerText.includes("wartet auf Übertragung"), null, { timeout: 15000 });
  ok(true, "Online: Warteschlange wird gesendet");
  await page.reload();
  ok(await page.getByRole("button", { name: "Ausstempeln" }).isVisible(), "Server kennt die Stempelung nach dem Senden");
  // Ausstempeln, damit der Zustand sauber bleibt
  await page.getByRole("button", { name: "Ausstempeln" }).click();

  // --- Update-Hinweis
  // Neue Version simulieren: public/sw.js kurz ändern (Route-Abfangen greift bei Update-Prüfungen nicht zuverlässig)
  const swFile = path.join(__dirname, "..", "public", "sw.js");
  const swOrig = fs.readFileSync(swFile, "utf8");
  process.on("exit", () => fs.writeFileSync(swFile, swOrig));
  await page.goto(`${BASE}/app`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  ok((await page.locator('[data-testid="update-bar"]').count()) === 0, "Kein Update-Hinweis ohne neue Version");
  fs.writeFileSync(swFile, swOrig.replace(/const VERSION = "[^"]*"/, 'const VERSION = "test-neu"'));
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForSelector('[data-testid="update-bar"]', { timeout: 10000 });
  ok(true, "Update-Hinweis erscheint bei neuer Version");
  await page.screenshot({ path: path.join(OUT, "update-hinweis-390.png") });
  const oldVersion = await page.evaluate(() => new Promise((res) => { navigator.serviceWorker.addEventListener("message", (e) => res(e.data.version), { once: true }); navigator.serviceWorker.controller.postMessage("VERSION"); }));
  await Promise.all([page.waitForEvent("load"), page.click("text=Jetzt aktualisieren")]);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const newVersion = await page.evaluate(() => new Promise((res) => { navigator.serviceWorker.addEventListener("message", (e) => res(e.data.version), { once: true }); navigator.serviceWorker.controller.postMessage("VERSION"); }));
  ok(oldVersion !== newVersion && newVersion === "test-neu", `Update angewendet (${oldVersion} → ${newVersion})`);
  fs.writeFileSync(swFile, swOrig);

  // --- Abmelden leert den Seiten-Cache
  await page.goto(`${BASE}/abgemeldet`);
  await page.waitForTimeout(300);
  const pagesLeft = await page.evaluate(async () => { const c = await caches.open("stundling-pages-v2"); return (await c.keys()).length; });
  ok(pagesLeft === 0, "Abgemeldet-Seite leert den Seiten-Cache");

  // --- Install-Hinweis
  const fresh = async (opts) => {
    const c = await browser.newContext(opts);
    const p = await c.newPage();
    await p.goto(`${BASE}/register`);
    await p.fill("#companyName", "Hinweis GmbH"); await p.fill("#name", "Ina Hint");
    await p.fill("#email", `hint-${Date.now()}-${Math.floor(Math.random() * 1e5)}@example.com`); await p.fill("#password", "Geheimes-Passwort-1");
    await p.click("button:has-text('Konto erstellen')");
    await p.waitForURL(/\/app/);
    return { c, p };
  };
  {
    const { c, p } = await fresh({ ...devices["iPhone 14"] });
    await p.waitForSelector('[data-testid="install-hint"]', { timeout: 5000 });
    ok((await p.locator('[data-testid="install-hint"]').innerText()).includes("Zum Home-Bildschirm"), "iPhone: Install-Anleitung (Teilen → Home-Bildschirm)");
    await p.screenshot({ path: path.join(OUT, "install-ios-390.png") });
    await p.click("text=Nicht jetzt");
    await p.reload();
    await p.waitForTimeout(500);
    ok((await p.locator('[data-testid="install-hint"]').count()) === 0, "Install-Hinweis bleibt nach „Nicht jetzt“ weg");
    await c.close();
  }
  {
    const { c, p } = await fresh({ viewport: { width: 1280, height: 800 } });
    await p.evaluate(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); e.prompt = async () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: "accepted" }); window.dispatchEvent(e); });
    await p.waitForSelector('[data-testid="install-hint"] >> text=Installieren');
    await p.screenshot({ path: path.join(OUT, "install-desktop-1280.png") });
    await p.click('[data-testid="install-hint"] >> button:has-text("Installieren")');
    ok(await p.evaluate(() => window.__prompted === true), "Desktop/Android: Installieren löst den Systemdialog aus");
    await c.close();
  }

  // --- Viewports: kein seitliches Scrollen, Bilder
  const sizes = [[320, 640], [390, 844], [768, 1024], [1280, 800]];
  for (const scheme of ["light", "dark"]) {
    for (const [w, h] of sizes) {
      const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, storageState: await ctx.storageState() });
      const p = await c.newPage();
      for (const url of ["/", "/login", "/app", "/app/zeit", "/app/plan", "/app/abwesenheit", "/app/konto"]) {
        await p.goto(BASE + url);
        const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ok(over <= 0, `${w}px ${scheme} ${url}: kein seitliches Scrollen${over > 0 ? ` (+${over}px)` : ""}`);
        if (scheme === "light" || url === "/app/zeit") await p.screenshot({ path: path.join(OUT, `${url.replace(/\W+/g, "_") || "start"}-${scheme}-${w}.png`) });
      }
      await c.close();
    }
  }
  ok(errors.length === 0, `keine Skriptfehler im Browser${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`);
  await browser.close();
  console.log(fails ? `\n${fails} FEHLER` : "\nAlles OK");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
