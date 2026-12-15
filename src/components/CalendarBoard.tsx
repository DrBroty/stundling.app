"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createCalendarEntryAction, deleteCalendarEntryAction } from "@/app/kalender-actions";
import { ActionForm } from "./ActionForm";
import { Dialog } from "./Dialog";

export type CalItem = { key: string; kind: "entry" | "absence" | "closure"; id?: string; time?: string | null; title: string; tone: 0 | 1 | 2 | 3 | 4; label?: string; note?: string };
export type CalDay = { day: string; num: number; dim: boolean; today: boolean; weekday: string; holiday?: string; items: CalItem[] };

const CATS = [["reservierung", "Reservierung"], ["veranstaltung", "Veranstaltung"], ["termin", "Termin"], ["intern", "Intern"], ["sonstiges", "Sonstiges"]] as const;
const fmtLong = (d: string) => new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

/**
 * Kalender: Monatsraster (Montag zuerst) oder Woche. Tag antippen = Tagesliste mit Eintragen (Leitung).
 * Handy: im Monat nur farbige Balken, Text steht in der Tagesliste.
 */
export function CalendarBoard({ companyId, canEdit, days, view, toolbar }: { companyId: string; canEdit: boolean; days: CalDay[]; view: "monat" | "woche"; toolbar: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const current = days.find((d) => d.day === open) ?? null;
  const first = days.find((d) => !d.dim) ?? days[0];
  const done = (m: string) => { setAdding(null); setNotice(m); router.refresh(); setTimeout(() => setNotice(""), 4000); };

  return (
    <div>
      <div className="plan-bar">
        {toolbar}
        {canEdit && <div className="plan-actions"><button type="button" className="primary small" onClick={() => setAdding((days.find((d) => d.today) ?? first).day)}>+ Neuer Eintrag</button></div>}
      </div>
      <div className={`cal cal-${view}`}>
        <div className="cal-head">{["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"].map((n) => <span key={n}><b>{n}</b><i>{n.slice(0, 2)}</i></span>)}</div>
        <div className="cal-grid">
          {days.map((d) => (
            <button key={d.day} type="button" className={`cal-day${d.dim ? " dim" : ""}${d.today ? " today" : ""}${d.holiday ? " holiday" : ""}`} onClick={() => setOpen(d.day)} aria-label={`${fmtLong(d.day)}${d.holiday ? `, ${d.holiday}` : ""}, ${d.items.length} Einträge`}>
              <span className="cal-num">{view === "woche" && <em className="cal-wd">{d.weekday}</em>}{d.num}{d.today && <span className="badge today-badge">Heute</span>}</span>
              {d.holiday && <span className="cal-hol">{d.holiday}</span>}
              {d.items.map((i) => (
                <span key={i.key} className={`cal-item t${i.tone}`}>
                  <span className="cal-txt">{i.label ? `${i.label} · ` : ""}{i.time && <b>{i.time}</b>} {i.title}</span>
                </span>
              ))}
            </button>
          ))}
        </div>
      </div>

      <Dialog open={current !== null} onClose={() => setOpen(null)} title={current ? fmtLong(current.day) : "Tag"}>
        {current && (
          <div className="stack">
            {current.holiday && <p className="muted">{current.holiday}</p>}
            {current.items.length === 0 && <p className="muted">Keine Einträge.</p>}
            <ul className="list">
              {current.items.map((i) => (
                <li key={i.key}>
                  <div className="row between">
                    <span className={`cal-item t${i.tone}`}><span className="cal-txt">{i.label ? `${i.label} · ` : ""}{i.time && <b>{i.time}</b>} {i.title}</span></span>
                    {canEdit && i.kind === "entry" && i.id && (
                      <ActionForm action={deleteCalendarEntryAction} submit="Löschen" quiet onSuccess={() => { setOpen(null); router.refresh(); }}>
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="id" value={i.id} />
                      </ActionForm>
                    )}
                  </div>
                  {i.note && <p className="muted hint">{i.note}</p>}
                </li>
              ))}
            </ul>
            {canEdit && <button type="button" className="primary" onClick={() => { const d = current.day; setOpen(null); setAdding(d); }}>+ Eintrag für diesen Tag</button>}
          </div>
        )}
      </Dialog>

      <Dialog open={adding !== null} onClose={() => setAdding(null)} title="Neuer Eintrag">
        {adding && (
          <ActionForm action={createCalendarEntryAction} submit="Eintragen" onSuccess={done}>
            <input type="hidden" name="companyId" value={companyId} />
            <label htmlFor="ce-title">Titel</label>
            <input id="ce-title" name="title" maxLength={80} required />
            <div className="two">
              <div><label htmlFor="ce-day">Tag</label><input id="ce-day" name="day" type="date" defaultValue={adding} required /></div>
              <div><label htmlFor="ce-time">Uhrzeit (optional)</label><input id="ce-time" name="time" type="time" /></div>
            </div>
            <label htmlFor="ce-cat">Art</label>
            <select id="ce-cat" name="category" defaultValue="termin">{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <label htmlFor="ce-note">Notiz (optional)</label>
            <input id="ce-note" name="note" maxLength={500} />
          </ActionForm>
        )}
      </Dialog>
      {notice && <output className="toast">{notice}</output>}
    </div>
  );
}
