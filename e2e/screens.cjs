// Screenshot-Matrix für Design-Reviews (Playwright, Chromium).
//   Server starten (Dev oder Produktionsbuild) mit lokalen Testdaten, dann z. B.:
//   OUT=docs/redesign/screenshots/nachher VIEWPORTS=390,768,1440,1920 THEMES=light,dark node e2e/screens.cjs
// Umgebungsvariablen:
//   BASE      App-Adresse (Standard http://localhost:3000)
//   WEB       Adresse der öffentlichen Seiten (Standard http://127.0.0.1:3000, damit "/" die Startseite zeigt)
//   OUT       Zielordner (Standard e2e/bilder/screens)
//   VIEWPORTS Breiten, Komma-getrennt (Höhe passend: 390x844, 768x1024, 1440x900, 1920x1080)
//   THEMES    light, dark (Cookie "theme")
//   SETS      public, owner, employee, empty, big (Standard: alle; GROUPS ist in Bash reserviert)
//   PW        Passwort der lokalen Testkonten
//   ONLY      nur Seiten, deren Name diesen Text enthält
// Bilder sind JPEG (Qualität 80), ganze Seite. Fehler im Browser werden gesammelt und am Ende ausgegeben.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE ?? "http://localhost:3000";
const WEB = process.env.WEB ?? "http://127.0.0.1:3000";
const OUT = path.resolve(process.env.OUT ?? path.join(__dirname, "bilder", "screens"));
const PW = process.env.PW ?? "stundling-lokal-2026";
const SIZES = { 390: 844, 768: 1024, 1440: 900, 1920: 1080 };
const VIEWPORTS = (process.env.VIEWPORTS ?? "390,1440").split(",").map(Number);
const THEMES = (process.env.THEMES ?? "light").split(",");
const GROUPS = (process.env.SETS ?? "public,owner,employee,empty,big,detail").split(",");
const ONLY = process.env.ONLY ?? "";

const ACCOUNTS = {
  owner: "anja@demo.stundling.app", // Inhaberin, Kita Sonnenkäfer
  employee: "lea@demo.stundling.app", // Mitarbeiterin
  empty: "lang@lokal.test", // neue Firma mit langem Namen, ohne Daten
  big: "chef@lokal.test", // Betrieb mit 29 Personen
  detail: "anja@demo.stundling.app",
};

const PAGES = {
  public: [
    ["start", "/"], ["support", "/support"], ["impressum", "/impressum"], ["datenschutz", "/datenschutz"],
    ["login", "/login"], ["register", "/register"], ["forgot", "/forgot"], ["abgemeldet", "/abgemeldet"],
    ["einladung-ungueltig", "/invite/ungueltig"], ["reset-ungueltig", "/reset/ungueltig"], ["404", "/gibt-es-nicht"],
  ],
  owner: [
    ["uebersicht", "/app"], ["stempeln", "/app/zeit"], ["monat", "/app/zeit/monat"], ["kalender", "/app/kalender"],
    ["dienstplan", "/app/plan"], ["urlaub", "/app/abwesenheit"], ["urlaub-team", "/app/abwesenheit/team"],
    ["team", "/app/team"], ["freigabe", "/app/zeit/team"], ["kosten", "/app/zeit/kosten"], ["protokoll", "/app/zeit/protokoll"],
    ["mitarbeiter", "/app/mitarbeiter"], ["heute", "/app/heute"], ["einstellungen", "/app/einstellungen"], ["konto", "/app/konto"],
    ["firma", "/app/firma"], ["firma-team", "/app/firma?ansicht=team"], ["terminals", "/app/firma?ansicht=terminals"],
    ["planung", "/app/einstellungen/planung"], ["abrechnung", "/app/einstellungen/abrechnung"], ["bereiche", "/app/einstellungen/bereiche"],
    ["darstellung", "/app/einstellungen/darstellung"], ["abo", "/abo"],
  ],
  employee: [
    ["uebersicht", "/app"], ["stempeln", "/app/zeit"], ["monat", "/app/zeit/monat"], ["dienstplan", "/app/plan"],
    ["urlaub", "/app/abwesenheit"], ["kalender", "/app/kalender"], ["einstellungen", "/app/einstellungen"], ["konto", "/app/konto"],
  ],
  empty: [
    ["uebersicht", "/app"], ["stempeln", "/app/zeit"], ["monat", "/app/zeit/monat"], ["team", "/app/team"],
    ["dienstplan", "/app/plan"], ["urlaub", "/app/abwesenheit"], ["kalender", "/app/kalender"], ["heute", "/app/heute"],
  ],
  // Detailseiten: Adresse wird aus der Liste davor gelesen (erster passender Link)
  detail: [
    ["eintrag", { from: "/app/zeit/monat", link: 'a[href^="/app/zeit/eintrag/"]' }],
    ["mitarbeiter-detail", { from: "/app/mitarbeiter", link: 'a[href^="/app/mitarbeiter/"]' }],
    ["schicht", { from: "/app/plan", link: 'a[href^="/app/plan/schicht/"]' }],
    ["plan-neu", "/app/plan?ansicht=schicht"], ["plan-vorlagen", "/app/plan?ansicht=vorlagen"], ["plan-besetzung", "/app/plan?ansicht=besetzung"],
    ["firma-standorte", "/app/firma?ansicht=standorte"], ["firma-feiertage", "/app/firma?ansicht=feiertage"], ["firma-beenden", "/app/firma?ansicht=beenden"],
    ["mitteilungen", "/app/einstellungen/mitteilungen"], ["stempel-link", "/s/unbekannt"],
  ],
  big: [
    ["team", "/app/team"], ["freigabe", "/app/zeit/team"], ["kosten", "/app/zeit/kosten"], ["mitarbeiter", "/app/mitarbeiter"], ["dienstplan", "/app/plan"],
  ],
};

const errors = [];

async function login(ctx, email) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await Promise.all([page.waitForURL(/\/app/, { timeout: 30000 }), page.locator("form button[type=submit], form button.primary").last().click()]);
  await page.close();
}

async function shoot(ctx, base, group, name, url, file) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${group}/${name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|Failed to load resource|_next\/hmr/.test(m.text())) errors.push(`${group}/${name} console: ${m.text().slice(0, 160)}`); });
  try {
    if (typeof url === "object") {
      await page.goto(base + url.from, { waitUntil: "networkidle", timeout: 45000 });
      const href = await page.locator(url.link).first().getAttribute("href");
      if (!href) throw new Error(`kein Link ${url.link} auf ${url.from}`);
      url = href;
    }
    await page.goto(base + url, { waitUntil: "networkidle", timeout: 45000 });
    await page.addStyleTag({ content: "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}nextjs-portal{display:none!important}" });
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) errors.push(`${group}/${name}: ${over}px seitlicher Überlauf (${path.basename(file)})`);
    await page.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 80 });
  } catch (e) {
    errors.push(`${group}/${name}: ${e.message.split("\n")[0]}`);
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const theme of THEMES) {
    for (const w of VIEWPORTS) {
      for (const group of GROUPS) {
        const ctx = await browser.newContext({ viewport: { width: w, height: SIZES[w] ?? 900 }, deviceScaleFactor: 1, colorScheme: theme === "dark" ? "dark" : "light", locale: "de-DE", timezoneId: "Europe/Berlin", serviceWorkers: "block" });
        const base = group === "public" ? WEB : BASE;
        await ctx.addCookies([{ name: "theme", value: theme, url: base }]);
        if (group !== "public") await login(ctx, ACCOUNTS[group]);
        const dir = path.join(OUT, group);
        fs.mkdirSync(dir, { recursive: true });
        for (const [name, url] of PAGES[group]) {
          if (ONLY && !name.includes(ONLY)) continue;
          await shoot(ctx, base, group, name, url, path.join(dir, `${name}-${w}-${theme}.jpg`));
        }
        await ctx.close();
        console.log(`fertig: ${theme} ${w} ${group}`);
      }
    }
  }
  await browser.close();
  if (errors.length) { console.log(`\n${errors.length} Auffälligkeiten:`); for (const e of [...new Set(errors)]) console.log(" -", e); }
})();
