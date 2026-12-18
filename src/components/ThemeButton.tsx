import { themeAction } from "@/app/actions";
import { Icon } from "./Icon";

const LABEL = { auto: "Automatisch (Gerät)", light: "Hell", dark: "Dunkel" } as const;
const ICON = { auto: "auto", light: "sun", dark: "moon" } as const;

/** Wechselt die Darstellung reihum: Hell, Dunkel, Automatisch. Funktioniert ohne JavaScript (Formular). */
export function ThemeButton({ theme, withLabel, className }: { theme: "auto" | "light" | "dark"; withLabel?: boolean; className?: string }) {
  return (
    <form action={themeAction} className={className}>
      <button className={`small ghost theme-btn${withLabel ? " with-label" : ""}`} title={`Darstellung: ${LABEL[theme]}. Klicken zum Wechseln.`} aria-label={`Darstellung: ${LABEL[theme]}. Wechseln.`}>
        <Icon name={ICON[theme]} size={20} />
        {withLabel && <span>Darstellung: {LABEL[theme]}</span>}
      </button>
    </form>
  );
}
