"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/actions";
import { HoldButton } from "./HoldButton";

export function ActionForm({
  action, children, submit, className, hold, quiet,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submit: string;
  className?: string;
  /** Riskante Aktion: Knopf muss gedrückt gehalten werden (Text = Beschriftung) */
  hold?: string;
  /** Nebenaktion: leiser Knopf statt Hauptknopf */
  quiet?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className}>
      {children}
      {(hold || submit) && (
        <div style={{ marginTop: "1rem" }}>
          {hold
            ? <HoldButton label={hold} disabled={pending} />
            : <button className={quiet ? "" : "primary"} disabled={pending}>{pending ? "Bitte warten …" : submit}</button>}
        </div>
      )}
      <div aria-live="polite">
        {state?.error && <p className="error" role="alert">{state.error}</p>}
        {state?.ok && <p className="ok">{state.ok}</p>}
        {state?.link && <code className="link">{state.link}</code>}
      </div>
    </form>
  );
}
