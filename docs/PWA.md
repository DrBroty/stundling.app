# PWA (installierbare App)

Stand 0.0.9.4. Stundling ist auf Android, iPhone/iPad und Desktop installierbar.

| Teil | Datei |
|---|---|
| Manifest (Icons any + maskable, Shortcuts Stempeln/Plan/Urlaub) | `public/manifest.webmanifest` |
| Icons, Apple-Touch-Icon, iOS-Startbilder (hell + dunkel) | erzeugt von `scripts/pwa-assets.cjs` aus `public/icon.svg`, Geräteliste `scripts/splash-devices.json` |
| Service Worker | `public/sw.js` (bei Änderung `VERSION` erhöhen) |
| Registrierung + Update-Hinweis | `src/components/RegisterSW.tsx` |
| Install-Hinweis (Android/Desktop: Systemdialog, iOS: Anleitung) | `src/components/InstallHint.tsx` |
| Offline-Seite | `public/offline.html` |
| Meta (apple-web-app, theme-color hell/dunkel, `viewport-fit=cover`) | `src/app/layout.tsx` |

## Verhalten

- Skripte, Schrift und Icons: zuerst aus dem Speicher. API und fremde Adressen nie.
- `/app/zeit` (Stempeluhr) wird beim Besuch gemerkt, startet ohne Netz und bei langsamem Netz (> 3 s). Stempeln offline: Warteschlange im `localStorage`, wird bei Verbindung gesendet.
- Die Stempeluhr merkt sich den zuletzt vom Server bestätigten Stand mit Serverzeit. Eine ältere Seite aus dem Speicher überschreibt ihn nicht. Sendungen brechen nach 10 s ab, danach zählt die Zeit des Drückens.
- Alle anderen Seiten offline: `offline.html` (zeigt wartende Stempelungen).
- Neue Version wartet, bis Nutzer „Jetzt aktualisieren“ tippt (kein Neuladen mitten im Stempeln). Prüfung stündlich und beim Zurückkehren in die App.
- Abgemeldet-Seite leert den Seiten-Cache (gemeinsame Geräte).
- Neues Icon/Logo: `public/icon.svg` ändern, `node scripts/pwa-assets.cjs`, Ergebnis committen.

## Prüfen

- `bun test tests/pwa.test.ts`: Manifest, Icon-Größen, Startbilder, Service-Worker-Regeln.
- `node e2e/pwa.cjs` (Playwright, Produktionsbuild muss auf `BASE` laufen, Standard `http://localhost:3100`): Installierbarkeit, Offline, Update-Hinweis, Install-Hinweis, 320/390/768/1280 px hell + dunkel ohne seitliches Scrollen. Bilder in `e2e/bilder/pwa/`.
- Lighthouse hat seit v12 keine PWA-Kategorie mehr, die Kriterien (Manifest, Icons 192/512, Service Worker, Offline-Start) prüft das Skript direkt.
- Nicht automatisch prüfbar: echtes Installieren auf iPhone (Safe-Areas, Startbild). Von Hand testen.

## Stempeluhr-App (0.0.16.2)

`terminal.stundling.app` ist eine eigene PWA (eigene Adresse = eigene Installation): Name „Stundling Stempeluhr", Start `/`, Vollbild, Querformat, Petrol-Icon mit gelbem Haken.
- Manifest `public/terminal.webmanifest`. Der Proxy liefert es auf der Terminal-Adresse unter `/manifest.webmanifest` aus, die Seite verweist also überall auf denselben Namen.
- Icons aus `public/terminal-icon.svg`: `node scripts/terminal-icons.cjs`, Ergebnis committen.
- Namen und Icons im Kopf setzt `generateMetadata` in `src/app/layout.tsx` je nach Adresse.
- Service Worker bleibt gemeinsam (`sw.js`). Auf der Terminal-Adresse gibt es keine App-Seiten, also wird dort nichts davon gespeichert.
- Von Hand testen: Tablet → Chrome „Zum Startbildschirm" / Safari „Zum Home-Bildschirm" (Name und Icon prüfen). Bestehende Installation einmal entfernen und neu hinzufügen.
