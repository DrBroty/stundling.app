import { describe, expect, it } from "bun:test";
import { jsonLdString, landingJsonLd } from "../src/lib/jsonld";

const ld = landingJsonLd("https://stundling.app/");
const org = ld["@graph"][0] as any;
const app = ld["@graph"][1] as any;

describe("JSON-LD Startseite", () => {
  it("Organisation: Name, Logo, URL, Kontakt, nur Ort Berlin", () => {
    expect(org["@type"]).toBe("Organization");
    expect(org.url).toBe("https://stundling.app/");
    expect(org.logo.url).toBe("https://stundling.app/icon-512.png");
    expect(org.email).toBe("kontakt@stundling.app");
    expect(org.address).toEqual({ "@type": "PostalAddress", addressLocality: "Berlin", addressCountry: "DE" });
    expect(JSON.stringify(org)).not.toMatch(/streetAddress|postalCode/);
  });
  it("Software: Preise passen zum Tarif", () => {
    expect(app["@type"]).toBe("SoftwareApplication");
    expect(app.publisher["@id"]).toBe(org["@id"]);
    expect(app.offers.map((o: any) => o.price)).toEqual(["2.00", "99.00", "199.00", "349.00"]);
    expect(app.offers.every((o: any) => o.priceCurrency === "EUR")).toBe(true);
    expect(JSON.stringify(app.offers)).toContain("30 Tage");
  });
  it("maskiert </script>", () => {
    expect(jsonLdString({ a: "</script>" })).not.toContain("<");
    expect(JSON.parse(jsonLdString(ld))).toEqual(JSON.parse(JSON.stringify(ld)));
  });
});
