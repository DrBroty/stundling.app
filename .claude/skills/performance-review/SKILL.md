---
name: performance-review
description: Führt eine messbasierte Performance-Prüfung für Stundling durch.
---

# Performance Review

1. Prüfumfang, Gerät, Browser und Netzwerk dokumentieren.
2. Baseline erfassen.
3. LCP, INP, CLS, JS-Größe, DB-Latenz und Anzahl Requests betrachten, soweit relevant.
4. Größte Ursachen nach Nutzerwirkung priorisieren.
5. Kleinste sinnvolle Änderung umsetzen.
6. Vorher/Nachher unter vergleichbaren Bedingungen messen.
7. Ergebnisse und offene Punkte festhalten.

Orientierungswerte für Core Web Vitals: LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1 (p75). Keine Erreichung behaupten, wenn die Messung fehlt.

Stundling-Sicherheit beachten: Caching niemals mandantenübergreifend, keine ungeschützten privaten Daten. Keine Optimierung durch Abschwächen von RLS oder Auth.
