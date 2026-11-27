import * as cheerio from "cheerio";
// importar lib directa: el index de pdf-parse 1.1.1 intenta leer un PDF de prueba en ESM
// @ts-ignore
import pdfParseLib from "pdf-parse/lib/pdf-parse.js";
const pdfParse = pdfParseLib as (b: Buffer) => Promise<{ text: string; info?: Record<string, unknown> }>;
import { fetchUrl, FetchResult, BLOCK_STATUS, isOnion } from "./net.js";
import { renderPage } from "./render.js";

export interface PageData {
  url: string;
  title: string;
  text: string;
  links: { text: string; url: string }[];
  tables: string[][][];
  kv: Record<string, string>;
  jsonld: unknown[];
}

const MAIN_PRICE_SELECTORS: [string, string][] = [
  ["#corePrice_feature_div .a-offscreen", "amazon"],
  ["#corePriceDisplay_desktop_feature_div .a-offscreen", "amazon"],
  ["#priceblock_ourprice, #priceblock_dealprice", "amazon"],
  [".ui-pdp-price__second-line .andes-money-amount__fraction", "mercadolibre"],
  [".summary .price ins .amount, .summary .price .amount, .product .price .woocommerce-Price-amount", "woocommerce"],
  [".product__price .price-item--sale, .product__price .price-item--regular, .price__current, [data-product-price]", "shopify"],
  [".vtex-product-price-1-x-sellingPrice, .vtex-product-price-1-x-sellingPriceValue", "vtex"],
  [".product-info-main .price-final_price .price", "magento"],
  ['[data-testid="price"], [data-testid*="product-price"], .product-price, .price-current', "genérico"],
];

/** moneda probable según el dominio del país (para "$" sin código) */
export function currencyFromDomain(url: string): string | undefined {
  let h = "";
  try { h = new URL(url).hostname; } catch { return undefined; }
  const map: [RegExp, string][] = [[/\.mx$/, "MXN"], [/\.com\.co$|\.co$/, "COP"], [/\.com\.ar$|\.ar$/, "ARS"], [/\.cl$/, "CLP"], [/\.pe$/, "PEN"], [/\.com\.br$|\.br$/, "BRL"], [/\.ca$/, "CAD"], [/\.(es|de|fr|it|eu)$/, "EUR"], [/\.co\.uk$/, "GBP"]];
  return map.find(([re]) => re.test(h))?.[1];
}

export function parseHtml(html: string, baseUrl: string): PageData {
  const $ = cheerio.load(html);
  const jsonld: unknown[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      jsonld.push(JSON.parse($(el).text()));
    } catch {}
  });
  const tables: string[][][] = [];
  $("table").each((_, t) => {
    const rows: string[][] = [];
    $(t)
      .find("tr")
      .each((_, tr) => {
        const cells = $(tr)
          .find("th,td")
          .map((_, c) => $(c).text().replace(/\s+/g, " ").trim())
          .get();
        if (cells.some(Boolean)) rows.push(cells);
      });
    if (rows.length) tables.push(rows);
  });
  // key/value pairs from 2-col tables and definition lists (spec sheets)
  const kv: Record<string, string> = {};
  for (const t of tables) for (const r of t) if (r.length === 2 && r[0].length < 60) kv[r[0]] = r[1];
  $("dl").each((_, dl) => {
    $(dl)
      .find("dt")
      .each((_, dt) => {
        const k = $(dt).text().trim();
        const v = $(dt).next("dd").text().trim();
        if (k && v) kv[k] = v;
      });
  });
  const links: { text: string; url: string }[] = [];
  $("a[href]").each((_, a) => {
    try {
      const u = new URL($(a).attr("href")!, baseUrl);
      if (u.protocol.startsWith("http")) links.push({ text: $(a).text().trim().slice(0, 120), url: u.href.split("#")[0] });
    } catch {}
  });
  // precios en metadatos (OpenGraph / microdata) -> se tratan como datos estructurados
  const metaPrice = $('meta[property="product:price:amount"],meta[property="og:price:amount"],meta[itemprop="price"],[itemprop="price"]').first();
  const metaAmount = metaPrice.attr("content") ?? metaPrice.text();
  const metaCur = $('meta[property="product:price:currency"],meta[property="og:price:currency"],meta[itemprop="priceCurrency"],[itemprop="priceCurrency"]').first();
  if (metaAmount && /\d/.test(metaAmount))
    jsonld.push({ "@type": "Offer", price: metaAmount.replace(/[^\d.,]/g, ""), priceCurrency: metaCur.attr("content") ?? metaCur.text() ?? undefined });
  else {
    // tiendas sin schema.org: precio principal por selectores conocidos (Amazon, Mercado Libre, WooCommerce, Shopify, VTEX, Magento)
    for (const [sel, store] of MAIN_PRICE_SELECTORS) {
      const el = $(sel).first();
      const txt = (el.attr("content") ?? el.text()).replace(/\s+/g, " ").trim();
      const m = txt.match(/[\d.,]*\d/);
      if (!m) continue;
      const curMatch = txt.match(/US\$|MX\$|USD|MXN|EUR|€|£/);
      jsonld.push({
        "@type": "Product",
        name: $("#productTitle").text().trim() || $('meta[property="og:title"]').attr("content") || $("h1").first().text().trim() || undefined,
        offers: { "@type": "Offer", price: String(toNumber(m[0])), priceCurrency: curMatch ? CODE[curMatch[0]] ?? curMatch[0] : currencyFromDomain(baseUrl) },
        _source: `selector ${store}`,
      });
      break;
    }
  }
  const title = $("title").first().text().trim();
  $("script,style,noscript,svg,iframe,nav,footer,header").remove();
  const text = $("body").text().replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return { url: baseUrl, title, text, links, tables, kv, jsonld };
}

// ---------- precios ----------
const CUR = "US\\$|USD|MX\\$|M\\$|MXN|EUR|€|£|GBP|COP|ARS|CLP|PEN|BRL|R\\$|CAD|C\\$|CNY|¥|BTC|XMR|\\$";
// primero números con separador de miles (1,234.56 / 1.234,56), después números simples (3500, 3500.99)
const NUM = "\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d+(?:[.,]\\d{1,2})?(?!\\d)";
const PRICE_RE = new RegExp(`(?:(${CUR})\\s?(${NUM})(?:\\s?(USD|MXN|EUR|COP|ARS|CLP|PEN|BRL|CAD))?)|(?:(${NUM})\\s?(USD|MXN|EUR|COP|ARS|CLP|PEN|BRL|CAD|BTC|XMR|€|dólares|pesos|euros))`, "gi");

const CODE: Record<string, string> = {
  "US$": "USD", "MX$": "MXN", "M$": "MXN", "€": "EUR", "£": "GBP", "R$": "BRL", "C$": "CAD", "¥": "CNY",
  dólares: "USD", pesos: "MXN", euros: "EUR", $: "$",
};

export function toNumber(s: string): number {
  s = s.replace(/\s/g, "");
  const lastSep = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) {
    return parseFloat(s.slice(0, lastSep).replace(/[.,]/g, "") + "." + s.slice(lastSep + 1));
  }
  return parseFloat(s.replace(/[.,]/g, ""));
}

export interface Price {
  amount: number;
  currency: string;
  raw: string;
  context: string;
  structured?: boolean;
  likely_promo?: boolean;
}

const PROMO_RE = /env[ií]o|desde|ahorr|cup[oó]n|meses sin|msi|descuento en tu|compras? (en l[ií]nea )?(de|mayores)|free shipping|orders over|minimum/i;

export function extractPrices(text: string, defaultCurrency?: string): Price[] {
  const out: Price[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(PRICE_RE)) {
    const cur = (m[3] ?? m[1] ?? m[5] ?? "").trim();
    const num = m[2] ?? m[4];
    const amount = toNumber(num);
    if (!isFinite(amount) || amount <= 0) continue;
    let currency = CODE[cur] ?? cur.toUpperCase();
    if (currency === "$") currency = defaultCurrency ?? "$";
    const i = m.index ?? 0;
    const context = text.slice(Math.max(0, i - 80), i + m[0].length + 40).replace(/\s+/g, " ").trim();
    const key = `${amount}${currency}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const before = text.slice(Math.max(0, i - 60), i);
    out.push({ amount, currency, raw: m[0].trim(), context, ...(PROMO_RE.test(before) && { likely_promo: true }) });
  }
  return out.sort((a, b) => Number(!!a.likely_promo) - Number(!!b.likely_promo));
}

export function pricesFromJsonLd(jsonld: unknown[]): Price[] {
  const out: Price[] = [];
  const walk = (o: any) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    const p = o.price ?? o.lowPrice ?? o.highPrice;
    if (p != null && (o["@type"] === "Offer" || o["@type"] === "AggregateOffer" || o.priceCurrency)) {
      // en datos estructurados el formato es decimal estándar ("131.999996", "19604.00")
      const sp = String(p).trim();
      const raw = /^\d+(\.\d+)?$/.test(sp) ? parseFloat(sp) : toNumber(sp);
      const amount = Math.round(raw * 100) / 100;
      if (isFinite(amount) && amount > 0 && !out.some((x) => x.amount === amount))
        out.push({ amount, currency: o.priceCurrency || "?", raw: String(p), context: o.name ?? "precio estructurado del producto", structured: true });
    }
    Object.values(o).forEach(walk);
  };
  walk(jsonld);
  return out;
}

// ---------- specs / medidas ----------
const UNITS =
  "mm|cm|m|km|in|pulg|ft|pies|kg|g|ton|t|tons|lb|lbs|hp|HP|cv|kW|W|kVA|V|A|Ah|rpm|psi|bar|MPa|kPa|N|kN|Nm|L|l|ml|gal|m³|m3|m²|m2|cm²|°C|Hz|L/min|m³/h|km/h|t/h|kg/m|kg/m³|cc";
// medidas: número (máx 6 dígitos, opcional AxBxC o fracción 3/8) + unidad; también fracciones en pulgadas: 3/8"
const SPEC_RE = new RegExp(`(?<![\\d.,])(\\d{1,6}(?:[.,]\\d+)?(?:\\s?[x×]\\s?\\d{1,6}(?:[.,]\\d+)?){0,2}|\\d{1,2}/\\d{1,2})\\s?(${UNITS}|"|''|”)(?![a-zA-Z0-9])`, "g");

export function extractSpecs(text: string, kv: Record<string, string> = {}) {
  const measures: { value: string; unit: string; context: string }[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(SPEC_RE)) {
    const key = m[0];
    if (seen.has(key)) continue;
    if (/^("|''|”)$/.test(m[2]) && /^\d{4,}/.test(m[1])) continue; // IDs seguidos de comillas, no pulgadas
    seen.add(key);
    const i = m.index ?? 0;
    measures.push({
      value: m[1],
      unit: m[2],
      context: text.slice(Math.max(0, i - 50), i + m[0].length + 10).replace(/\s+/g, " ").trim(),
    });
    if (measures.length >= 200) break;
  }
  // "Clave: valor" lines
  const lines: Record<string, string> = { ...kv };
  for (const l of text.split("\n")) {
    const mm = l.match(/^\s*([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ ()/.-]{1,50}):\s*(.{1,120})$/);
    if (mm && /\d/.test(mm[2])) lines[mm[1].trim()] = mm[2].trim();
  }
  return { attributes: lines, measures };
}

// ---------- producto estructurado (schema.org Product / Offer) ----------
export interface ProductInfo {
  name?: string;
  brand?: string;
  sku?: string;
  gtin?: string;
  model?: string;
  url?: string;
  price?: number;
  low_price?: number;
  high_price?: number;
  price_currency?: string;
  availability?: string;
  condition?: string;
  seller?: string;
  offer_count?: number;
  rating?: { value?: number; count?: number };
}

const isType = (o: any, t: string) => o && (o["@type"] === t || (Array.isArray(o["@type"]) && o["@type"].includes(t)));
const short = (v: unknown) => (typeof v === "string" ? v.replace(/^https?:\/\/schema\.org\//, "") : undefined);
const nameOf = (v: any) => (typeof v === "string" ? v : v?.name);
const num = (v: unknown) => {
  if (v == null || v === "") return undefined;
  const s = String(v).trim();
  const n = /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : toNumber(s);
  return isFinite(n) ? Math.round(n * 100) / 100 : undefined;
};

/** Busca nodos Product en JSON-LD (incluye @graph y arreglos) y devuelve precio, moneda, disponibilidad, etc. */
export function extractProducts(jsonld: unknown[]): ProductInfo[] {
  const found: any[] = [];
  const offersOnly: any[] = [];
  const walk = (o: any) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (isType(o, "Product") || isType(o, "IndividualProduct") || isType(o, "ProductModel") || isType(o, "Car") || isType(o, "Vehicle")) found.push(o);
    else if ((isType(o, "Offer") || isType(o, "AggregateOffer")) && !found.length) offersOnly.push(o);
    if (o["@graph"]) walk(o["@graph"]);
    if (isType(o, "ItemList") && o.itemListElement) walk(o.itemListElement.map((e: any) => e.item ?? e));
  };
  walk(jsonld);
  const fromOffer = (p: any, offer: any): ProductInfo => {
    const o = Array.isArray(offer) ? offer[0] : offer ?? {};
    return {
      name: p?.name,
      brand: nameOf(p?.brand) ?? nameOf(p?.manufacturer),
      sku: p?.sku ?? p?.mpn,
      gtin: p?.gtin13 ?? p?.gtin ?? p?.gtin12 ?? p?.gtin14 ?? p?.gtin8,
      model: nameOf(p?.model),
      url: p?.url ?? o?.url,
      price: num(o?.price ?? o?.priceSpecification?.price),
      low_price: num(o?.lowPrice),
      high_price: num(o?.highPrice),
      price_currency: o?.priceCurrency ?? o?.priceSpecification?.priceCurrency,
      availability: short(o?.availability),
      condition: short(o?.itemCondition ?? p?.itemCondition),
      seller: nameOf(o?.seller),
      offer_count: num(o?.offerCount),
      rating: p?.aggregateRating ? { value: num(p.aggregateRating.ratingValue), count: num(p.aggregateRating.reviewCount ?? p.aggregateRating.ratingCount) } : undefined,
    };
  };
  const out = found.map((p) => fromOffer(p, p.offers));
  if (!out.length) for (const o of offersOnly) out.push(fromOffer(o.itemOffered ?? {}, o));
  // quitar campos vacíos
  return out
    .map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== "")) as ProductInfo)
    .filter((p) => p.name || p.price != null || p.low_price != null);
}

// ---------- obtener cualquier url (html, pdf, con o sin navegador) ----------
export type RenderMode = boolean | "auto";

export interface LoadedDocument {
  res: FetchResult;
  page: PageData;
  rendered: boolean;
  render_reason?: string;
  render_error?: string;
}

/** ¿El HTML crudo parece incompleto (bloqueo, app JS vacía, sin precio)? Entonces vale la pena abrirlo en navegador. */
function needsRender(res: FetchResult, page: PageData): string | null {
  if (BLOCK_STATUS.has(res.status)) return `HTTP ${res.status} (posible bloqueo anti-bot)`;
  if (res.status >= 400) return null; // 404 etc.: el navegador no lo arregla
  if (page.text.length < 800) return "poco texto en el HTML (página armada con JavaScript)";
  if (/captcha|are you a human|robot check|access denied|verifica que eres humano|cf-challenge|just a moment/i.test(page.text.slice(0, 3000)))
    return "página de verificación anti-bot";
  const products = extractProducts(page.jsonld);
  const hasPrice = products.some((p) => p.price != null || p.low_price != null) || extractPrices(page.text).length > 0;
  if (!hasPrice) return "no se encontró precio en el HTML crudo";
  return null;
}

export async function loadDocument(url: string, tor?: boolean, render: RenderMode = false): Promise<LoadedDocument> {
  const viaTor = tor ?? isOnion(url);
  // modo navegador forzado: no se descarga crudo primero (salvo PDFs)
  if (render === true && !/\.pdf($|\?)/i.test(url)) {
    const r = await renderPage(url, { tor: viaTor });
    const res: FetchResult = { url: r.url, status: r.status, contentType: "text/html", body: Buffer.from(r.html), viaTor };
    return { res, page: parseHtml(r.html, r.url), rendered: true, render_reason: "solicitado" };
  }
  const res = await fetchUrl(url, { tor: viaTor });
  if (res.contentType.includes("pdf") || /\.pdf($|\?)/i.test(url)) {
    const pdf = await pdfParse(res.body);
    return {
      res,
      rendered: false,
      page: { url: res.url, title: (pdf.info?.Title as string) ?? url, text: pdf.text, links: [], tables: [], kv: {}, jsonld: [] },
    };
  }
  const html = res.body.toString("utf8");
  if (!res.contentType.includes("html") && !html.trimStart().startsWith("<")) {
    return { res, rendered: false, page: { url: res.url, title: url, text: html, links: [], tables: [], kv: {}, jsonld: [] } };
  }
  const page = parseHtml(html, res.url);
  if (render === "auto") {
    const reason = needsRender(res, page);
    if (reason) {
      try {
        const r = await renderPage(url, { tor: viaTor });
        const rpage = parseHtml(r.html, r.url);
        // quedarse con la versión que tenga más información
        if (rpage.text.length >= page.text.length * 0.8 || rpage.jsonld.length > page.jsonld.length) {
          const rres: FetchResult = { url: r.url, status: r.status, contentType: "text/html", body: Buffer.from(r.html), viaTor };
          return { res: rres, page: rpage, rendered: true, render_reason: reason };
        }
        return { res, page, rendered: false, render_reason: reason, render_error: "el navegador no aportó más contenido" };
      } catch (e) {
        return { res, page, rendered: false, render_reason: reason, render_error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
      }
    }
  }
  return { res, page, rendered: false };
}

export function analyze(page: PageData, currency?: string) {
  const products = extractProducts(page.jsonld);
  const prices = [...pricesFromJsonLd(page.jsonld), ...extractPrices(page.text, currency ?? currencyFromDomain(page.url))];
  const main = products.find((p) => p.price != null || p.low_price != null) ?? products[0];
  return { product: main ?? null, other_products: products.length > 1 ? products.slice(0, 20) : undefined, prices: prices.slice(0, 50), specs: extractSpecs(page.text, page.kv) };
}
