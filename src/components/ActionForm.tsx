"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { FormState } from "@/app/actions";
import { HoldButton } from "./HoldButton";
import { Icon } from "./Icon";

function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].filter(([, v]) => typeof v === "string"));
}

export function ActionForm({
  action, children, submit, className, hold, quiet, auto, onSuccess,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submit: string;
  className?: string;
  /** Riskante Aktion: Knopf muss gedrückt gehalten werden (Text = Beschriftung) */
  hold?: string;
  /** Nebenaktion: leiser Knopf statt Hauptknopf */
  quiet?: boolean;
  /** Speichert von selbst, kein Knopf. Nur für Felder, die man gefahrlos wiederholen kann. */
  auto?: boolean;
  /** Wird nach einer erfolgreichen Aktion aufgerufen (z. B. Dialog schließen) */
  onSuccess?: (message: string) => void;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef<string | null>(null);
  const [hidden, setHidden] = useState<FormState>(undefined);
  const toast = state?.ok && !auto && hidden !== state ? state.ok : null;

  useEffect(() => {
    if (!state?.ok) return;
    // Nach Erfolg leeren bzw. auf die gespeicherten Werte setzen. Beim Auto-Speichern nie: Man tippt vielleicht schon weiter.
    if (!auto) ref.current?.reset();
    onSuccess?.(state.ok);
  }, [state]); // eslint-disable-line

  /**
   * Selbst abschicken statt über `action`: React setzt Formulare nach jeder Aktion zurück, auch bei Fehlern.
   * Dann wären alle Eingaben weg. `action` bleibt für den Fall, dass das Skript noch nicht geladen ist.
   */
  function submitForm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  }

  // Erfolg als kurze Meldung unten (4 s), außer bei Auto-Save (dort steht "Gespeichert" am Feld)
  useEffect(() => {
    if (!state?.ok || auto) return;
    const t = setTimeout(() => setHidden(state), 4000);
    return () => clearTimeout(t);
  }, [state, auto]);

  function save() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const form = ref.current;
    if (!form || !form.checkValidity()) return form?.reportValidity();
    const now = snapshot(form);
    if (now === last.current) return;
    last.current = now;
    form.requestSubmit();
  }
  useEffect(() => { if (auto && ref.current) last.current = snapshot(ref.current); }, [auto]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const autoProps = auto ? {
    onChange: (e: React.ChangeEvent<HTMLFormElement>) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement && ["text", "search", "email", "tel", "url", "number"].includes(t.type) || t instanceof HTMLTextAreaElement) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(save, 800);
      } else save();
    },
    onBlur: () => { if (timer.current) save(); },
  } : {};

  return (
    <form ref={ref} action={formAction} onSubmit={submitForm} className={className} {...autoProps}>
      {children}
      {auto ? (
        <p className={`autostate${state?.ok && !pending ? " is-saved" : ""}`} aria-live="polite">
          {pending ? "Speichert …" : state?.error ? "" : state?.ok ? "Gespeichert" : "Speichert automatisch"}
        </p>
      ) : (hold || submit) && (
        <div className="form-actions">
          {hold
            ? <HoldButton label={hold} disabled={pending} />
            : <button className={quiet ? "" : "primary"} disabled={pending} aria-busy={pending}>{pending ? "Bitte warten …" : submit}</button>}
        </div>
      )}
      <div aria-live="polite">
        {state?.error && <p className="error" role="alert">{state.error}</p>}
        {state?.link && <code className="link">{state.link}</code>}
      </div>
      {toast && <output className="toast"><Icon name="check" size={18} />{toast}</output>}
    </form>
  );
}
