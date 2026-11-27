import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = process.env.PROJECTS_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "projects");
const ACTIVE = path.join(ROOT, ".active");

export type Mode = "rapido" | "medio" | "profundo";

export interface Project {
  name: string;
  description?: string;
  /** palabras clave que se añaden a cada búsqueda del proyecto */
  keywords?: string[];
  mode: Mode;
  sources: { clearweb: boolean; darkweb: boolean };
  language?: string; // ej. "es-MX"
  currency?: string; // moneda por defecto cuando aparece "$"
  categories?: string; // categorías SearXNG: general, files, it, science, news...
  time_range?: "" | "day" | "week" | "month" | "year";
  include_domains?: string[];
  exclude_domains?: string[];
  /** límites; si no se dan se usan los del modo */
  max_results?: number;
  pages_to_fetch?: number;
  crawl_depth?: number;
  notes?: string;
}

export const MODE_PRESETS: Record<Mode, { max_results: number; pages_to_fetch: number; crawl_depth: number; search_pages: number }> = {
  rapido: { max_results: 10, pages_to_fetch: 3, crawl_depth: 0, search_pages: 1 },
  medio: { max_results: 25, pages_to_fetch: 10, crawl_depth: 0, search_pages: 2 },
  profundo: { max_results: 60, pages_to_fetch: 25, crawl_depth: 1, search_pages: 4 },
};

const file = (name: string) => path.join(ROOT, `${slug(name)}.json`);
export const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function listProjects() {
  fs.mkdirSync(ROOT, { recursive: true });
  return fs.readdirSync(ROOT).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
}

export function getProject(name: string): Project | null {
  try {
    return JSON.parse(fs.readFileSync(file(name), "utf8"));
  } catch {
    return null;
  }
}

export function saveProject(p: Project) {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(file(p.name), JSON.stringify(p, null, 2));
}

export function setActive(name: string) {
  fs.mkdirSync(ROOT, { recursive: true });
  fs.writeFileSync(ACTIVE, slug(name));
}

export function getActive(): Project | null {
  try {
    return getProject(fs.readFileSync(ACTIVE, "utf8").trim());
  } catch {
    return null;
  }
}

export function historyDir(name: string) {
  const d = path.join(ROOT, "history", slug(name));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function saveRun(name: string, data: unknown) {
  const f = path.join(historyDir(name), `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(f, JSON.stringify(data, null, 2));
  return f;
}

export function listRuns(name: string) {
  return fs.readdirSync(historyDir(name)).filter((f) => f.endsWith(".json")).sort();
}

export function readRun(name: string, run: string) {
  return JSON.parse(fs.readFileSync(path.join(historyDir(name), run), "utf8"));
}
