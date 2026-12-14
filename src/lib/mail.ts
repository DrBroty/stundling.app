import { createTransport, type Transporter } from "nodemailer";

export function appUrl(): string {
  return process.env.APP_URL ?? "http://localhost:3000";
}

export function inviteLink(token: string): string {
  return `${appUrl()}/invite/${token}`;
}

export function emailChangeLink(token: string): string {
  return `${appUrl()}/app/konto/email/${token}`;
}

export function resetLink(token: string): string {
  return `${appUrl()}/reset/${token}`;
}

export type Mail = { to: string; subject: string; text: string; html?: string };
type Sender = (m: Mail) => Promise<void>;

let override: Sender | null = null;
/** Nur für Tests. */
export function setMailSender(s: Sender | null) {
  override = s;
}

let transport: Transporter | null = null;

/**
 * Verschickt eine Mail über EMAIL_SMTP_URL (z. B. smtps://api_token:TOKEN@smtp.mx.cloudflare.net:465,
 * wie bei bekommste.email). Ohne EMAIL_SMTP_URL wird die Mail nur geloggt (Entwicklung).
 * Gibt false zurück, wenn nicht wirklich gesendet wurde.
 */
export async function sendMail(m: Mail): Promise<boolean> {
  if (override) {
    await override(m);
    return true;
  }
  const url = process.env.EMAIL_SMTP_URL;
  if (!url) {
    console.log(`[Mail nicht konfiguriert] An: ${m.to}\nBetreff: ${m.subject}\n${m.text}`);
    return false;
  }
  transport ??= createTransport(url);
  await transport.sendMail({
    from: process.env.MAIL_FROM ?? "Stundling <no-reply@stundling.app>",
    to: m.to,
    subject: m.subject,
    text: m.text,
    html: m.html,
  });
  return true;
}

function esc(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Gemeinsames Mail-Layout im Stundling-Stil (Petrol, helle Fläche). Nur Inline-Styles, damit Mailprogramme es anzeigen. */
export function mailHtml(o: { titel: string; absaetze: string[]; knopf?: { text: string; link: string }; hinweis?: string }): string {
  const p = o.absaetze.map((a) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1f2937">${esc(a)}</p>`).join("");
  const knopf = o.knopf
    ? `<p style="margin:24px 0"><a href="${esc(o.knopf.link)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;padding:12px 24px;border-radius:10px">${esc(o.knopf.text)}</a></p>
<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#6b7280">Funktioniert der Knopf nicht? Diesen Link in den Browser kopieren:<br><a href="${esc(o.knopf.link)}" style="color:#0f766e;word-break:break-all">${esc(o.knopf.link)}</a></p>`
    : "";
  const hinweis = o.hinweis ? `<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#6b7280">${esc(o.hinweis)}</p>` : "";
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.titel)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0f766e;padding:16px 28px"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:12px"><img src="${esc(appUrl())}/icon-192.png" width="40" height="40" alt="" style="display:block;border-radius:10px"></td><td style="font-size:22px;font-weight:700;color:#ffffff;letter-spacing:.2px">Stundling<span style="font-weight:400;opacity:.85">.app</span></td></tr></table></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#111827">${esc(o.titel)}</h1>
${p}${knopf}${hinweis}
</td></tr>
<tr><td style="padding:16px 28px;background:#f9fafb;font-size:12px;line-height:1.5;color:#6b7280">Stundling.app · Arbeitszeit, Dienstplan und Urlaub für Teams<br>Fragen? <a href="mailto:kontakt@stundling.app" style="color:#0f766e">kontakt@stundling.app</a></td></tr>
</table></td></tr></table></body></html>`;
}

type Teile = Pick<Mail, "subject" | "text" | "html">;

export const mailTexts = {
  welcome: (name: string, company: string, link: string): Teile => ({
    subject: "Willkommen bei Stundling",
    text: `Hallo ${name},\n\nIhr Konto und die Firma „${company}“ sind angelegt. Hier geht es zur App:\n${link}\n\nIhre Zeiten erfassen Sie direkt nach der Anmeldung. Kollegen laden Sie unter „Team“ per Link ein.\n\nStundling`,
    html: mailHtml({
      titel: `Willkommen, ${name}!`,
      absaetze: [`Ihr Konto und die Firma „${company}“ sind angelegt.`, "Ihre Zeiten erfassen Sie direkt nach der Anmeldung. Kollegen laden Sie unter „Team“ per Link ein."],
      knopf: { text: "Stundling öffnen", link },
    }),
  }),
  reset: (link: string): Teile => ({
    subject: "Stundling: Passwort zurücksetzen",
    text: `Hallo,\n\nüber diesen Link können Sie ein neues Passwort setzen (1 Stunde gültig):\n${link}\n\nWenn Sie das nicht angefordert haben, ignorieren Sie diese Mail. Ihr Passwort bleibt dann unverändert.\n\nStundling`,
    html: mailHtml({
      titel: "Passwort zurücksetzen",
      absaetze: ["Über den Knopf können Sie ein neues Passwort setzen. Der Link ist 1 Stunde gültig."],
      knopf: { text: "Neues Passwort setzen", link },
      hinweis: "Wenn Sie das nicht angefordert haben, ignorieren Sie diese Mail. Ihr Passwort bleibt dann unverändert.",
    }),
  }),
  emailChange: (link: string): Teile => ({
    subject: "Stundling: neue E-Mail-Adresse bestätigen",
    text: `Hallo,\n\nbitte bestätigen Sie diese Adresse als neue Anmelde-Adresse (24 Stunden gültig, Anmeldung nötig):\n${link}\n\nWenn Sie das nicht angefordert haben, ignorieren Sie diese Mail.\n\nStundling`,
    html: mailHtml({
      titel: "Neue E-Mail-Adresse bestätigen",
      absaetze: ["Bitte bestätigen Sie diese Adresse als neue Anmelde-Adresse. Der Link ist 24 Stunden gültig, Sie müssen dafür angemeldet sein."],
      knopf: { text: "Adresse bestätigen", link },
      hinweis: "Wenn Sie das nicht angefordert haben, ignorieren Sie diese Mail.",
    }),
  }),
  emailChanged: (newEmail: string): Teile => ({
    subject: "Stundling: E-Mail-Adresse geändert",
    text: `Hallo,\n\nIhre Anmelde-Adresse bei Stundling ist jetzt ${newEmail}. Waren Sie das nicht, melden Sie sich bitte sofort bei kontakt@stundling.app.\n\nStundling`,
    html: mailHtml({
      titel: "E-Mail-Adresse geändert",
      absaetze: [`Ihre Anmelde-Adresse bei Stundling ist jetzt ${newEmail}.`],
      hinweis: "Waren Sie das nicht, melden Sie sich bitte sofort bei kontakt@stundling.app.",
    }),
  }),
  passwordChanged: (): Teile => ({
    subject: "Stundling: Passwort geändert",
    text: "Hallo,\n\nIhr Passwort bei Stundling wurde geändert, alle anderen Geräte wurden abgemeldet. Waren Sie das nicht, setzen Sie das Passwort über „Passwort vergessen“ zurück und schreiben Sie an kontakt@stundling.app.\n\nStundling",
    html: mailHtml({
      titel: "Passwort geändert",
      absaetze: ["Ihr Passwort bei Stundling wurde geändert. Alle anderen Geräte wurden abgemeldet."],
      hinweis: "Waren Sie das nicht, setzen Sie das Passwort über „Passwort vergessen“ zurück und schreiben Sie an kontakt@stundling.app.",
    }),
  }),
  accountDeleted: (): Teile => ({
    subject: "Stundling: Konto gelöscht",
    text: "Hallo,\n\nIhr Stundling-Konto wurde gelöscht. Arbeitszeitnachweise bleiben bei der Firma (gesetzliche Aufbewahrung), ohne Ihren Namen.\n\nStundling",
    html: mailHtml({
      titel: "Konto gelöscht",
      absaetze: ["Ihr Stundling-Konto wurde gelöscht.", "Arbeitszeitnachweise bleiben bei der Firma (gesetzliche Aufbewahrung), ohne Ihren Namen."],
    }),
  }),
  invite: (company: string, link: string): Teile => ({
    subject: `Einladung zu ${company} bei Stundling`,
    text: `Hallo,\n\nSie wurden zu „${company}“ bei Stundling eingeladen (7 Tage gültig):\n${link}\n\nStundling`,
    html: mailHtml({
      titel: `Einladung zu „${company}“`,
      absaetze: [`Sie wurden zu „${company}“ bei Stundling eingeladen. Der Link ist 7 Tage gültig.`],
      knopf: { text: "Einladung annehmen", link },
    }),
  }),
};
