import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getMemberships } from "@/lib/service";
import { SettingsList, type SettingsGroup } from "@/components/SettingsList";

export const metadata = { title: "Einstellungen" };
export const dynamic = "force-dynamic";

export default async function Einstellungen({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const memberships = await asUser(getPool(), user.id, (c) => getMemberships(c, user.id));
  const current = memberships.find((m) => m.companyId === firma) ?? memberships[0];
  const lead = !!current && current.role !== "employee";
  const owner = current?.role === "owner";
  const f = current ? `firma=${current.companyId}` : "";
  const groups: SettingsGroup[] = [
    { title: "Konto", items: [
      { href: "/app/konto", icon: "user", title: "Profil & Konto", sub: "Name, Telefon, Firmen" },
      { href: "/app/konto?ansicht=sicherheit", icon: "lock", title: "Sicherheit", sub: "E-Mail, Passwort, Passkey, Geräte" },
      ...(owner ? [{ href: `/abo?${f}`, icon: "card" as const, title: "Abo & Zahlung", sub: "Tarif, Zahlungsart, Rechnungen" }] : []),
    ] },
    ...(lead ? [
      { title: "Betrieb", items: [
        { href: `/app/firma?${f}`, icon: "building" as const, title: "Betrieb", sub: "Name, Adresse, Kontakt" },
        { href: `/app/firma?${f}&ansicht=standorte`, icon: "pin" as const, title: "Standorte", sub: "Filialen, Zeitzone" },
        { href: `/app/einstellungen/bereiche?${f}`, icon: "grid" as const, title: "Bereiche & Kalender", sub: "Bereiche, Farben, Kategorien" },
        { href: `/app/firma?${f}&ansicht=feiertage`, icon: "calendar" as const, title: "Feiertage", sub: "Bundesland, Sondertage" },
      ] },
      { title: "Planung", items: [
        { href: `/app/einstellungen/planung?${f}`, icon: "plan" as const, title: "Planung", sub: "Schichtzeiten, Besetzung, Regeln" },
        { href: `/app/firma?${f}&ansicht=terminals`, icon: "monitor" as const, title: "Terminals", sub: "Tablet zum Ein- und Ausstempeln: koppeln, sperren" },
        { href: `/app/einstellungen/abrechnung?${f}`, icon: "card" as const, title: "Abrechnung", sub: "Zuschläge, Mindestlohn, Minijob" },
      ] },
      { title: "Team", items: [
        { href: `/app/firma?${f}&ansicht=team`, icon: "team" as const, title: "Zugänge & Rollen", sub: "Einladen, Rollen, Entfernen" },
      ] },
    ] : []),
    { title: "App", items: [
      { href: "/app/konto?ansicht=mitteilungen", icon: "bell", title: "Mitteilungen", sub: "Push, Erinnerungen" },
      { href: "/app/konto?ansicht=darstellung", icon: "sun", title: "Darstellung", sub: "Hell, Dunkel, System" },
      { href: "/app/konto?ansicht=daten", icon: "grid", title: "Meine Daten", sub: "Herunterladen, Konto löschen" },
    ] },
  ];
  return (
    <>
      <h1>Einstellungen</h1>
      <SettingsList groups={groups} />
    </>
  );
}
