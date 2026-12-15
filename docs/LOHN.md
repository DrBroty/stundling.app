# Lohn und Personalkosten

- Tabellen `member_pay` (Stundenlohn in Cent, Minijob) und `company_pay` (Zuschläge in %). RLS: nur Inhaber und Leitung der Firma lesen und schreiben. Mitarbeiter sehen nichts davon.
- Rechnung in `src/lib/pay.ts` (`grossCents`): Grundlohn auf alle Ist-Stunden, dazu Zuschläge auf Nacht-, Sonntags- und Feiertagsminuten (aus `surchargeMinutes`). Überschneidung Sonntag und Feiertag zählt nur mit dem höheren Satz.
- Minijob-Grenze = aufgerundet(Mindestlohn × 130 ÷ 3). Mindestlohn je Jahr in `MINDESTLOHN` (2026: 13,90, 2027: 14,60). Neues Jahr: Wert ergänzen.
- Jahresgrenze ist die eigentliche Grenze (12 × Monatsgrenze). Die Seite „Kosten“ summiert dafür bei Minijobs die Monate seit Januar.
- Nicht enthalten: Arbeitgeberanteile, Pauschalabgaben, Steuer, Urlaubs-/Krankheitsentgelt. Es ist eine Schätzung aus gestempelten Stunden.

# Stundenkonto und Resturlaub (0.0.9.7)

- Freizeitausgleich = Abwesenheitsart `ausgleich`. `freeDays` nimmt sie aus, das Soll bleibt, das Konto sinkt.
- Konto-Buchungen: Tabelle `balance_bookings` (nur INSERT/SELECT für die App). Fließen über `getSettings().adjustments` in `overview()` ein.
- Verfall: `company_policy.carryover_expiry` ("MM-TT", leer = nie). `vacationBalance` verbraucht den Übertrag zuerst. Rechtlich verfällt Urlaub nur nach Hinweis in Textform (BAG), steht als Hinweis in der Oberfläche.
