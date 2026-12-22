/**
 * Minimaler PDF-Schreiber ohne Abhängigkeiten: A4, Helvetica (ohne Einbettung), Text und Linien.
 * Reicht für Nachweise und Listen. Zeichen gehen über WinAnsi (cp1252). Was dort fehlt, wird umgeschrieben (ł → l, Ж → Zh), nie weggelassen.
 */
const CP1252: Record<string, number> = {};
[..."€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ"].forEach((ch, i) => { if (ch !== " ") CP1252[ch] = 0x80 + i; });
CP1252["−"] = 0x96; // Minuszeichen (U+2212) sieht aus wie der Halbgeviertstrich

const pairs = (from: string, to: string) => Object.fromEntries([...from].map((c, i) => [c, to.split(" ")[i]]));
/** Buchstaben, die sich nicht in Grundbuchstabe und Akzent zerlegen lassen */
const TRANSLIT: Record<string, string> = {
  ...pairs("łŁđĐıŋŊħĦŧŦĸſəƏ", "l L d D i n N h H t T k s e E"),
  ...pairs("абвгґдеєжзиіїклмнопрстуфхцчшщыэюяђѓјљњћќџў", "a b v g g d e ye zh z i i yi k l m n o p r s t u f kh ts ch sh shch y e yu ya dj g j lj nj c k dz u"),
  ...pairs("αβγδεζηθικλμνξοπρσςτυφχψω", "a v g d e z i th i k l m n x o p r s s t y f ch ps o"),
  "ъ": "", "ь": "", "й": "j", "ё": "jo",
  "‐": "-", "‑": "-", "‒": "–", "―": "—", "′": "'", "″": '"', "→": "->", "←": "<-", "≤": "<=", "≥": ">=", "✓": "x", "☐": "[ ]",
};
const byteOf = (ch: string): number | undefined => {
  const cp = ch.codePointAt(0)!;
  return CP1252[ch] ?? ((cp >= 32 && cp < 127) || (cp >= 160 && cp < 256) ? cp : undefined);
};

/** Bringt Text auf Zeichen, die die PDF-Schrift kennt. */
export function winAnsi(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    if (byteOf(ch) !== undefined) { out += ch; continue; }
    if (/\s/.test(ch)) { out += " "; continue; }
    if (/[\p{Mn}\p{Cf}\p{Cc}]/u.test(ch)) continue; // Akzente ohne Buchstaben, unsichtbare Zeichen
    const low = ch.toLowerCase();
    const t = TRANSLIT[ch] ?? TRANSLIT[low];
    if (t !== undefined) { out += ch !== low && TRANSLIT[ch] === undefined ? t.charAt(0).toUpperCase() + t.slice(1) : t; continue; }
    const base = [...ch.normalize("NFKD")].filter((c) => !/\p{Mn}/u.test(c)).map((c) => (byteOf(c) !== undefined ? c : TRANSLIT[c] ?? "?")).join("");
    out += base || "?";
  }
  return out;
}

function encode(s: string): Buffer {
  const out: number[] = [];
  for (const ch of winAnsi(s)) {
    const b = byteOf(ch) ?? 63;
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c); // ( ) \ maskieren
    out.push(b);
  }
  return Buffer.from(out);
}

// Zeichenbreiten von Helvetica (Adobe-Metrik) für ASCII 32 bis 126, in 1/1000 der Schriftgröße
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const WIDE: Record<string, number> = { "—": 1000, "…": 1000, "™": 1000, "‰": 1000, "Œ": 1000, "œ": 944, "Æ": 1000, "æ": 889, "@": 1015, "·": 278, "•": 350, "ß": 611 };

/** Breite eines Textes in Punkt. Fett ist etwas breiter, deshalb dort mit Aufschlag. */
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of winAnsi(s)) {
    const base = ch.normalize("NFD")[0]; // ä so breit wie a
    w += WIDE[ch] ?? WIDTHS[base.charCodeAt(0) - 32] ?? 600;
  }
  return (w * size * (bold ? 1.1 : 1)) / 1000;
}

/** Bricht Text an Wörtern um, zu lange Wörter hart. */
export function wrapText(s: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of winAnsi(s).split(/\s+/).filter(Boolean)) {
    if (line && textWidth(`${line} ${word}`, size, bold) <= width) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (textWidth(word, size, bold) > width) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size, bold) > width) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

export const A4 = { w: 595, h: 842 };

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
