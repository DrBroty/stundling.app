"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createShiftAction, moveShiftAction } from "@/app/plan-actions";
import type { Location, Person, Template } from "@/lib/plan";
import { ActionForm } from "./ActionForm";
import { Dialog } from "./Dialog";
import { ShiftFields } from "./ShiftFields";

export type BoardShift = {
  id: string; userId: string | null; day: string; start: string; end: string; minutes: number;
  title: string; location: string; published: boolean; /** Abwesenheit der Person an diesem Tag, z. B. „Urlaub“ */ away?: string;
};
export type BoardRow = { userId: string | null; name: string; minutes: number };
export type BoardDay = { day: string; label: string; today: boolean };

const initials = (n: string) => n.replace(/\(ich\)/, "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/**
 * Wochenplan: Zeilen = Personen (oben "Offen"), Spalten = Tage.
 * Verschieben: Karte mit der Maus ziehen, oder auf dem Handy/Tablet Karte antippen und dann das Zielfeld antippen.
 */
export type BoardArea = { name: string; tone: number };
export type BoardBar = { label: string; prev: string; next: string; today: string; publish?: string; copy?: string; drafts: number };

export function PlanBoard({ companyId, days, rows, shifts, canEdit, woche, people, locations, templates, ort, bar, areaDefs }: {
  companyId: string; days: BoardDay[]; rows: BoardRow[]; shifts: BoardShift[]; canEdit: boolean; woche: string;
  people?: Person[]; locations?: Location[]; templates?: Template[]; ort?: string | null; bar?: BoardBar; areaDefs?: BoardArea[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [overCell, setOverCell] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [create, setCreate] = useState<{ day: string; userId: string | null } | null>(null);
  const [notice, setNotice] = useState("");
  const [area, setArea] = useState("");
  const defs = new Map((areaDefs ?? []).map((a) => [a.name, a.tone]));
  const areas = [...new Set([...(areaDefs ?? []).map((a) => a.name), ...shifts.map((s) => s.title).filter(Boolean)])];
  const tint = (t: string) => (t ? (defs.get(t) ?? 1 + (areas.indexOf(t) % 4)) : 0);
  const shown = area ? shifts.filter((s) => s.title === area) : shifts;
  const dayMinutes = (d: string) => shown.filter((s) => s.day === d && s.userId).reduce((a, s) => a + s.minutes, 0);
  const rowMinutes = (uid: string | null) => shown.filter((s) => s.userId === uid).reduce((a, s) => a + s.minutes, 0);
  const total = shown.filter((s) => s.userId).reduce((a, s) => a + s.minutes, 0);
  const hrs = (min: number) => (min ? String(Math.round(min / 6) / 10).replace(".", ",") : "–");

  function move(shiftId: string, userId: string | null, day: string) {
    setError("");
    setSelected(null);
    start(async () => {
      const r = await moveShiftAction(companyId, shiftId, userId, day);
      if (r.error) setError(r.error);
      else if (r.warning) { setNotice(r.warning); setTimeout(() => setNotice(""), 6000); }
      router.refresh();
    });
  }

  return (
    <div>
      {bar && (
        <div className="plan-bar">
          <fieldset className="seg" aria-label="Woche wählen">
            <Link href={bar.prev} aria-label="Vorwoche">‹</Link>
            <Link href={bar.today} className="seg-label">{bar.label}</Link>
            <Link href={bar.next} aria-label="Folgewoche">›</Link>
          </fieldset>
          {areas.length > 0 && (
            <fieldset className="chips" aria-label="Nach Schichtname filtern">
              <button type="button" className="chip" aria-pressed={area === ""} onClick={() => setArea("")}>Alle</button>
              {areas.map((a) => <button key={a} type="button" className="chip" aria-pressed={area === a} onClick={() => setArea(area === a ? "" : a)}>{a}</button>)}
            </fieldset>
          )}
          <div className="plan-actions">
            {canEdit && people && <button type="button" className="primary small" onClick={() => setCreate({ day: days.find((d) => d.today)?.day ?? days[0].day, userId: null })}>+ Schicht</button>}
            {canEdit && bar.copy && <Link className="btn small" href={bar.copy}>Woche kopieren</Link>}
            {canEdit && bar.publish && <Link className="btn small" href={bar.publish}>{bar.drafts > 0 ? `Veröffentlichen (${bar.drafts})` : "Veröffentlicht"}</Link>}
          </div>
        </div>
      )}
      <div className="plan-scroll">
        <table className="plan" aria-busy={pending}>
          <thead>
            <tr>
              <th scope="col" className="plan-who">Person</th>
              {days.map((d) => { const [wd, dt] = d.label.split(" "); return <th key={d.day} scope="col" className={d.today ? "today" : undefined}><span className="dh-wd">{wd}</span><span className="dh-date">{dt}</span></th>; })}
              <th scope="col" className="plan-sum">Std.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.userId ?? "open"}>
                <th scope="row" className="plan-who">
                  <span className="who">{row.userId ? <i className="avatar" aria-hidden="true">{initials(row.name)}</i> : <i className="avatar open" aria-hidden="true">+</i>}<span>{row.name}</span></span>
                </th>
                {days.map((d) => {
                  const key = `${row.userId ?? "open"}|${d.day}`;
                  const cell = shown.filter((s) => s.userId === row.userId && s.day === d.day);
                  return (
                    <td
                      key={key}
                      className={`${d.today ? "today " : ""}${overCell === key ? "over" : ""}`}
                      onDragOver={canEdit ? (e) => { e.preventDefault(); setOverCell(key); } : undefined}
                      onDragLeave={canEdit ? () => setOverCell((c) => (c === key ? null : c)) : undefined}
                      onDrop={canEdit ? (e) => { e.preventDefault(); setOverCell(null); const id = e.dataTransfer.getData("text/plain"); if (id) move(id, row.userId, d.day); } : undefined}
                    >
                      {cell.map((s) => (
                        <div
                          key={s.id}
                          className={`shift t${tint(s.title)}${s.published ? "" : " draft"}${s.userId ? "" : " open"}${selected === s.id ? " selected" : ""}`}
                          draggable={canEdit}
                          onDragStart={canEdit ? (e) => { e.dataTransfer.setData("text/plain", s.id); e.dataTransfer.effectAllowed = "move"; } : undefined}
                        >
                          {canEdit ? (
                            <button type="button" className="shift-main" aria-pressed={selected === s.id} onClick={() => setSelected(selected === s.id ? null : s.id)}>
                              <strong>{s.start}–{s.end}</strong>
                              {s.title && <span>{s.title}</span>}
                              {s.location && <span className="muted">{s.location}</span>}
                              {s.away && <span className="badge warn">{s.away}</span>}
                              {!s.published && <span className="badge">Entwurf</span>}
                            </button>
                          ) : (
                            <div className="shift-main">
                              <strong>{s.start}–{s.end}</strong>
                              {s.title && <span>{s.title}</span>}
                              {s.location && <span className="muted">{s.location}</span>}
                              {s.away && <span className="badge warn">{s.away}</span>}
                            </div>
                          )}
                          {canEdit && <Link className="shift-edit" href={`/app/plan/schicht/${s.id}?firma=${companyId}&woche=${woche}`} aria-label={`Schicht ${s.start}–${s.end} bearbeiten`}>Bearbeiten</Link>}
                        </div>
                      ))}
                      {canEdit && !selected && people && (
                        <button type="button" className="cell-add" aria-label={`Schicht anlegen, ${row.name}, ${d.label}`} onClick={() => setCreate({ day: d.day, userId: row.userId })}>+ Schicht</button>
                      )}
                      {canEdit && selected && (
                        <button type="button" className="here" onClick={() => move(selected, row.userId, d.day)}>Hierher</button>
                      )}
                    </td>
                  );
                })}
                <td className="plan-sum">{row.userId ? hrs(rowMinutes(row.userId)) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="plan-who">Stunden</th>
              {days.map((d) => <td key={d.day} className="plan-sum">{hrs(dayMinutes(d.day))}</td>)}
              <td className="plan-sum">{hrs(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {canEdit && people && locations && (
        <Dialog open={create !== null} onClose={() => setCreate(null)} title="Schicht anlegen">
          {create && (
            <ActionForm action={createShiftAction} submit="Schicht anlegen" onSuccess={(m) => { setCreate(null); setNotice(m); router.refresh(); setTimeout(() => setNotice(""), 4000); }}>
              <input type="hidden" name="companyId" value={companyId} />
              <ShiftFields v={{ day: create.day, start: "08:00", end: "16:00", breakMinutes: 30, userId: create.userId ?? "", locationId: ort ?? "", title: "", note: "" }} people={people} locations={locations} templates={templates} areas={areas} />
            </ActionForm>
          )}
        </Dialog>
      )}
      {notice && <output className="toast">{notice}</output>}
      <div aria-live="polite">
        {error && <p className="error" role="alert">{error}</p>}
        {canEdit && !selected && !error && <p className="muted hint">Schicht ziehen oder antippen, dann das Zielfeld wählen.</p>}
        {canEdit && selected && <p className="muted hint">Schicht gewählt. Zielfeld antippen („Hierher“) oder die Schicht noch einmal antippen zum Abbrechen.</p>}
      </div>
    </div>
  );
}
