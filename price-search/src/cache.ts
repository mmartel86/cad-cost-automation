// Caché de precios con fecha: evita volver a consultar lo mismo y deja constancia de cuándo se consultó cada precio.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./projects.js";

const FILE = path.join(ROOT, "price-cache.json");
const MAX_ENTRIES = 5000;

export interface CacheEntry {
  url: string;
  title?: string;
  source?: string; // "web", "mercadolibre", "darkweb"...
  product?: unknown;
  prices?: { amount: number; currency: string; raw?: string; structured?: boolean; likely_promo?: boolean }[];
  attributes?: Record<string, string>;
  fetched_at: string; // ISO
  /** precios anteriores de la misma URL: para ver cambios en el tiempo */
  history?: { fetched_at: string; price?: number; currency?: string }[];
}

let mem: Record<string, CacheEntry> | null = null;

function load(): Record<string, CacheEntry> {
  if (mem) return mem;
  try {
    mem = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    mem = {};
  }
  return mem!;
}

function persist() {
  fs.mkdirSync(ROOT, { recursive: true });
  const entries = Object.entries(load());
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => b[1].fetched_at.localeCompare(a[1].fetched_at));
    mem = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
  }
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(mem, null, 1));
  fs.renameSync(tmp, FILE);
}

const key = (url: string) => url.replace(/#.*$/, "").replace(/[?&](utm_[^=]+|gclid|fbclid|ref|tracking_id)=[^&]*/g, "").replace(/\/$/, "");

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** "15/nov/2026 14:32" en hora de México */
export function fechaConsulta(iso: string) {
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "America/Mexico_City" }));
  const hh = String(d.getHours()).padStart(2, "0"), mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()}/${MESES[d.getMonth()]}/${d.getFullYear()} ${hh}:${mm}`;
}

export function getCached(url: string, maxAgeHours: number): (CacheEntry & { consultado: string; desde_cache: true }) | null {
  if (maxAgeHours <= 0) return null;
  const e = load()[key(url)];
  if (!e) return null;
  if (Date.now() - new Date(e.fetched_at).getTime() > maxAgeHours * 3600_000) return null;
  return { ...e, consultado: fechaConsulta(e.fetched_at), desde_cache: true };
}

const mainPrice = (e: Partial<CacheEntry>) => {
  const p: any = e.product;
  if (p?.price != null) return { price: p.price, currency: p.price_currency ?? p.currency };
  const first = e.prices?.find((x) => !x.likely_promo);
  return first ? { price: first.amount, currency: first.currency } : {};
};

export function putCache(entry: Omit<CacheEntry, "fetched_at" | "history">): CacheEntry & { consultado: string } {
  const db = load();
  const k = key(entry.url);
  const prev = db[k];
  const now = new Date().toISOString();
  const history = prev ? [...(prev.history ?? []), { fetched_at: prev.fetched_at, ...mainPrice(prev) }].slice(-30) : [];
  db[k] = { ...entry, fetched_at: now, history };
  persist();
  return { ...db[k], consultado: fechaConsulta(now) };
}

/** Buscar en la caché por texto (título/URL) para cotizar sin volver a consultar. */
export function searchCache(q: string, limit = 50) {
  const terms = q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return Object.values(load())
    .filter((e) => {
      const hay = norm(`${e.title ?? ""} ${e.url} ${(e.product as any)?.name ?? ""}`);
      return terms.every((t) => hay.includes(t));
    })
    .sort((a, b) => b.fetched_at.localeCompare(a.fetched_at))
    .slice(0, limit)
    .map((e) => ({ url: e.url, title: e.title, source: e.source, ...mainPrice(e), consultado: fechaConsulta(e.fetched_at), cambios: e.history?.length ? e.history.map((h) => ({ ...h, consultado: fechaConsulta(h.fetched_at) })) : undefined }));
}

export function cacheStats() {
  const v = Object.values(load());
  return { entries: v.length, file: FILE, oldest: v.length ? fechaConsulta(v.map((e) => e.fetched_at).sort()[0]) : null };
}

export function clearCache(olderThanHours?: number) {
  const db = load();
  let n = 0;
  for (const [k, e] of Object.entries(db)) {
    if (olderThanHours == null || Date.now() - new Date(e.fetched_at).getTime() > olderThanHours * 3600_000) {
      delete db[k];
      n++;
    }
  }
  persist();
  return n;
}
