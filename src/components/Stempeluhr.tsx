"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "./Icon";

type Run = { id: string; companyId: string; startedAt: string; breakStartedAt: string | null; breakSeconds: number };
type Ev = {
  type: "start" | "pause" | "resume" | "stop"; entryId: string; at: string; companyId: string;
  /** true: ohne Server-Kontakt erfasst. Der Server setzt live (false) immer seine eigene Zeit. */
  offline: boolean; deviceId: string; clockBack: boolean;
};
/** Merkt sich Serverzeit und Gerätezeit beim letzten Kontakt, um die Gerätezeit zu korrigieren und Zurückstellen zu erkennen. */
type Clock = { offset: number; local: number };
/** `at`: Serverzeit, zu der `run` zuletzt bestätigt wurde. Ältere Seiten (aus dem Speicher) überschreiben ihn nicht. */
type Stored = { run: Run | null; queue: Ev[]; at?: string };
/** Nach dieser Zeit gilt eine Sendung als gescheitert (WLAN ohne Internet hängt sonst minutenlang) */
const SEND_TIMEOUT_MS = 10_000;

const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

function deviceId(): string {
  try {
    let d = localStorage.getItem("stundling.device");
    if (!d) { d = crypto.randomUUID(); localStorage.setItem("stundling.device", d); }
    return d;
  } catch { return "unbekannt"; }
}

/** Reduziert den lokalen Zustand um ein Ereignis (gleiche Regeln wie auf dem Server). */
function reduce(run: Run | null, ev: Ev): Run | null {
  if (ev.type === "start") return run ?? { id: ev.entryId, companyId: ev.companyId, startedAt: ev.at, breakStartedAt: null, breakSeconds: 0 };
  if (!run || run.id !== ev.entryId) return run;
  if (ev.type === "pause") return run.breakStartedAt ? run : { ...run, breakStartedAt: ev.at };
  if (ev.type === "resume") {
    if (!run.breakStartedAt) return run;
    const add = Math.max(0, (Date.parse(ev.at) - Date.parse(run.breakStartedAt)) / 1000);
    return { ...run, breakStartedAt: null, breakSeconds: run.breakSeconds + add };
  }
  return null;
}

export function Stempeluhr({ userId, companyId, companyName, server, serverAt, compact, todayLabel }: {
  userId: string; companyId: string; companyName: string; server: Run | null;
  /** Serverzeit, zu der `server` gelesen wurde */
  serverAt: string;
  /** Kleinere Fassung für die Übersicht */
  compact?: boolean;
  /** Text, wenn nicht eingestempelt (z. B. „Heute bisher 7:30 h“) */
  todayLabel?: string;
}) {
  const key = `stundling.stempel.${userId}`;
  const clockKey = `stundling.uhr.${userId}`;
  const router = useRouter();
  const [state, setState] = useState<Stored>({ run: server, queue: [], at: serverAt });
  const [now, setNow] = useState(0);
  const [online, setOnline] = useState(true);
  const [msg, setMsg] = useState("");
  const syncing = useRef(false);
  const failed = useRef(false);
  const offsetRef = useRef(0);
  const firstServer = useRef({ run: server, at: serverAt });
  const stateRef = useRef<Stored>({ run: server, queue: [], at: serverAt });

  const save = useCallback((s: Stored) => {
    stateRef.current = s;
    setState(s);
    try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* voll oder gesperrt */ }
  }, [key]);

  const readClock = useCallback((): Clock | null => {
    try { return JSON.parse(localStorage.getItem(clockKey) ?? "null"); } catch { return null; }
  }, [clockKey]);
  const noteServer = useCallback((serverTime: string) => {
    const t = Date.parse(serverTime);
    if (Number.isNaN(t)) return;
    const c: Clock = { offset: t - Date.now(), local: Date.now() };
    offsetRef.current = c.offset;
    try { localStorage.setItem(clockKey, JSON.stringify(c)); } catch { /* voll oder gesperrt */ }
  }, [clockKey]);

  /** Stand vom Server übernehmen, außer es warten noch Stempel oder es ist schon ein neuerer Stand bekannt. */
  const adopt = useCallback((run: Run | null, at: string) => {
    const cur = stateRef.current;
    if (cur.queue.length || (cur.at && Date.parse(at) < Date.parse(cur.at))) return;
    save({ run, queue: [], at });
  }, [save]);

  /** Sendung gescheitert: Ab jetzt zählt für alles Wartende die Zeit des Drückens, nicht die der späteren Übertragung. */
  const markOffline = useCallback(() => {
    failed.current = true;
    const cur = stateRef.current;
    if (cur.queue.some((e) => !e.offline)) save({ ...cur, queue: cur.queue.map((e) => ({ ...e, offline: true })) });
  }, [save]);

  /** Leerer Abgleich: hält den letzten Serverkontakt und den angezeigten Stand aktuell. */
  const heartbeat = useCallback(async () => {
    if (syncing.current || stateRef.current.queue.length || !navigator.onLine) return;
    try {
      const res = await fetch("/api/zeit/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: [], deviceId: deviceId() }), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
      if (!res.ok) return;
      const j = (await res.json()) as { serverTime?: string; running?: Run | null };
      if (j.serverTime) {
        noteServer(j.serverTime);
        failed.current = false;
        if (j.running !== undefined) adopt(j.running, j.serverTime);
      }
    } catch { /* offline */ }
  }, [noteServer, adopt]);

  const flush = useCallback(async () => {
    if (syncing.current || !stateRef.current.queue.length) return;
    syncing.current = true;
    try {
      const sent = stateRef.current.queue;
      const res = await fetch("/api/zeit/sync", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: sent, deviceId: deviceId() }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (res.status === 401) { markOffline(); setMsg("Bitte neu anmelden, damit die Zeiten gesendet werden."); return; }
      if (!res.ok) { markOffline(); return; } // später erneut
      const { results, serverTime, running } = (await res.json()) as {
        results: { status: string; reason?: string }[]; serverTime?: string; running?: Run | null;
      };
      if (serverTime) noteServer(serverTime);
      failed.current = false;
      const bad = results.find((r) => r.status !== "ok" && r.reason);
      if (bad) setMsg(bad.reason ?? "");
      const rest = stateRef.current.queue.slice(sent.length);
      // Ab jetzt gilt, was der Server als laufend meldet (plus Stempel, die inzwischen dazukamen)
      const run = running === undefined ? stateRef.current.run : rest.reduce(reduce, running);
      save({ run, queue: rest, at: serverTime ?? stateRef.current.at });
      if (!rest.length) router.refresh();
    } catch {
      markOffline(); /* bleibt in der Warteschlange */
    } finally {
      syncing.current = false;
    }
  }, [router, save, noteServer, markOffline]);

  // Beim Start: gespeicherte Warteschlange übernehmen, sonst Serverzustand
  // Liest den Browser-Speicher (externes System) erst nach dem Laden, damit Server- und Browser-HTML gleich sind.
  useEffect(() => {
    let stored: Stored | null = null;
    try { stored = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { /* ignorieren */ }
    // Gespeicherte Stempel wurden nie bestätigt: Es zählt die Zeit des Drückens.
    // oxlint-disable-next-line react/set-state-in-effect
    if (stored?.queue?.length) save({ ...stored, queue: stored.queue.map((e) => ({ ...e, offline: true })) });
    // Seite aus dem Speicher (offline, schwaches Netz) ist älter als der gemerkte Stand: dann gilt der gemerkte.
    else if (stored?.at && Date.parse(stored.at) > Date.parse(firstServer.current.at)) save({ run: stored.run, queue: [], at: stored.at });
    else save({ run: firstServer.current.run, queue: [], at: firstServer.current.at });
    setOnline(navigator.onLine);
    offsetRef.current = readClock()?.offset ?? 0;
    setNow(Date.now() + offsetRef.current);
    void heartbeat();
    const on = () => { setOnline(true); void flush(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const t = setInterval(() => { setNow(Date.now() + offsetRef.current); }, 1000);
    const h = setInterval(() => void heartbeat(), 60_000);
    const s = setInterval(() => void flush(), 20_000);
    void flush();
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(t); clearInterval(s); clearInterval(h); };
  }, [key, flush, save, heartbeat, readClock]);

  // Neue Serverdaten (nach refresh), solange nichts wartet
  useEffect(() => {
    adopt(server, serverAt);
  }, [server, serverAt, adopt]);

  function send(type: Ev["type"]) {
    setMsg("");
    const cur = stateRef.current;
    // Gerätezeit mit dem letzten Serverabgleich korrigieren. Lief die Uhr seitdem rückwärts, wird das gemeldet.
    const clock = readClock();
    const local = Date.now();
    const clockBack = !!clock && local < clock.local - 5000;
    const ev: Ev = {
      type, at: new Date(local + (clock && !clockBack ? clock.offset : 0)).toISOString(), companyId: cur.run?.companyId ?? companyId,
      entryId: type === "start" ? crypto.randomUUID() : cur.run!.id,
      offline: !navigator.onLine || cur.queue.length > 0 || failed.current, deviceId: deviceId(), clockBack,
    };
    save({ ...cur, run: reduce(cur.run, ev), queue: [...cur.queue, ev] });
    void flush();
  }

  const run = state.run;
  const onBreak = !!run?.breakStartedAt;
  const total = run && now ? (now - Date.parse(run.startedAt)) / 1000 : 0;
  const brk = run && now ? run.breakSeconds + (run.breakStartedAt ? (now - Date.parse(run.breakStartedAt)) / 1000 : 0) : 0;
  const pending = state.queue.length;
  const mode = !run ? "idle" : onBreak ? "break" : "running";
  const since = run ? new Date(run.startedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) : "";
  const hm = (sec: number) => { const m = Math.max(0, Math.floor(sec / 60)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`; };
  const work = Math.max(0, total - brk);

  return (
    <section className={`clock-card${compact ? " compact" : ""}${mode === "running" ? " is-running" : mode === "break" ? " is-break" : ""}`} aria-label="Stempeluhr">
      <div className="clock-top">
        <span className="clock-company" title={companyName}>{companyName}</span>
        <output className={`clock-state${mode === "running" ? " is-running" : mode === "break" ? " is-break" : ""}`}>
          <i className="status-dot" aria-hidden="true" />
          {mode === "idle" ? "Nicht eingestempelt" : mode === "break" ? "Pause" : "Eingestempelt"}
        </output>
      </div>
      <div className="clock-main">
        <output className="clock-time" aria-live="off" aria-label={run ? `Arbeitszeit ${fmtClock(total - brk)}` : "Arbeitszeit 0 Stunden"}>{run ? fmtClock(total - brk) : "00:00:00"}</output>
        <p className="clock-sub">
          {!run && (todayLabel ?? "Bereit zum Einstempeln.")}
          {run && !onBreak && <>Seit {since} Uhr{brk >= 60 && <> · Pause bisher {Math.round(brk / 60)} min</>}</>}
          {run && onBreak && now > 0 && <>Pause seit {fmtClock((now - Date.parse(run.breakStartedAt!)) / 1000).slice(3)} min · gestartet {since} Uhr</>}
        </p>
      </div>
      <div className={`stempel-buttons${run ? " two-up" : ""}`}>
        {!run && <button className="primary big" onClick={() => send("start")}><Icon name="play" />Einstempeln</button>}
        {run && !onBreak && <button className="big" onClick={() => send("pause")}><Icon name="pause" />Pause</button>}
        {run && onBreak && <button className="primary big" onClick={() => send("resume")}><Icon name="play" />Weiter</button>}
        {run && <button className="big danger" onClick={() => send("stop")}><Icon name="stop" />Ausstempeln</button>}
      </div>
      {run && now > 0 && total > 0 && (
        <div className="clock-strip">
          <div className="day-strip" aria-hidden="true">
            <i className="ds-work" style={{ flexGrow: Math.max(work, 1) }} />
            {brk > 0 && <i className="ds-break" style={{ flexGrow: brk }} />}
            <i className="ds-now" />
          </div>
          <p className="day-legend"><span>Arbeit <b>{hm(work)}</b></span><span>Pause <b>{hm(brk)}</b></span></p>
        </div>
      )}
      <div className="clock-foot" aria-live="polite">
        {!online && <p className="sync-line is-offline"><Icon name="cloudOff" />Offline: Stempeln geht weiter und wird später gesendet.</p>}
        {pending > 0 && <p className="sync-line is-pending"><Icon name="sync" />{pending} {pending === 1 ? "Ereignis wartet" : "Ereignisse warten"} auf Übertragung.</p>}
        {now > 0 && online && pending === 0 && !msg && <p className="sync-line"><Icon name="cloud" />Alles übertragen.</p>}
        {msg && <p className="error sync-msg" role="alert">{msg}</p>}
      </div>
    </section>
  );
}
