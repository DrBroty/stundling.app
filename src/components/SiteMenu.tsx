"use client";
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

/** Menü der Website am Handy: <details> (geht ohne JavaScript), schließt bei Linkwahl, Esc und Tippen daneben. */
export function SiteMenu({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const close = () => { d.open = false; };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && d.open) { close(); d.querySelector("summary")?.focus(); } };
    const onDown = (e: PointerEvent) => { if (d.open && !d.contains(e.target as Node)) close(); };
    const onClick = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("a")) close(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    d.addEventListener("click", onClick);
    window.addEventListener("hashchange", close);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); d.removeEventListener("click", onClick); window.removeEventListener("hashchange", close); };
  }, []);
  return (
    <details className="site-menu" ref={ref}>
      <summary aria-label="Menü"><Icon name="menu" size={22} /></summary>
      <nav aria-label="Menü">{children}</nav>
    </details>
  );
}
