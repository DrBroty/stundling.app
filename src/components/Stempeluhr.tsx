"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Run = { id: string; companyId: string; startedAt: string; breakStartedAt: string | null; breakSeconds: number };
type Ev = { type: "start" | "pause" | "resume" | "stop"; entryId: string; at: string; companyId: string };
type Stored = { run: Run | null; queue: Ev[] };

const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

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

export function Stempeluhr({ userId, companyId, companyName, server }: {
  userId: string; companyId: string; companyName: string; server: Run | null;
}) {
  const key = `stundling.stempel.${userId}`;
  const router = useRouter();
  const [state, setState] = useState<Stored>({ run: server, queue: [] });
  const [now, setNow] = useState(0);
  const [online, setOnline] = useState(true);
  const [msg, setMsg] = useState("");
  const syncing = useRef(false);
  const firstServer = useRef(server);
  const stateRef = useRef<Stored>({ run: server, queue: [] });

  const save = useCallback((s: Stored) => {
    stateRef.current = s;
    setState(s);
    try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* voll oder gesperrt */ }
  }, [key]);

  const flush = useCallback(async () => {
    if (syncing.current || !stateRef.current.queue.length) return;
    syncing.current = true;
    try {
      const sent = stateRef.current.queue;
      const res = await fetch("/api/zeit/sync", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: sent }),
      });
      if (res.status === 401) { setMsg("Bitte neu anmelden, damit die Zeiten gesendet werden."); return; }
      if (!res.ok) return; // später erneut
      const { results } = (await res.json()) as { results: { status: string; reason?: string }[] };
      const bad = results.find((r) => r.status !== "ok" && r.reason);
      if (bad) setMsg(bad.reason ?? "");
      const rest = stateRef.current.queue.slice(sent.length);
      // Nach dem Neuladen (refresh) gilt der Serverzustand
      save({ run: stateRef.current.run, queue: rest });
      if (!rest.length) router.refresh();
    } catch {
      /* offline: bleibt in der Warteschlange */
    } finally {
      syncing.current = false;
    }
  }, [router, save]);

  // Beim Start: gespeicherte Warteschlange übernehmen, sonst Serverzustand
  // Liest den Browser-Speicher (externes System) erst nach dem Laden, damit Server- und Browser-HTML gleich sind.
  useEffect(() => {
    let stored: Stored | null = null;
    try { stored = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { /* ignorieren */ }
    // oxlint-disable-next-line react/set-state-in-effect
    if (stored?.queue?.length) save(stored);
    else save({ run: firstServer.current, queue: [] });
    setOnline(navigator.onLine);
    setNow(Date.now());
    const on = () => { setOnline(true); void flush(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const t = setInterval(() => { setNow(Date.now()); }, 1000);
    const s = setInterval(() => void flush(), 20_000);
    void flush();
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(t); clearInterval(s); };
  }, [key, flush, save]);

  // Neue Serverdaten (nach refresh), solange nichts wartet
  useEffect(() => {
    if (!stateRef.current.queue.length) save({ run: server, queue: [] });
  }, [server, save]);

  function send(type: Ev["type"]) {
    setMsg("");
    const cur = stateRef.current;
    const ev: Ev = {
      type, at: new Date().toISOString(), companyId: cur.run?.companyId ?? companyId,
      entryId: type === "start" ? crypto.randomUUID() : cur.run!.id,
    };
    save({ run: reduce(cur.run, ev), queue: [...cur.queue, ev] });
    void flush();
  }

  const run = state.run;
  const onBreak = !!run?.breakStartedAt;
  const total = run && now ? (now - Date.parse(run.startedAt)) / 1000 : 0;
  const brk = run && now ? run.breakSeconds + (run.breakStartedAt ? (now - Date.parse(run.breakStartedAt)) / 1000 : 0) : 0;
  const pending = state.queue.length;

  return (
    <section className="card stempel" aria-label="Stempeluhr">
      <p className="muted" style={{ margin: 0 }}>{companyName}</p>
      <output className="clock" aria-live="off">{run ? fmtClock(total - brk) : "00:00:00"}</output>
      <p className="muted" style={{ margin: "0 0 1rem" }}>
        {!run && "Nicht eingestempelt"}
        {run && !onBreak && `Seit ${new Date(run.startedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })} Uhr`}
        {run && onBreak && now > 0 && `Pause seit ${fmtClock((now - Date.parse(run.breakStartedAt!)) / 1000).slice(3)} min`}
        {run && brk > 0 && !onBreak && ` · Pause bisher ${Math.round(brk / 60)} min`}
      </p>
      <div className="row stempel-buttons">
        {!run && <button className="primary big tactile" onClick={() => send("start")}>Einstempeln</button>}
        {run && !onBreak && <button className="big tactile" onClick={() => send("pause")}>Pause</button>}
        {run && onBreak && <button className="primary big tactile" onClick={() => send("resume")}>Weiter</button>}
        {run && <button className="big danger tactile" onClick={() => send("stop")}>Ausstempeln</button>}
      </div>
      <div aria-live="polite">
        {!online && <p className="warn">Offline: Stempeln geht weiter und wird später gesendet.</p>}
        {pending > 0 && <p className="muted">{pending} {pending === 1 ? "Ereignis wartet" : "Ereignisse warten"} auf Übertragung.</p>}
        {msg && <p className="error" role="alert">{msg}</p>}
      </div>
    </section>
  );
}
