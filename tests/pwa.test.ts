import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import devices from "../scripts/splash-devices.json";

const pub = join(import.meta.dir, "..", "public");
const manifest = JSON.parse(readFileSync(join(pub, "manifest.webmanifest"), "utf8"));
const png = (f: string) => {
  const b = readFileSync(join(pub, f));
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

describe("PWA-Manifest", () => {
  test("Pflichtfelder für Installierbarkeit", () => {
    expect(manifest.name).toBe("Stundling");
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/app");
    expect(manifest.scope).toBe("/");
    expect(manifest.id).toBeTruthy();
    expect(manifest.lang).toBe("de");
  });

  test("Icons existieren, Größe stimmt, 192 und 512 jeweils any und maskable", () => {
    for (const i of manifest.icons) {
      expect(existsSync(join(pub, i.src))).toBe(true);
      if (i.type === "image/png") {
        const [w, h] = i.sizes.split("x").map(Number);
        expect(png(i.src)).toEqual({ w, h });
      }
    }
    for (const size of ["192x192", "512x512"]) {
      for (const purpose of ["any", "maskable"]) {
        expect(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === size && i.purpose === purpose)).toBe(true);
      }
    }
  });

  test("Apple-Touch-Icon ist 180x180", () => {
    expect(png("apple-touch-icon.png")).toEqual({ w: 180, h: 180 });
  });

  test("Shortcuts zeigen auf vorhandene Seiten", () => {
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);
    for (const s of manifest.shortcuts) {
      expect(s.url.startsWith("/app")).toBe(true);
      expect(existsSync(join(import.meta.dir, "..", "src", "app", s.url, "page.tsx"))).toBe(true);
      expect(s.name.length).toBeGreaterThan(0);
    }
  });

  test("iOS-Startbilder: je Gerät hell und dunkel, richtige Größe", () => {
    for (const d of devices) {
      for (const mode of ["hell", "dunkel"]) {
        const f = `splash/${d.w * d.r}x${d.h * d.r}-${mode}.png`;
        expect(png(f)).toEqual({ w: d.w * d.r, h: d.h * d.r });
      }
    }
  });
});

describe("Service Worker", () => {
  const sw = readFileSync(join(pub, "sw.js"), "utf8");
  test("ist gültiges JavaScript", () => {
    expect(() => new Function(sw)).not.toThrow();
  });
  test("Vorab-Dateien existieren", () => {
    const list = sw.match(/const SHELL_FILES = \[(.*)\];/)![1];
    const files = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(list).toContain("OFFLINE");
    expect(sw).toContain('const OFFLINE = "/offline.html"');
    files.push("/offline.html");
    for (const f of files) expect(existsSync(join(pub, f))).toBe(true);
  });
  test("wartet auf Zustimmung (kein skipWaiting beim Installieren)", () => {
    const install = sw.replace(/\/\/.*$/gm, "").slice(sw.indexOf('"install"'), sw.indexOf('"activate"'));
    expect(install).not.toContain("skipWaiting");
    expect(sw).toContain('"SKIP_WAITING"');
  });
  test("fremde Anfragen und API werden nie zwischengespeichert", () => {
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain("url.origin !== location.origin");
  });
  test("Seiten-Cache-Name passt zu ClearPageCache", () => {
    const clear = readFileSync(join(import.meta.dir, "..", "src", "components", "ClearPageCache.tsx"), "utf8");
    const name = sw.match(/const PAGES = "([^"]+)"/)![1];
    expect(clear).toContain(name);
  });
});

describe("Terminal-Manifest (eigene App)", () => {
  const m = JSON.parse(readFileSync(join(pub, "terminal.webmanifest"), "utf8"));
  test("eigener Name, Start in der Stempeluhr, Vollbild, Querformat", () => {
    expect(m.name).toBe("Stundling Stempeluhr");
    expect(m.short_name).not.toBe(manifest.short_name);
    expect(m.id).not.toBe(manifest.id);
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("fullscreen");
    expect(m.orientation).toBe("landscape");
  });
  test("Icons existieren, Größe stimmt, 192 und 512 vorhanden, anders als die App", () => {
    for (const i of m.icons) {
      expect(existsSync(join(pub, i.src))).toBe(true);
      if (i.type === "image/png") {
        const [w, h] = i.sizes.split("x").map(Number);
        expect(png(i.src)).toEqual({ w, h });
      }
    }
    for (const size of ["192x192", "512x512"]) expect(m.icons.some((i: { sizes: string }) => i.sizes === size)).toBe(true);
    expect(m.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
    expect(m.icons.some((i: { src: string }) => manifest.icons.some((a: { src: string }) => a.src === i.src))).toBe(false);
    expect(png("terminal-apple-touch-icon.png")).toEqual({ w: 180, h: 180 });
  });
});
