# Schichttausch

Ablauf: Person bietet eine **eigene, veröffentlichte, künftige** Schicht an (an alle Kollegen oder an eine Person) → Kollege übernimmt → Inhaber/Leitung genehmigt → erst dann wechselt die Schicht die Person.

- Tabelle `shift_swaps`; nur lesbar (alle Mitglieder der Firma). Schreiben nur über SQL-Funktionen `swap_offer`, `swap_take`, `swap_withdraw`, `swap_decide` (SECURITY DEFINER, prüfen Rechte selbst).
- Pro Schicht höchstens ein laufender Tausch (Unique-Index).
- Leitung (nicht Inhaber) entscheidet nicht über einen Tausch, an dem sie selbst beteiligt ist.
- Genehmigen scheitert bei Überschneidung (Gist-Constraint der Schichten) oder wenn die Schicht inzwischen geändert wurde.
- Wer übernommen hat, kann wieder abspringen (Angebot wird wieder offen).
- Noch nicht: Push-Meldungen zum Tausch, Zwei-Wege-Tausch (zwei Schichten gegeneinander), Prüfung der Ruhezeit beim Genehmigen (die Leitung sieht ArbZG-Hinweise im Monat).
