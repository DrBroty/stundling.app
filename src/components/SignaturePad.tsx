"use client";
import { useRef, useState } from "react";

const W = 600;
const H = 200;
type Stroke = [number, number][];

/** Unterschriftsfeld (Finger, Stift oder Maus). Schreibt die Striche als JSON in ein verstecktes Feld "strokes". */
export function SignaturePad() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const [value, setValue] = useState("[]");
  const [count, setCount] = useState(0);

  const ctx = () => {
    const c = canvas.current?.getContext("2d");
    if (c && canvas.current) {
      c.lineWidth = 3;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = getComputedStyle(canvas.current).color;
    }
    return c;
  };
  const point = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(W, ((e.clientX - r.left) * W) / r.width)), Math.max(0, Math.min(H, ((e.clientY - r.top) * H) / r.height))];
  };
  const sync = () => { setValue(JSON.stringify(strokes.current)); setCount(strokes.current.length); };

  function down(e: React.PointerEvent) {
    e.preventDefault();
    canvas.current!.setPointerCapture(e.pointerId);
    if (strokes.current.length >= 30) return;
    const p = point(e);
    current.current = [p];
    const c = ctx();
    c?.beginPath();
    c?.moveTo(p[0], p[1]);
  }
  function move(e: React.PointerEvent) {
    const s = current.current;
    if (!s) return;
    const p = point(e);
    const last = s[s.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2 || s.length >= 600) return;
    s.push(p);
    const c = ctx();
    c?.lineTo(p[0], p[1]);
    c?.stroke();
  }
  function up() {
    const s = current.current;
    current.current = null;
    if (s && s.length >= 2) { strokes.current.push(s); sync(); }
    else if (s) { // bloßer Punkt: als kurzer Strich
      s.push([s[0][0] + 0.5, s[0][1] + 0.5]);
      strokes.current.push(s);
      sync();
    }
  }
  function clear() {
    strokes.current = [];
    ctx()?.clearRect(0, 0, W, H);
    sync();
  }

  return (
    <div>
      <canvas
        ref={canvas} width={W} height={H} className="sig-pad"
        aria-label="Unterschriftsfeld. Mit Finger, Stift oder Maus zeichnen."
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      />
      <input type="hidden" name="strokes" value={value} />
      <div className="row between" style={{ marginTop: ".5rem" }}>
        <span className="muted hint">{count === 0 ? "Hier unterschreiben" : "Unterschrift bereit"}</span>
        <button type="button" className="small" onClick={clear} disabled={count === 0}>Löschen</button>
      </div>
    </div>
  );
}
