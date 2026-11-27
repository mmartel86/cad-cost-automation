// Prueba end-to-end: lanza el server por stdio y llama herramientas
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const c = new Client({ name: "test", version: "1" });
await c.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env, PROJECTS_DIR: "/tmp/mcp-test-projects" } }));
const call = async (name, args) => {
  const r = await c.callTool({ name, arguments: args });
  const t = r.content[0].text;
  return r.isError ? { ERROR: t } : JSON.parse(t);
};
const tools = (await c.listTools()).tools.map((t) => t.name);
console.log("TOOLS:", tools.join(", "));

const s = await call("search", { query: "precio cemento gris 50 kg", limit: 5 });
console.log("\nSEARCH clear:", s.count, s.errors, s.results.map((r) => r.url));

const d = await call("search", { query: "hardware store", scope: "dark", limit: 3 });
console.log("\nSEARCH dark:", d.count, d.errors, d.results?.map((r) => r.url));

const e = await call("extract", { url: s.results[0].url, currency: "MXN" });
console.log("\nEXTRACT:", e.ERROR ?? { title: e.title, prices: e.prices.slice(0, 3), attrs: Object.keys(e.specs.attributes).length, measures: e.specs.measures.slice(0, 3).map((m) => m.value + " " + m.unit) });

await call("project_set", { name: "Prueba Materiales", mode: "rapido", currency: "MXN", language: "es-MX" });
const r = await call("research", { query: "varilla corrugada 3/8 precio" });
console.log("\nRESEARCH:", r.ERROR ?? { mode: r.mode, found: r.results_found, summary: r.price_summary, items: r.items.map((i) => [i.url, i.prices?.[0]?.raw ?? i.error]) });
await c.close();
