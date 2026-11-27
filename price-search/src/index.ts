#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { searchClear, searchDark, SearchHit } from "./net.js";
import { loadDocument, analyze, parseHtml, extractProducts, RenderMode, LoadedDocument } from "./extract.js";
import { closeBrowsers } from "./render.js";
import { getCached, putCache, searchCache, cacheStats, clearCache, fechaConsulta } from "./cache.js";
import * as ML from "./mercadolibre.js";
import {
  Project, MODE_PRESETS, listProjects, getProject, saveProject, setActive, getActive, saveRun, listRuns, readRun,
} from "./projects.js";

const server = new McpServer({ name: "universal-search", version: "2.0.0" });

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }] });
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const isML = (u: string) => /mercadoli(b|v)re\.com/.test(host(u));

const renderParam = z
  .union([z.boolean(), z.literal("auto")])
  .optional()
  .describe("Abrir la página en un navegador real (Chromium headless) para sitios con JavaScript: true = siempre, false = nunca, 'auto' (default) = solo si el HTML crudo viene vacío, bloqueado o sin precio");
const cacheParam = z.number().min(0).optional().describe("Reusar resultado en caché si tiene menos de N horas (default 24; 0 = consultar de nuevo)");

function filterDomains(hits: SearchHit[], p?: Project | null) {
  if (!p) return hits;
  return hits.filter((h) => {
    const d = host(h.url);
    if (p.exclude_domains?.some((x) => d.endsWith(x))) return false;
    if (p.include_domains?.length && h.source === "clearweb") return p.include_domains.some((x) => d.endsWith(x));
    return true;
  });
}

async function runSearch(query: string, scopeIn: "clear" | "dark" | "both", p: Project | null, o: { pages?: number; categories?: string; time_range?: string; language?: string; limit?: number }) {
  const scope = process.env.ENABLE_TOR === "1" ? scopeIn : "clear";
  const q = [query, ...(p?.keywords ?? [])].join(" ").trim();
  const tasks: Promise<SearchHit[]>[] = [];
  const errors: string[] = [];
  if (scope !== "dark") tasks.push(searchClear(q, { pages: o.pages, categories: o.categories ?? p?.categories, time_range: o.time_range ?? p?.time_range, language: o.language ?? p?.language }).catch((e) => (errors.push(`clearweb: ${e.message}`), [])));
  if (scope !== "clear") tasks.push(searchDark(q).catch((e) => (errors.push(`darkweb: ${e.message}`), [])));
  const hits = filterDomains((await Promise.all(tasks)).flat(), p).slice(0, o.limit ?? 30);
  return { query: q, count: hits.length, errors, results: hits };
}

const scopeOf = (p: Project | null): "clear" | "dark" | "both" =>
  !p ? "clear" : p.sources.clearweb && p.sources.darkweb ? "both" : p.sources.darkweb ? "dark" : "clear";

/** Lee + analiza una URL usando la caché; guarda el resultado con fecha. */
async function analyzeUrl(url: string, o: { tor?: boolean; render?: RenderMode; currency?: string; maxAgeHours?: number; source?: string }) {
  const cached = getCached(url, o.maxAgeHours ?? 24);
  if (cached) return { cached: true as const, url, title: cached.title, product: cached.product, prices: cached.prices, attributes: cached.attributes, consultado: cached.consultado };
  const doc: LoadedDocument = await loadDocument(url, o.tor, o.render ?? "auto");
  const an = analyze(doc.page, o.currency);
  const saved = putCache({ url: doc.page.url || url, title: doc.page.title, source: o.source ?? (doc.res.viaTor ? "darkweb" : "web"), product: an.product ?? undefined, prices: an.prices.slice(0, 15), attributes: an.specs.attributes });
  return {
    cached: false as const, url: doc.page.url || url, status: doc.res.status, title: doc.page.title,
    rendered: doc.rendered, ...(doc.render_reason && { render_reason: doc.render_reason }), ...(doc.render_error && { render_error: doc.render_error }),
    ...an, doc, consultado: saved.consultado,
  };
}

// ------------------------- búsqueda -------------------------
server.registerTool("search", {
  title: "Búsqueda universal",
  description: "Busca en clear web (SearXNG: Google, Bing, DuckDuckGo, etc.) y/o dark web (Ahmia vía Tor). Si hay proyecto activo usa sus keywords, idioma, dominios y fuentes salvo que indiques 'scope'. Para precios en México con datos limpios usa también mercadolibre_search.",
  inputSchema: {
    query: z.string().describe("Qué buscar"),
    scope: z.enum(["clear", "dark", "both"]).optional().describe("Dónde buscar; por defecto según el proyecto activo (o clear)"),
    categories: z.string().optional().describe("Categorías SearXNG: general, files, news, science, it, images, videos, map (coma-separadas)"),
    time_range: z.enum(["day", "week", "month", "year"]).optional(),
    language: z.string().optional().describe("ej. es-MX, en-US, all"),
    pages: z.number().int().min(1).max(10).optional().describe("Páginas de resultados de SearXNG"),
    limit: z.number().int().min(1).max(200).optional(),
    use_project: z.boolean().optional().describe("Aplicar config del proyecto activo (default true)"),
  },
}, async (a) => {
  try {
    const p = a.use_project === false ? null : getActive();
    return ok(await runSearch(a.query, a.scope ?? scopeOf(p), p, a));
  } catch (e) { return fail(e); }
});

// ------------------------- leer / extraer -------------------------
server.registerTool("fetch_page", {
  title: "Leer página o PDF",
  description: "Descarga una URL (clear o .onion, HTML o PDF) y devuelve texto limpio, tablas, enlaces y el producto estructurado (precio, moneda, disponibilidad) si existe. Con render abre la página en un navegador real para tiendas con JavaScript (Amazon, AliExpress, etc.).",
  inputSchema: {
    url: z.string().url(),
    render: renderParam,
    tor: z.boolean().optional().describe("Forzar Tor (automático para .onion)"),
    include: z.array(z.enum(["text", "tables", "links", "jsonld", "kv", "product"])).optional().describe("Qué incluir (default text+tables+product)"),
    max_chars: z.number().int().optional().describe("Máx. caracteres de texto (default 15000)"),
  },
}, async (a) => {
  try {
    const doc = await loadDocument(a.url, a.tor, a.render ?? "auto");
    const { res, page } = doc;
    const inc = new Set(a.include ?? ["text", "tables", "product"]);
    const max = a.max_chars ?? 15000;
    const products = extractProducts(page.jsonld);
    return ok({
      url: page.url, status: res.status, via_tor: res.viaTor, rendered: doc.rendered,
      ...(doc.render_reason && { render_reason: doc.render_reason }), ...(doc.render_error && { render_error: doc.render_error }),
      title: page.title, consultado: fechaConsulta(new Date().toISOString()),
      ...(inc.has("product") && { product: products.find((p) => p.price != null) ?? products[0] ?? null, ...(products.length > 1 && { other_products: products.slice(0, 20) }) }),
      ...(inc.has("text") && { text: page.text.slice(0, max), text_truncated: page.text.length > max }),
      ...(inc.has("tables") && { tables: page.tables.slice(0, 20) }),
      ...(inc.has("kv") && { kv: page.kv }),
      ...(inc.has("jsonld") && { jsonld: page.jsonld }),
      ...(inc.has("links") && { links: page.links.slice(0, 300) }),
    });
  } catch (e) { return fail(e); }
});

server.registerTool("extract", {
  title: "Extraer precio, producto y especificaciones",
  description: "De una URL (o HTML dado) devuelve: product (precio, moneda, disponibilidad, marca, SKU, vendedor desde schema.org), precios encontrados en el texto, especificaciones técnicas y tablas. Abre el navegador automáticamente si hace falta. Guarda en caché con fecha ('consultado').",
  inputSchema: {
    url: z.string().url().optional(),
    html: z.string().optional().describe("HTML o texto ya obtenido, en lugar de url"),
    currency: z.string().optional().describe("Moneda para '$' sin código (ej. MXN, USD)"),
    render: renderParam,
    tor: z.boolean().optional(),
    max_age_hours: cacheParam,
  },
}, async (a) => {
  try {
    if (!a.url && !a.html) throw new Error("Da 'url' o 'html'");
    const cur = a.currency ?? getActive()?.currency;
    if (!a.url) {
      const page = parseHtml(a.html!, "about:blank");
      return ok({ ...analyze(page, cur), tables: page.tables.slice(0, 10) });
    }
    const r = await analyzeUrl(a.url, { tor: a.tor, render: a.render, currency: cur, maxAgeHours: a.max_age_hours });
    if (r.cached) return ok({ ...r, nota: "desde caché; usa max_age_hours: 0 para volver a consultar" });
    const { doc, ...rest } = r;
    return ok({ ...rest, tables: doc.page.tables.slice(0, 10) });
  } catch (e) { return fail(e); }
});

server.registerTool("crawl", {
  title: "Crawlear sitio",
  description: "Recorre un sitio a partir de una URL (BFS), opcionalmente filtrando enlaces por patrón, y extrae producto/precios/specs de cada página. Útil para catálogos de proveedores, marketplaces y sitios .onion.",
  inputSchema: {
    url: z.string().url(),
    depth: z.number().int().min(0).max(3).optional().describe("Profundidad (default 1)"),
    max_pages: z.number().int().min(1).max(100).optional().describe("Default 15"),
    same_domain: z.boolean().optional().describe("Default true"),
    link_pattern: z.string().optional().describe("Regex que deben cumplir los enlaces a seguir (ej. 'producto|/p/|item')"),
    render: z.union([z.boolean(), z.literal("auto")]).optional().describe("Navegador real: default false en crawl (más rápido); 'auto' o true para tiendas con JavaScript"),
    tor: z.boolean().optional(),
  },
}, async (a) => {
  try {
    const max = a.max_pages ?? 15, depthMax = a.depth ?? 1;
    const re = a.link_pattern ? new RegExp(a.link_pattern, "i") : null;
    const root = host(a.url);
    const queue: [string, number][] = [[a.url, 0]];
    const seen = new Set([a.url]);
    const pages: unknown[] = [];
    const cur = getActive()?.currency;
    const conc = a.render ? 2 : 4;
    while (queue.length && pages.length < max) {
      const batch = queue.splice(0, Math.min(conc, max - pages.length));
      const results = await Promise.allSettled(batch.map(([u]) => loadDocument(u, a.tor, a.render ?? false)));
      results.forEach((r, i) => {
        const [u, d] = batch[i];
        if (r.status === "rejected") return void pages.push({ url: u, error: String(r.reason?.message ?? r.reason) });
        const { page, rendered } = r.value;
        const an = analyze(page, cur);
        const saved = putCache({ url: page.url, title: page.title, source: r.value.res.viaTor ? "darkweb" : "web", product: an.product ?? undefined, prices: an.prices.slice(0, 15), attributes: an.specs.attributes });
        pages.push({ url: page.url, depth: d, rendered, title: page.title, product: an.product, prices: an.prices.slice(0, 10), attributes: an.specs.attributes, measures: an.specs.measures.slice(0, 30), consultado: saved.consultado });
        if (d >= depthMax) return;
        for (const l of page.links) {
          if (seen.has(l.url)) continue;
          if ((a.same_domain ?? true) && host(l.url) !== root) continue;
          if (re && !re.test(l.url)) continue;
          seen.add(l.url);
          queue.push([l.url, d + 1]);
        }
      });
    }
    return ok({ start: a.url, pages_crawled: pages.length, pending: queue.length, pages });
  } catch (e) { return fail(e); }
});

// ------------------------- Mercado Libre -------------------------
server.registerTool("mercadolibre_setup", {
  title: "Conectar Mercado Libre",
  description: "Configura el acceso a la API oficial de Mercado Libre. Paso 1: client_id + client_secret (+ redirect_uri) de tu app en developers.mercadolibre.com.mx; devuelve una URL para autorizar. Paso 2: pasa en 'code' la URL a la que te redirigió (o solo el code TG-...). Las credenciales se guardan localmente con permisos 600.",
  inputSchema: {
    client_id: z.string().optional(),
    client_secret: z.string().optional(),
    redirect_uri: z.string().url().optional().describe("Exactamente la misma 'URI de redirect' configurada en tu app"),
    code: z.string().optional().describe("Code TG-... o la URL completa de redirección"),
    site: z.string().optional().describe("País: MLM México (default), MLA, MLB, MCO, MLC, MPE, MLU"),
  },
}, async (a) => { try { return ok(await ML.setup(a)); } catch (e) { return fail(e); } });

server.registerTool("mercadolibre_status", {
  title: "Estado de Mercado Libre",
  description: "Muestra si Mercado Libre está conectado y cuándo vence el token (no muestra secretos).",
  inputSchema: {},
}, async () => ok(ML.status()));

server.registerTool("mercadolibre_search", {
  title: "Buscar en Mercado Libre (API)",
  description: "Busca publicaciones en Mercado Libre vía API oficial: precio, moneda, condición, vendedor, envío gratis/Full, cantidad vendida y disponible, ubicación, marca, modelo y enlace. Ideal para precios en México. Requiere mercadolibre_setup.",
  inputSchema: {
    query: z.string(),
    site: z.string().optional().describe("MLM México (default)"),
    limit: z.number().int().min(1).max(50).optional(),
    offset: z.number().int().min(0).optional(),
    condition: z.enum(["new", "used"]).optional(),
    sort: z.enum(["relevance", "price_asc", "price_desc"]).optional(),
    price_min: z.number().optional(),
    price_max: z.number().optional(),
    category: z.string().optional().describe("ID de categoría ML, ej. MLM1648"),
  },
}, async (a) => {
  try {
    const r = await ML.search(a);
    const consultado = fechaConsulta(new Date().toISOString());
    for (const it of r.results) putCache({ url: it.permalink, title: it.title, source: "mercadolibre", product: { name: it.title, price: it.price, price_currency: it.currency, condition: it.condition, seller: String(it.seller ?? ""), brand: it.brand, model: it.model }, prices: [{ amount: it.price, currency: it.currency, structured: true }] });
    const prices = r.results.map((x: any) => x.price).filter((x: number) => x > 0).sort((x: number, y: number) => x - y);
    const resumen = prices.length ? { min: prices[0], mediana: prices[Math.floor(prices.length / 2)], max: prices[prices.length - 1], n: prices.length } : null;
    return ok({ consultado, resumen_precios: resumen, ...r });
  } catch (e) { return fail(e); }
});

server.registerTool("mercadolibre_item", {
  title: "Detalle de publicación de Mercado Libre",
  description: "Ficha completa de una publicación (ID tipo MLM123456789 o su URL): precio, atributos técnicos, garantía, vendidos, ubicación y descripción.",
  inputSchema: { id: z.string().describe("ID MLM... o URL de la publicación"), description: z.boolean().optional() },
}, async (a) => {
  try {
    const m = a.id.match(/ML[A-Z]-?\d{6,}/i);
    if (!m) throw new Error("No encontré un ID tipo MLM123456789");
    const it = await ML.item(m[0].replace("-", "").toUpperCase(), a.description ?? true);
    const saved = putCache({ url: it.permalink, title: it.title, source: "mercadolibre", product: { name: it.title, price: it.price, price_currency: it.currency, condition: it.condition }, prices: [{ amount: it.price, currency: it.currency, structured: true }], attributes: it.attributes });
    return ok({ consultado: saved.consultado, ...it });
  } catch (e) { return fail(e); }
});

// ------------------------- caché de precios -------------------------
server.registerTool("price_cache", {
  title: "Caché de precios",
  description: "Consulta precios ya obtenidos (con fecha 'consultado') sin volver a buscar, para cotizar. action: search (por texto), stats, clear (borra todo o lo más viejo que older_than_hours).",
  inputSchema: {
    action: z.enum(["search", "stats", "clear"]).optional().describe("Default search"),
    query: z.string().optional(),
    limit: z.number().int().optional(),
    older_than_hours: z.number().optional(),
  },
}, async (a) => {
  try {
    const action = a.action ?? "search";
    if (action === "stats") return ok(cacheStats());
    if (action === "clear") return ok({ borrados: clearCache(a.older_than_hours) });
    return ok({ query: a.query ?? "", results: searchCache(a.query ?? "", a.limit ?? 50) });
  } catch (e) { return fail(e); }
});

// ------------------------- proyectos -------------------------
const projectShape = {
  name: z.string(),
  description: z.string().optional(),
  keywords: z.array(z.string()).optional().describe("Palabras que se añaden a cada búsqueda"),
  mode: z.enum(["rapido", "medio", "profundo"]).optional().describe("rapido: search+extract básico; medio: search+lectura dirigida; profundo: crawl + historial/comparación"),
  clearweb: z.boolean().optional(),
  darkweb: z.boolean().optional(),
  language: z.string().optional(),
  currency: z.string().optional(),
  categories: z.string().optional(),
  time_range: z.enum(["", "day", "week", "month", "year"]).optional(),
  include_domains: z.array(z.string()).optional(),
  exclude_domains: z.array(z.string()).optional(),
  max_results: z.number().int().optional(),
  pages_to_fetch: z.number().int().optional(),
  crawl_depth: z.number().int().optional(),
  notes: z.string().optional(),
  activate: z.boolean().optional().describe("Activarlo al guardar (default true)"),
};

server.registerTool("project_set", {
  title: "Crear/actualizar proyecto",
  description: "Crea o actualiza la configuración de un proyecto (tema, modo de profundidad, fuentes clear/dark, idioma, moneda, dominios). IMPORTANTE: antes de crear un proyecto nuevo pregunta al usuario qué modo quiere (rapido, medio o profundo) y si incluye dark web.",
  inputSchema: projectShape,
}, async (a) => {
  try {
    const prev = getProject(a.name);
    const { activate, clearweb, darkweb, ...rest } = a;
    const p: Project = {
      ...(prev ?? { mode: "rapido", sources: { clearweb: true, darkweb: false } }),
      ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
      sources: { clearweb: clearweb ?? prev?.sources.clearweb ?? true, darkweb: darkweb ?? prev?.sources.darkweb ?? false },
    } as Project;
    saveProject(p);
    if (activate !== false) setActive(p.name);
    return ok({ saved: p, active: activate !== false });
  } catch (e) { return fail(e); }
});

server.registerTool("project_list", {
  title: "Listar proyectos",
  description: "Lista los proyectos guardados y cuál está activo.",
  inputSchema: {},
}, async () => ok({ active: getActive()?.name ?? null, projects: listProjects() }));

server.registerTool("project_get", {
  title: "Ver proyecto",
  description: "Muestra la config de un proyecto (o del activo si no das nombre).",
  inputSchema: { name: z.string().optional() },
}, async (a) => ok((a.name ? getProject(a.name) : getActive()) ?? "No existe / no hay proyecto activo"));

server.registerTool("project_activate", {
  title: "Activar proyecto",
  description: "Cambia el proyecto activo.",
  inputSchema: { name: z.string() },
}, async (a) => {
  if (!getProject(a.name)) return fail(`No existe el proyecto '${a.name}'`);
  setActive(a.name);
  return ok({ active: a.name });
});

// ------------------------- investigación orquestada -------------------------
server.registerTool("research", {
  title: "Investigar para el proyecto activo",
  description: "Orquesta todo según el MODO del proyecto activo: busca (clear/dark + Mercado Libre API si está conectado), lee las mejores páginas (con navegador real cuando hace falta), extrae producto/precios/specs, y en modo 'profundo' crawlea un nivel más y compara contra la corrida anterior. Cada precio lleva su fecha de consulta; usa caché para no repetir. Si no hay proyecto activo, pide al usuario crearlo con project_set y preguntarle el modo.",
  inputSchema: {
    query: z.string().describe("Qué investigar (ej. 'retroexcavadora 4x4 usada', 'precio cemento gris tonelada')"),
    mode: z.enum(["rapido", "medio", "profundo"]).optional().describe("Sobrescribe el modo del proyecto para esta corrida"),
    render: renderParam,
    max_age_hours: cacheParam,
  },
}, async (a) => {
  try {
    const p = getActive();
    if (!p) return fail("No hay proyecto activo. Pregunta al usuario el nombre, el modo (rapido/medio/profundo) y si incluye dark web, y créalo con project_set.");
    const mode = a.mode ?? p.mode;
    const preset = MODE_PRESETS[mode];
    const lim = { max_results: p.max_results ?? preset.max_results, pages_to_fetch: p.pages_to_fetch ?? preset.pages_to_fetch, crawl_depth: p.crawl_depth ?? preset.crawl_depth };
    const scope = scopeOf(p);

    // Mercado Libre por API (si está configurado y la región es México / se busca en clear web)
    let mercadolibre: unknown;
    const mlConfigured = ML.status().configurado;
    const mlTask = mlConfigured && scope !== "dark"
      ? ML.search({ query: [a.query, ...(p.keywords ?? [])].join(" "), limit: mode === "rapido" ? 10 : mode === "medio" ? 25 : 50 }).then(
          (r) => {
            for (const it of r.results) putCache({ url: it.permalink, title: it.title, source: "mercadolibre", product: { name: it.title, price: it.price, price_currency: it.currency, condition: it.condition }, prices: [{ amount: it.price, currency: it.currency, structured: true }] });
            return r;
          },
          (e) => ({ error: e.message }),
        )
      : Promise.resolve(undefined);

    const [s, ml] = await Promise.all([runSearch(a.query, scope, p, { pages: preset.search_pages, limit: lim.max_results }), mlTask]);
    mercadolibre = ml;

    // si ML API funciona, no gastar lecturas en páginas de listado de ML
    const mlOk = ml && !(ml as any).error;
    const targets = s.results.filter((h) => !(mlOk && isML(h.url))).slice(0, lim.pages_to_fetch);
    const items: any[] = [];
    const conc = (a.render ?? "auto") === false ? 5 : 3;
    for (let i = 0; i < targets.length; i += conc) {
      const chunk = targets.slice(i, i + conc);
      const res = await Promise.allSettled(chunk.map((h) => analyzeUrl(h.url, { render: a.render ?? "auto", currency: p.currency, maxAgeHours: a.max_age_hours, source: h.source === "darkweb" ? "darkweb" : "web" })));
      res.forEach((r, j) => {
        const h = chunk[j];
        if (r.status === "rejected") return void items.push({ url: h.url, title: h.title, source: h.source, error: String(r.reason?.message ?? r.reason) });
        const v = r.value as any;
        items.push({
          url: v.url, title: v.title || h.title, source: h.source, snippet: h.snippet, consultado: v.consultado,
          ...(v.cached ? { desde_cache: true } : { rendered: v.rendered }),
          product: v.product ?? null,
          prices: (v.prices ?? []).slice(0, 10),
          attributes: v.attributes ?? v.specs?.attributes,
          ...(v.specs && { measures: v.specs.measures.slice(0, 20) }),
          ...(lim.crawl_depth > 0 && v.doc && { _links: v.doc.page.links.filter((l: any) => host(l.url) === host(v.url)).slice(0, 4).map((l: any) => l.url) }),
        });
      });
    }

    if (lim.crawl_depth > 0) {
      const extra = [...new Set(items.flatMap((x) => x._links ?? []))].filter((u) => !items.some((x) => x.url === u)).slice(0, lim.pages_to_fetch);
      for (let i = 0; i < extra.length; i += 4) {
        const chunk = extra.slice(i, i + 4);
        const res = await Promise.allSettled(chunk.map((u) => analyzeUrl(u, { render: false, currency: p.currency, maxAgeHours: a.max_age_hours })));
        res.forEach((r) => {
          if (r.status !== "fulfilled") return;
          const v = r.value as any;
          if (v.product || v.prices?.length || Object.keys(v.attributes ?? v.specs?.attributes ?? {}).length)
            items.push({ url: v.url, title: v.title, source: "crawl", consultado: v.consultado, product: v.product ?? null, prices: (v.prices ?? []).slice(0, 10), attributes: v.attributes ?? v.specs?.attributes });
        });
      }
      items.forEach((x) => delete x._links);
    }

    // resumen de precios: primero precio estructurado de producto, si no el primer precio no-promocional
    const best = (x: any) => x.product?.price != null ? { amount: x.product.price, currency: x.product.price_currency ?? p.currency ?? "?" } : x.prices?.find((q: any) => !q.likely_promo);
    const byCur: Record<string, { min: number; max: number; n: number }> = {};
    const addPrice = (amount: number, currency: string) => {
      const c = (byCur[currency] ??= { min: Infinity, max: -Infinity, n: 0 });
      c.min = Math.min(c.min, amount); c.max = Math.max(c.max, amount); c.n++;
    };
    for (const it of items) { const b = best(it); if (b) addPrice(b.amount, b.currency); }
    if (mlOk) for (const r of (ml as any).results) if (r.price > 0) addPrice(r.price, r.currency);

    let changes: unknown[] | undefined;
    if (mode === "profundo") {
      const runs = listRuns(p.name);
      const prevRun = runs.length ? readRun(p.name, runs[runs.length - 1]) : null;
      if (prevRun?.query === a.query) {
        changes = [];
        for (const it of items) {
          const old = prevRun.items.find((o: any) => o.url === it.url);
          const n = best(it), o = old ? best(old) : undefined;
          if (!old) changes.push({ url: it.url, change: "nuevo" });
          else if (n && o && n.amount !== o.amount) changes.push({ url: it.url, antes: `${o.amount} ${o.currency} (${old.consultado ?? prevRun.searched_at})`, ahora: `${n.amount} ${n.currency}` });
        }
      }
    }

    const now = new Date().toISOString();
    const out = {
      project: p.name, mode, query: s.query, searched_at: now, consultado: fechaConsulta(now),
      search_errors: s.errors, results_found: s.count, price_summary: byCur,
      ...(changes && { changes_vs_last_run: changes }),
      ...(mercadolibre !== undefined ? { mercadolibre } : { mercadolibre_nota: mlConfigured ? undefined : "Mercado Libre API no conectada (usa mercadolibre_setup para precios limpios de ML)" }),
      items,
      other_results: s.results.filter((h) => !targets.includes(h)).map(({ title, url, source }) => ({ title, url, source })),
    };
    const file = saveRun(p.name, out);
    return ok({ saved_to: file, ...out });
  } catch (e) { return fail(e); }
});

server.registerTool("research_history", {
  title: "Historial de investigaciones",
  description: "Lista las corridas guardadas de un proyecto o devuelve una en particular.",
  inputSchema: { name: z.string().optional(), run: z.string().optional().describe("Nombre del archivo de la corrida") },
}, async (a) => {
  try {
    const name = a.name ?? getActive()?.name;
    if (!name) return fail("Indica el proyecto");
    return ok(a.run ? readRun(name, a.run) : { project: name, runs: listRuns(name) });
  } catch (e) { return fail(e); }
});

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => void closeBrowsers().finally(() => process.exit(0)));
process.stdin.on("close", () => void closeBrowsers().finally(() => process.exit(0)));

await server.connect(new StdioServerTransport());
console.error("universal-search MCP v2 listo");
