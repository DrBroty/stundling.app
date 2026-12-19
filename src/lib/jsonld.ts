import { PER_SEAT_CENTS, TIERS, TRIAL_DAYS } from "./pricing";

/** Strukturierte Daten (schema.org) für die Startseite: Organisation + Software mit Preisstufen. Nur Ort Berlin, keine Straße. */
export function landingJsonLd(web: string) {
  const base = web.replace(/\/$/, "");
  const orgId = `${base}/#organization`;
  const euro = (cents: number) => (cents / 100).toFixed(2);
  const offer = (name: string, description: string, price: number, extra: object = {}) => ({
    "@type": "Offer",
    name,
    description,
    price: euro(price),
    priceCurrency: "EUR",
    url: `${base}/#preise`,
    availability: "https://schema.org/InStock",
    ...extra,
  });
  const nets = "Preis pro Monat, netto zuzüglich Umsatzsteuer.";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: "Stundling",
        url: `${base}/`,
        logo: { "@type": "ImageObject", url: `${base}/icon-512.png`, width: 512, height: 512 },
        email: "kontakt@stundling.app",
        address: { "@type": "PostalAddress", addressLocality: "Berlin", addressCountry: "DE" },
        contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: "kontakt@stundling.app", availableLanguage: ["de", "en"] },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${base}/#software`,
        name: "Stundling",
        url: `${base}/`,
        image: `${base}/icon-512.png`,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web, Android, iOS, Windows, macOS",
        inLanguage: "de",
        description: "Digitale Arbeitszeiterfassung für kleine und mittlere Betriebe: Stempeluhr, Monatsübersicht, Überstundenkonto, Dienstplan und Urlaub.",
        license: "https://www.gnu.org/licenses/agpl-3.0.html",
        publisher: { "@id": orgId },
        offers: [
          offer("1 bis 49 Personen", `${nets} Pro Person. ${TRIAL_DAYS} Tage kostenlos testen.`, PER_SEAT_CENTS, {
            priceSpecification: { "@type": "UnitPriceSpecification", price: euro(PER_SEAT_CENTS), priceCurrency: "EUR", unitText: "Person und Monat", billingDuration: 1, unitCode: "MON", referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitText: "Person" } },
          }),
          ...TIERS.map((t) =>
            offer(t.to === null ? `Ab ${t.from} Personen` : `${t.from} bis ${t.to} Personen`, `${nets} Pauschal für das ganze Team. ${TRIAL_DAYS} Tage kostenlos testen.`, t.fixedCents),
          ),
        ],
      },
    ],
  };
}

/** Für <script type="application/ld+json">: "<" maskieren, damit nie ein </script> entstehen kann. */
export const jsonLdString = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c");
