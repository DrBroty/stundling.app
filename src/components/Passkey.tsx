"use client";
import { useState } from "react";
import { Icon } from "./Icon";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";

async function post(url: string, body?: unknown) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Fehler");
  return j;
}

function message(e: unknown) {
  if (e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError")) return "Abgebrochen.";
  return e instanceof Error ? e.message : "Fehler";
}

export function PasskeyLogin({ next }: { next: string }) {
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function go() {
    setErr(undefined);
    if (!browserSupportsWebAuthn()) return setErr("Dieser Browser unterstützt keine Passkeys.");
    setBusy(true);
    try {
      const optionsJSON = await post("/api/passkey/login/options");
      const response = await startAuthentication({ optionsJSON });
      await post("/api/passkey/login/verify", { response });
      window.location.assign(next);
    } catch (e) {
      setErr(message(e));
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" className="passkey-btn" onClick={go} disabled={busy} aria-busy={busy}><Icon name="lock" size={20} />{busy ? "Passkey wird geprüft …" : "Mit Passkey anmelden"}</button>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

export function PasskeyAdd() {
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>();
  const [busy, setBusy] = useState(false);
  async function go() {
    setMsg(undefined);
    if (!browserSupportsWebAuthn()) return setMsg({ error: "Dieser Browser unterstützt keine Passkeys." });
    setBusy(true);
    try {
      const optionsJSON = await post("/api/passkey/register/options");
      const response = await startRegistration({ optionsJSON });
      await post("/api/passkey/register/verify", { response, label: navigator.platform || "Passkey" });
      window.location.reload();
    } catch (e) {
      setMsg({ error: message(e) });
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" onClick={go} disabled={busy} aria-busy={busy}><Icon name="plus" size={20} />Passkey hinzufügen</button>
      {msg?.error && <p className="error" role="alert">{msg.error}</p>}
    </div>
  );
}
