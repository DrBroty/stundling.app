import { describe, expect, it } from "bun:test";
import { mailHtml, mailTexts } from "../src/lib/mail";

describe("Mail-Layout", () => {
  it("alle drei Mails haben HTML mit Link und Textversion mit Link", () => {
    const link = "https://mein.stundling.app/x/abc";
    for (const m of [mailTexts.welcome("Max", "Muster", link), mailTexts.reset(link), mailTexts.invite("Muster", link)]) {
      expect(m.html).toContain(`href="${link}"`);
      expect(m.text).toContain(link);
      expect(m.html).toContain("Stundling");
    }
  });
  it("Namen werden maskiert (kein HTML-Einschleusen)", () => {
    const m = mailTexts.welcome('<script>alert(1)</script>', 'A&B "C"', "https://x.test/a");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("A&amp;B &quot;C&quot;");
  });
  it("ohne Knopf kein Link-Block", () => {
    expect(mailHtml({ titel: "T", absaetze: ["a"] })).not.toContain("Link in den Browser");
  });
});
