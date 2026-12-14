/**
 * Minimaler PDF-Schreiber ohne Abhängigkeiten: A4, Helvetica (ohne Einbettung), Text und Linien.
 * Reicht für Nachweise und Listen. Umlaute gehen über WinAnsi (cp1252).
 */
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
};
export const A4 = { w: 595, h: 842 };

function encode(s: string): Buffer {
  const out: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const b = CP1252[ch] ?? (cp < 256 && (cp >= 32 || cp === 9) ? cp : 63);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c); // ( ) \ maskieren
    out.push(b === 9 ? 32 : b);
  }
  return Buffer.from(out);
}

type Op = { kind: "text"; x: number; y: number; size: number; bold: boolean; text: string } | { kind: "line"; x1: number; y1: number; x2: number; y2: number; w: number };

export class Pdf {
  private pages: Op[][] = [[]];
  title = "";

  get pageCount() { return this.pages.length; }
  addPage() { this.pages.push([]); }
  /** y wird von oben gemessen (wie auf Papier), nicht wie in PDF von unten. */
  text(x: number, y: number, text: string, size = 10, bold = false) {
    this.pages[this.pages.length - 1].push({ kind: "text", x, y, size, bold, text });
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.5) {
    this.pages[this.pages.length - 1].push({ kind: "line", x1, y1, x2, y2, w });
  }
  /** Für Fußzeilen nachträglich auf Seite i (ab 0) schreiben */
  textOnPage(i: number, x: number, y: number, text: string, size = 8) {
    this.pages[i].push({ kind: "text", x, y, size, bold: false, text });
  }

  build(): Buffer {
    // Objekte: 1 Katalog, 2 Seiten, 3 Helvetica, 4 Helvetica-Bold, 5 Info, dann je Seite Inhalt (6+2i) und Seite (7+2i)
    const n = this.pages.length;
    const objs: Buffer[] = [];
    const set = (num: number, body: Buffer | string) => { objs[num] = typeof body === "string" ? Buffer.from(body, "latin1") : body; };
    set(1, "<< /Type /Catalog /Pages 2 0 R >>");
    set(2, `<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => `${7 + i * 2} 0 R`).join(" ")}] >>`);
    set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    set(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    set(5, Buffer.concat([Buffer.from("<< /Title ("), encode(this.title), Buffer.from(") /Producer (Stundling) >>")]));
    this.pages.forEach((ops, i) => {
      const chunks: Buffer[] = [Buffer.from("0.5 w\n")];
      for (const op of ops) {
        if (op.kind === "line") {
          chunks.push(Buffer.from(`${op.w} w ${op.x1} ${A4.h - op.y1} m ${op.x2} ${A4.h - op.y2} l S\n`));
        } else {
          chunks.push(Buffer.from(`BT /${op.bold ? "F2" : "F1"} ${op.size} Tf ${op.x} ${A4.h - op.y} Td (`), encode(op.text), Buffer.from(") Tj ET\n"));
        }
      }
      const content = Buffer.concat(chunks);
      set(6 + i * 2, Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from("\nendstream")]));
      set(7 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    });

    const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
    let len = parts[0].length;
    const offsets: number[] = [];
    for (let num = 1; num < objs.length; num++) {
      offsets[num] = len;
      const chunk = Buffer.concat([Buffer.from(`${num} 0 obj\n`), objs[num], Buffer.from("\nendobj\n")]);
      parts.push(chunk);
      len += chunk.length;
    }
    const count = objs.length;
    let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let num = 1; num < count; num++) xref += `${String(offsets[num]).padStart(10, "0")} 00000 n \n`;
    xref += `trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${len}\n%%EOF\n`;
    parts.push(Buffer.from(xref, "latin1"));
    return Buffer.concat(parts);
  }
}
