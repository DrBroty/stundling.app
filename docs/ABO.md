# Abo und Bezahlung (Stripe)

Ohne `STRIPE_SECRET_KEY` in `/opt/stundling/.env` bleibt alles wie bisher (kostenlos, keine Sperre).

## Tarif (netto pro Monat, in `src/lib/pricing.ts`)
- 1 bis 49 Plätze: 2 € pro Platz. Ein Platz ist ein Mitglied der Firma.
- 50 bis 149: 99 € fest. 150 bis 299: 199 € fest. Ab 300: 349 € fest.
- 30 Tage Test (ab Firmenanlage, bei bestehenden Firmen ab Migration 017), danach 7 Tage Schonfrist mit Hinweis, dann pausiert (Daten bleiben, Export geht).
- Pausiert wird die einzelne Firma, auch für direkte Aufrufe. Es geht weiter: Abo abschließen, eigene Daten und Zeitnachweise herunterladen, laufende Uhr beenden, Konto, Firma verlassen, übergeben oder löschen. Stempelungen von vor der Pause kommen noch an.
- Firma oder Konto löschen beendet laufende Abos sofort. Klappt das bei Stripe nicht, wird nichts gelöscht.
- Jahreszahlung: 10 Monate zahlen (2 Monate gratis).

## Einrichtung (einmalig, durch den Inhaber)
1. Stripe: Entwickler → API-Schlüssel → geheimen Schlüssel (`sk_live_…`) kopieren.
2. Stripe: Entwickler → Webhooks → Endpunkt `https://mein.stundling.app/api/stripe/webhook` mit den Ereignissen `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Das Signing-Secret (`whsec_…`) kopieren.
3. Beide Werte in `/opt/stundling/.env` als `STRIPE_SECRET_KEY` und `STRIPE_WEBHOOK_SECRET` eintragen, App neu starten (Deploy).
4. Stripe: Einstellungen → Kundenportal aktivieren (Kündigung, Zahlungsart, Rechnungen).
5. Umsatzsteuer und Firmenangaben in Stripe hinterlegen (Preise sind netto).

## Rabatte (in Stripe anlegen, die Kasse nimmt Codes an)
- Gründerrabatt: Coupon 20 %, Dauer „für immer“, Promotion-Code mit höchstens 20 Einlösungen.
- Empfehlung (1 Monat gratis für beide): Gutschein-Coupon „1 Monat“ als Promotion-Code je Empfehlung.
- Weitere Gutscheincodes: ebenso als Promotion-Codes.

## Plätze
Ändert sich die Mitgliederzahl, passt die App den Abo-Betrag an, sobald der Inhaber die App öffnet (ohne Nachberechnung, gilt ab der nächsten Zahlung).
