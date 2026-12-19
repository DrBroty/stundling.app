import type { MetadataRoute } from "next";
import { urls } from "@/lib/hosts";

/** Öffentliche Seiten der Website. Angemeldete Bereiche stehen nie in der Sitemap. */
export default function sitemap(): MetadataRoute.Sitemap {
  const web = urls().web;
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly" | "yearly") => ({ url: `${web}${path}`, changeFrequency, priority });
  return [
    page("/", 1, "weekly"),
    page("/register", 0.8, "monthly"),
    page("/support", 0.6, "monthly"),
    page("/login", 0.3, "yearly"),
    page("/impressum", 0.2, "yearly"),
    page("/datenschutz", 0.2, "yearly"),
  ];
}
