import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";
import { SettingsHead } from "@/components/SettingsHead";
import { setThemeAction } from "../../../actions";

export const metadata = { title: "Darstellung" };
export const dynamic = "force-dynamic";

export default async function Darstellung() {
  await requireUser();
  const t = (await cookies()).get("theme")?.value;
  const theme = t === "light" || t === "dark" ? t : "auto";
  const opts = [["light", "Hell", "t-hell"], ["dark", "Dunkel", "t-dunkel"], ["auto", "System", "t-auto"]] as const;
  return (
    <div className="settings">
      <SettingsHead title="Darstellung" />
      <p className="muted">Gilt für dieses Gerät. „System“ folgt der Einstellung deines Geräts.</p>
      <form action={setThemeAction} className="theme-tiles">
        {opts.map(([k, label, cls]) => (
          <button key={k} name="theme" value={k} aria-pressed={theme === k}><i className={cls} />{label}</button>
        ))}
      </form>
    </div>
  );
}
