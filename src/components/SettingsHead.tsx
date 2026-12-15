import Link from "next/link";
import { Icon } from "./Icon";

/** Kopf jeder Einstellungs-Unterseite: "‹ Einstellungen" und Titel. */
export function SettingsHead({ title, firma }: { title: string; firma?: string }) {
  return (
    <>
      <Link className="back-link" href={firma ? `/app/einstellungen?firma=${firma}` : "/app/einstellungen"}><Icon name="chevron" />Einstellungen</Link>
      <h1>{title}</h1>
    </>
  );
}
