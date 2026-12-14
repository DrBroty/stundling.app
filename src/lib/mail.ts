import { createTransport, type Transporter } from "nodemailer";

export function appUrl(): string {
  return process.env.APP_URL ?? "http://localhost:3000";
}

export function inviteLink(token: string): string {
  return `${appUrl()}/invite/${token}`;
}

export function resetLink(token: string): string {
  return `${appUrl()}/reset/${token}`;
}

export type Mail = { to: string; subject: string; text: string };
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
  });
  return true;
}

export const mailTexts = {
  welcome: (name: string, company: string, link: string): Pick<Mail, "subject" | "text"> => ({
    subject: "Willkommen bei Stundling",
    text: `Hallo ${name},\n\nIhr Konto und die Firma „${company}“ sind angelegt. Hier geht es zur App:\n${link}\n\nIhre Zeiten erfassen Sie direkt nach der Anmeldung. Kollegen laden Sie unter „Team“ per Link ein.\n\nStundling`,
  }),
  reset: (link: string): Pick<Mail, "subject" | "text"> => ({
    subject: "Stundling: Passwort zurücksetzen",
    text: `Hallo,\n\nüber diesen Link können Sie ein neues Passwort setzen (1 Stunde gültig):\n${link}\n\nWenn Sie das nicht angefordert haben, ignorieren Sie diese Mail. Ihr Passwort bleibt dann unverändert.\n\nStundling`,
  }),
  invite: (company: string, link: string): Pick<Mail, "subject" | "text"> => ({
    subject: `Einladung zu ${company} bei Stundling`,
    text: `Hallo,\n\nSie wurden zu „${company}“ bei Stundling eingeladen (7 Tage gültig):\n${link}\n\nStundling`,
  }),
};
