"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { moveShiftAction } from "@/app/plan-actions";

export type BoardShift = {
  id: string; userId: string | null; day: string; start: string; end: string; minutes: number;
  title: string; location: string; published: boolean;
};
export type BoardRow = { userId: string | null; name: string; minutes: number };
export type BoardDay = { day: string; label: string; today: boolean };

const fmt = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;

/**
 * Wochenplan: Zeilen = Personen (oben "Offen"), Spalten = Tage.
 * Verschieben: Karte mit der Maus ziehen, oder auf dem Handy/Tablet Karte antippen und dann das Zielfeld antippen.
 */
export function PlanBoard({ companyId, days, rows, shifts, canEdit, woche }: {
  companyId: string; days: BoardDay[]; rows: BoardRow[]; shifts: BoardShift[]; canEdit: boolean; woche: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [overCell, setOverCell] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function move(shiftId: string, userId: string | null, day: string) {
    setError("");
    setSelected(null);
    start(async () => {
      const r = await moveShiftAction(companyId, shiftId, userId, day);
      if (r.error) setError(r.error);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="plan-scroll">
        <table className="plan" aria-busy={pending}>
          <thead>
            <tr>
              <th scope="col" className="plan-who">Person</th>
              {days.map((d) => <th key={d.day} scope="col" className={d.today ? "today" : undefined}>{d.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.userId ?? "open"}>
                <th scope="row" className="plan-who">
                  {row.name}
                  <span className="muted hint">{row.userId ? fmt(row.minutes) : "unbesetzt"}</span>
                </th>
                {days.map((d) => {
                  const key = `${row.userId ?? "open"}|${d.day}`;
                  const cell = shifts.filter((s) => s.userId === row.userId && s.day === d.day);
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
                          className={`shift${s.published ? "" : " draft"}${s.userId ? "" : " open"}${selected === s.id ? " selected" : ""}`}
                          draggable={canEdit}
                          onDragStart={canEdit ? (e) => { e.dataTransfer.setData("text/plain", s.id); e.dataTransfer.effectAllowed = "move"; } : undefined}
                        >
                          {canEdit ? (
                            <button type="button" className="shift-main" aria-pressed={selected === s.id} onClick={() => setSelected(selected === s.id ? null : s.id)}>
                              <strong>{s.start}–{s.end}</strong>
                              {s.title && <span>{s.title}</span>}
                              {s.location && <span className="muted">{s.location}</span>}
                              {!s.published && <span className="badge">Entwurf</span>}
                            </button>
                          ) : (
                            <div className="shift-main">
                              <strong>{s.start}–{s.end}</strong>
                              {s.title && <span>{s.title}</span>}
                              {s.location && <span className="muted">{s.location}</span>}
                            </div>
                          )}
                          {canEdit && <Link className="shift-edit" href={`/app/plan/schicht/${s.id}?firma=${companyId}&woche=${woche}`} aria-label={`Schicht ${s.start}–${s.end} bearbeiten`}>Bearbeiten</Link>}
                        </div>
                      ))}
                      {canEdit && selected && (
                        <button type="button" className="here" onClick={() => move(selected, row.userId, d.day)}>Hierher</button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div aria-live="polite">
        {error && <p className="error" role="alert">{error}</p>}
        {canEdit && !selected && !error && <p className="muted hint">Schicht ziehen oder antippen, dann das Zielfeld wählen.</p>}
        {canEdit && selected && <p className="muted hint">Schicht gewählt. Zielfeld antippen („Hierher“) oder die Schicht noch einmal antippen zum Abbrechen.</p>}
      </div>
    </div>
  );
}
