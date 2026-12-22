"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Code = { code: string; svg: string; expiresAt: number };
type Done = { userName: string; action: "start" | "stop"; at: string };

const time = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** Vollbild für das Tablet: QR-Code mit Timer. Jeder Code gilt einmal und 2 Minuten. */
export function TerminalScreen({ name, company, pin }: { name: string; company: string; pin: boolean }) {
  const [code, setCode] = useState<Code | null>(null);
  const [left, setLeft] = useState(0);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState("");
  const [clock, setClock] = useState("");
  const [pinMode, setPinMode] = useState(false);
  const [digits, setDigits] = useState("");
  const [pinError, setPinError] = useState("");
  const current = useRef<Code | null>(null);
  const busy = useRef(false);
  const sending = useRef(false);
  // Serverzeit minus Tablet-Uhr: Eine falsch gehende Tablet-Uhr darf weder Codes verwerfen noch eine falsche Uhrzeit zeigen
  const offset = useRef(0);

  const fresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await fetch("/api/terminal/code", { method: "POST" });
      if (r.status === 401) { setError("Dieses Terminal ist nicht mehr gültig. Bitte in der App neu koppeln."); return; }
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { code: string; svg: string; expiresAt: string; now: string };
      offset.current = Date.parse(j.now) - Date.now();
      const c = { code: j.code, svg: j.svg, expiresAt: new Date(j.expiresAt).getTime() };
      current.current = c; setCode(c); setError("");
    } catch { setError("Keine Verbindung. Es wird erneut versucht."); }
    finally { busy.current = false; }
  }, []);

  useEffect(() => { const t = setTimeout(fresh, 0); return () => clearTimeout(t); }, [fresh]);

  // Timer, Uhr und Ablauf
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now() + offset.current;
      setClock(new Date(now).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }));
      const c = current.current;
      if (!c) return;
      const s = Math.max(0, Math.ceil((c.expiresAt - now) / 1000));
      setLeft(s);
      if (s === 0 && !done) fresh();
    }, 500);
    return () => clearInterval(t);
  }, [fresh, done]);

  // Abfragen, ob der Code benutzt wurde
  useEffect(() => {
    if (done) return;
    const t = setInterval(async () => {
      const c = current.current;
      if (!c) return;
      try {
        const r = await fetch("/api/terminal/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: c.code }) });
        if (!r.ok) return;
        const s = (await r.json()) as { state: string; userName?: string; action?: "start" | "stop"; at?: string };
        if (s.state === "used" && s.userName && s.action) {
          setDone({ userName: s.userName, action: s.action, at: s.at ?? new Date().toISOString() });
          current.current = null; setCode(null);
        } else if (s.state === "expired") fresh();
      } catch { /* nächster Versuch */ }
    }, 2000);
    return () => clearInterval(t);
  }, [done, fresh]);

  // Bestätigung 5 Sekunden zeigen, dann neuer Code
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => { setDone(null); fresh(); }, 5000);
    return () => clearTimeout(t);
  }, [done, fresh]);

  // Ohne Eingabe nach 30 Sekunden zurück zum QR-Code
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arm = () => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => { setPinMode(false); setDigits(""); setPinError(""); }, 30_000);
  };

  const press = async (d: string) => {
    if (sending.current) return; // läuft schon: ein zweiter Tipp würde sofort wieder ausstempeln
    arm();
    const next = (digits + d).slice(0, 6);
    setDigits(next);
    setPinError("");
    if (next.length < 6) return;
    sending.current = true;
    try {
      const r = await fetch("/api/terminal/pin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: next }) });
      const j = (await r.json()) as { userName?: string; action?: "start" | "stop"; at?: string; error?: string };
      if (r.ok && j.userName && j.action) {
        setDone({ userName: j.userName, action: j.action, at: j.at ?? new Date().toISOString() });
        setPinMode(false);
      } else setPinError(j.error ?? "Das hat nicht geklappt");
    } catch { setPinError("Keine Verbindung"); }
    finally { sending.current = false; }
    setDigits("");
  };

  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <main className="terminal">
      <header className="terminal-head">
        <div><strong>{company}</strong><br /><span className="muted">{name}</span></div>
        <div className="terminal-clock" aria-label="Uhrzeit">{clock}</div>
      </header>
      {done ? (
        <section className="terminal-body terminal-done" aria-live="polite">
          <h1>{done.userName}</h1>
          <p>{done.action === "start" ? "Eingestempelt" : "Ausgestempelt"} um {time(done.at)} Uhr</p>
        </section>
      ) : pinMode ? (
        <section className="terminal-body">
          <h1>PIN eingeben</h1>
          <output className="terminal-pin" aria-live="polite">{"●".repeat(digits.length)}{"○".repeat(6 - digits.length)}</output>
          <div className="terminal-keys">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} type="button" onClick={() => press(d)}>{d}</button>)}
            <button type="button" onClick={() => { setDigits(""); setPinError(""); }} aria-label="Eingabe löschen">C</button>
            <button type="button" onClick={() => press("0")}>0</button>
            <button type="button" onClick={() => { setPinMode(false); setDigits(""); setPinError(""); }}>QR</button>
          </div>
          {pinError && <p className="error" role="alert">{pinError}</p>}
        </section>
      ) : (
        <section className="terminal-body">
          <h1>Zum Stempeln scannen</h1>
          <p className="muted">Mit der Kamera des Handys scannen, in Stundling bestätigen.</p>
          {code ? <div className="terminal-qr" aria-label="QR-Code zum Stempeln" dangerouslySetInnerHTML={{ __html: code.svg }} /> : <div className="terminal-qr" />}
          <p className="terminal-timer" aria-live="off">Gültig noch <strong>{code ? mm : "–"}</strong></p>
          <div className="terminal-bar" aria-hidden="true"><span style={{ transform: `scaleX(${code ? Math.min(1, left / 120) : 0})` }} /></div>
          {error && <p className="error" role="alert">{error}</p>}
          {pin && <button type="button" className="terminal-pin-link" onClick={() => { setPinMode(true); arm(); }}>Kein Smartphone? Mit PIN stempeln</button>}
        </section>
      )}
    </main>
  );
}
