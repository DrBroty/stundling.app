"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/actions";

export function ActionForm({
  action, children, submit, className,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submit: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className}>
      {children}
      <div style={{ marginTop: "1rem" }}>
        <button className="primary" disabled={pending}>{pending ? "Bitte warten …" : submit}</button>
      </div>
      <div aria-live="polite">
        {state?.error && <p className="error" role="alert">{state.error}</p>}
        {state?.ok && <p className="ok">{state.ok}</p>}
        {state?.link && <code className="link">{state.link}</code>}
      </div>
    </form>
  );
}
