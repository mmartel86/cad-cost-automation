// Prueba de v2: navegador real, producto estructurado, caché, Mercado Libre
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const c = new Client({ name: "test", version: "1" });
await c.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env, PROJECTS_DIR: "/tmp/mcp-test-projects" } }));
const call = async (name, args) => {
  const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 280_000 });
  const t = r.content[0].text;
  return r.isError ? { ERROR: t } : JSON.parse(t);
};
const t0 = () => Date.now();
const show = (label, r, t) =>
  console.log(`\n== ${label} (${((Date.now() - t) / 1000).toFixed(1)}s)\n`, r.ERROR ?? {
    url: r.url?.slice(0, 90), status: r.status, rendered: r.rendered, render_reason: r.render_reason, render_error: r.render_error,
    title: r.title?.slice(0, 80), product: r.product, first_prices: r.prices?.slice(0, 2).map((p) => `${p.raw} ${p.currency}${p.likely_promo ? " (promo)" : ""}`),
    text_len: r.text?.length, consultado: r.consultado, cached: r.cached,
  });

console.log("TOOLS:", (await c.listTools()).tools.map((t) => t.name).join(", "));

// buscar URLs reales de tiendas con JavaScript
const find = async (q, re) => (await call("search", { query: q, limit: 20, use_project: false })).results?.find((h) => re.test(h.url))?.url;
const urls = {
  stepperonline: await find("stepperonline nema 17 stepper motor", /omc-stepperonline\.com\/.+/),
  amazon: await find("amazon.com.mx taladro inalambrico dewalt", /amazon\.com\.mx\/.*\/dp\//),
  aliexpress: await find("aliexpress item nema 17 motor", /aliexpress\.(com|us)\/item\//),
};
console.log("\nURLs:", urls);

for (const [k, u] of Object.entries(urls)) {
  if (!u) { console.log(`\n== ${k}: no encontré URL en la búsqueda`); continue; }
  let t = t0();
  show(`${k} crudo (render:false)`, await call("fetch_page", { url: u, render: false, include: ["product"] }), t);
  t = t0();
  show(`${k} extract (render:auto)`, await call("extract", { url: u, max_age_hours: 0 }), t);
}

// caché: segunda consulta debe salir de caché con fecha
const any = Object.values(urls).find(Boolean);
if (any) {
  const t = t0();
  show("extract repetido (caché)", await call("extract", { url: any }), t);
}
console.log("\n== price_cache stats", await call("price_cache", { action: "stats" }));
console.log("\n== mercadolibre_status", await call("mercadolibre_status", {}));
console.log("\n== mercadolibre_search sin configurar", await call("mercadolibre_search", { query: "taladro" }));
await c.close();
