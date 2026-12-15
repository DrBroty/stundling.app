"use client";

/** GET-Formular für Filter: wechselt sofort, wenn ein Feld geändert wird. Ohne JavaScript bleibt der Knopf als Notlösung. */
export function FilterForm({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <form method="get" className={className} style={style} onChange={(e) => e.currentTarget.requestSubmit()}>
      {children}
      <noscript><button className="small">Anzeigen</button></noscript>
    </form>
  );
}
