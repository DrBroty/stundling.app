import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Feldverschlüsselung für sensible Personendaten (AES-256-GCM).
 *
 * Schlüssel nur in der Umgebung, nie in der Datenbank:
 *   DATA_KEY          aktueller Schlüssel, 32 Byte als Base64 (`openssl rand -base64 32`)
 *   DATA_KEY_VERSION  Nummer des aktuellen Schlüssels, Standard 1
 *   DATA_KEY_V<n>     frühere Schlüssel (für Rotation), damit alte Werte lesbar bleiben
 *
 * Format eines Werts: `v<Version>:<Base64url(IV 12 | Tag 16 | Chiffre)>`.
 * Der Kontext (`aad`, z. B. `users:<id>`) ist an die Verschlüsselung gebunden: ein Wert,
 * der in eine andere Zeile kopiert wird, lässt sich nicht entschlüsseln.
 * Fehlt der Schlüssel, wirft jede Funktion einen Fehler. Es gibt nie einen Klartext-Ersatz.
 */

export class DataKeyError extends Error {}

function parseKey(raw: string | undefined, name: string): Buffer {
  if (!raw) throw new DataKeyError(`${name} fehlt. Erzeugen mit: openssl rand -base64 32`);
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) throw new DataKeyError(`${name} muss 32 Byte (Base64) lang sein`);
  return key;
}

export function currentVersion(): number {
  const v = Number(process.env.DATA_KEY_VERSION ?? "1");
  if (!Number.isInteger(v) || v < 1 || v > 9999) throw new DataKeyError("DATA_KEY_VERSION ungültig");
  return v;
}

function keyFor(version: number): Buffer {
  if (version === currentVersion()) return parseKey(process.env.DATA_KEY, "DATA_KEY");
  return parseKey(process.env[`DATA_KEY_V${version}`], `DATA_KEY_V${version}`);
}

/** Prüft beim Start, ob der Schlüssel gesetzt und gültig ist. Wirft sonst. */
export function assertDataKey(): void {
  keyFor(currentVersion());
}

export function encryptField(plain: string, aad: string): string {
  const version = currentVersion();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFor(version), iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v${version}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url")}`;
}

export function isEncrypted(value: string): boolean {
  return /^v\d{1,4}:/.test(value);
}

export function decryptField(value: string, aad: string): string {
  const m = /^v(\d{1,4}):(.+)$/.exec(value);
  if (!m) throw new DataKeyError("Kein verschlüsselter Wert");
  const raw = Buffer.from(m[2], "base64url");
  if (raw.length < 28) throw new DataKeyError("Verschlüsselter Wert ist beschädigt");
  const d = createDecipheriv("aes-256-gcm", keyFor(Number(m[1])), raw.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(raw.subarray(12, 28));
  try {
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new DataKeyError("Entschlüsseln fehlgeschlagen (falscher Schlüssel oder Wert verändert)");
  }
}

/** Mit welcher Schlüssel-Version wurde der Wert verschlüsselt? */
export function versionOf(value: string): number | null {
  const m = /^v(\d{1,4}):/.exec(value);
  return m ? Number(m[1]) : null;
}
