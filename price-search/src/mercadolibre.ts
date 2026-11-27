// Conector oficial a la API de Mercado Libre (OAuth). Guarda credenciales en secrets/mercadolibre.json (permisos 600).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import axios from "axios";

const API = "https://api.mercadolibre.com";
const SECRETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "secrets");
const FILE = path.join(SECRETS_DIR, "mercadolibre.json");

/** dominio de autorización por país (MLM = México) */
const AUTH_HOST: Record<string, string> = {
  MLM: "auth.mercadolibre.com.mx", MLA: "auth.mercadolibre.com.ar", MLB: "auth.mercadolivre.com.br", MCO: "auth.mercadolibre.com.co",
  MLC: "auth.mercadolibre.cl", MPE: "auth.mercadolibre.com.pe", MLU: "auth.mercadolibre.com.uy",
};

interface Creds {
  client_id: string;
  client_secret: string;
  redirect_uri?: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: number; // epoch ms
  user_id?: number;
}

function read(): Creds | null {
  // variables de entorno tienen prioridad (útil para Claude Desktop "env")
  const env = process.env;
  try {
    const f: Creds = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return { ...f, ...(env.ML_CLIENT_ID && { client_id: env.ML_CLIENT_ID }), ...(env.ML_CLIENT_SECRET && { client_secret: env.ML_CLIENT_SECRET }) };
  } catch {
    if (env.ML_CLIENT_ID && env.ML_CLIENT_SECRET) return { client_id: env.ML_CLIENT_ID, client_secret: env.ML_CLIENT_SECRET, refresh_token: env.ML_REFRESH_TOKEN };
    return null;
  }
}

function write(c: Creds) {
  fs.mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
  fs.chmodSync(FILE, 0o600);
}

async function tokenRequest(params: Record<string, string>) {
  const res = await axios.post(`${API}/oauth/token`, new URLSearchParams(params).toString(), {
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    validateStatus: () => true,
    timeout: 20_000,
  });
  if (res.status !== 200) throw new Error(`Mercado Libre OAuth ${res.status}: ${res.data?.message ?? res.data?.error ?? JSON.stringify(res.data)}`);
  return res.data as { access_token: string; refresh_token?: string; expires_in: number; user_id?: number };
}

function store(c: Creds, t: Awaited<ReturnType<typeof tokenRequest>>) {
  const updated: Creds = { ...c, access_token: t.access_token, refresh_token: t.refresh_token ?? c.refresh_token, expires_at: Date.now() + (t.expires_in - 120) * 1000, user_id: t.user_id ?? c.user_id };
  write(updated);
  return updated;
}

export function authUrl(client_id: string, redirect_uri: string, site = "MLM") {
  return `https://${AUTH_HOST[site] ?? AUTH_HOST.MLM}/authorization?response_type=code&client_id=${encodeURIComponent(client_id)}&redirect_uri=${encodeURIComponent(redirect_uri)}`;
}

/** Paso 1: guardar client_id/secret y devolver URL de autorización. Paso 2: con `code`, canjearlo por tokens. */
export async function setup(o: { client_id?: string; client_secret?: string; redirect_uri?: string; code?: string; site?: string }) {
  const prev = read();
  const c: Creds = {
    ...(prev ?? ({} as Creds)),
    ...(o.client_id && { client_id: o.client_id }),
    ...(o.client_secret && { client_secret: o.client_secret }),
    ...(o.redirect_uri && { redirect_uri: o.redirect_uri }),
  };
  if (!c.client_id || !c.client_secret) throw new Error("Faltan client_id y client_secret (los ves en developers.mercadolibre.com.mx > Mis aplicaciones).");
  write(c);
  if (o.code) {
    if (!c.redirect_uri) throw new Error("Falta redirect_uri (debe ser idéntica a la configurada en tu app).");
    const code = o.code.includes("code=") ? new URL(o.code).searchParams.get("code")! : o.code;
    const t = await tokenRequest({ grant_type: "authorization_code", client_id: c.client_id, client_secret: c.client_secret, code, redirect_uri: c.redirect_uri });
    const s = store(c, t);
    return { status: "conectado", user_id: s.user_id, expira: new Date(s.expires_at!).toISOString(), nota: "El token se renueva solo con el refresh_token." };
  }
  // intento sin redirección (client_credentials); si la app no lo permite, se pide autorizar en el navegador
  try {
    const t = await tokenRequest({ grant_type: "client_credentials", client_id: c.client_id, client_secret: c.client_secret });
    store(c, t);
    return { status: "conectado (client_credentials)", nota: "Token de aplicación; se renueva solo." };
  } catch (e) {
    if (!c.redirect_uri) return { status: "falta_redirect_uri", detalle: (e as Error).message, siguiente: "Llama de nuevo con redirect_uri (la misma que pusiste en tu app, p. ej. https://www.google.com)." };
    return {
      status: "autoriza_en_navegador",
      url: authUrl(c.client_id, c.redirect_uri, o.site),
      siguiente: "Abre la URL, inicia sesión y acepta. Te redirige a tu redirect_uri con ?code=TG-... ; pásame esa URL completa (o el code) como 'code'. El code caduca en ~10 minutos.",
    };
  }
}

export function status() {
  const c = read();
  if (!c) return { configurado: false };
  return {
    configurado: true,
    client_id: c.client_id,
    redirect_uri: c.redirect_uri,
    tiene_token: !!c.access_token,
    tiene_refresh_token: !!c.refresh_token,
    expira: c.expires_at ? new Date(c.expires_at).toISOString() : null,
  };
}

async function token(): Promise<string> {
  let c = read();
  if (!c) throw new Error("Mercado Libre no está configurado. Usa la herramienta mercadolibre_setup con tu client_id y client_secret.");
  if (process.env.ML_ACCESS_TOKEN) return process.env.ML_ACCESS_TOKEN;
  if (c.access_token && c.expires_at && Date.now() < c.expires_at) return c.access_token;
  if (c.refresh_token) {
    c = store(c, await tokenRequest({ grant_type: "refresh_token", client_id: c.client_id, client_secret: c.client_secret, refresh_token: c.refresh_token }));
    return c.access_token!;
  }
  try {
    c = store(c, await tokenRequest({ grant_type: "client_credentials", client_id: c.client_id, client_secret: c.client_secret }));
    return c.access_token!;
  } catch {
    throw new Error("El token de Mercado Libre expiró y no hay refresh_token. Vuelve a correr mercadolibre_setup para autorizar.");
  }
}

async function api(p: string, params?: Record<string, unknown>) {
  const doReq = async () =>
    axios.get(`${API}${p}`, { params, headers: { Authorization: `Bearer ${await token()}` }, validateStatus: () => true, timeout: 25_000 });
  let res = await doReq();
  if (res.status === 401) {
    // token invalidado antes de tiempo: forzar renovación
    const c = read();
    if (c) write({ ...c, expires_at: 0 });
    res = await doReq();
  }
  if (res.status >= 400) throw new Error(`Mercado Libre API ${res.status} en ${p}: ${res.data?.message ?? JSON.stringify(res.data).slice(0, 300)}`);
  return res.data;
}

export interface MLSearch {
  query: string;
  site?: string;
  limit?: number;
  offset?: number;
  condition?: "new" | "used";
  sort?: "relevance" | "price_asc" | "price_desc";
  price_min?: number;
  price_max?: number;
  category?: string;
}

export async function search(o: MLSearch) {
  const params: Record<string, unknown> = { q: o.query, limit: Math.min(o.limit ?? 20, 50), offset: o.offset ?? 0 };
  if (o.condition) params.condition = o.condition;
  if (o.sort) params.sort = o.sort;
  if (o.category) params.category = o.category;
  if (o.price_min != null || o.price_max != null) params.price = `${o.price_min ?? "*"}-${o.price_max ?? "*"}`;
  const d = await api(`/sites/${o.site ?? "MLM"}/search`, params);
  return {
    total: d.paging?.total,
    offset: d.paging?.offset,
    results: (d.results ?? []).map((r: any) => ({
      id: r.id,
      title: r.title,
      price: r.price,
      original_price: r.original_price ?? undefined,
      currency: r.currency_id,
      condition: r.condition,
      available_quantity: r.available_quantity,
      sold_quantity: r.sold_quantity,
      free_shipping: r.shipping?.free_shipping,
      full: r.shipping?.logistic_type === "fulfillment",
      seller: r.seller?.nickname ?? r.seller?.id,
      seller_id: r.seller?.id,
      official_store: r.official_store_name ?? undefined,
      location: [r.address?.city_name, r.address?.state_name].filter(Boolean).join(", ") || undefined,
      permalink: r.permalink,
      brand: r.attributes?.find((a: any) => a.id === "BRAND")?.value_name,
      model: r.attributes?.find((a: any) => a.id === "MODEL")?.value_name,
    })),
    filters_available: (d.available_filters ?? []).map((f: any) => f.id),
  };
}

/** Detalle de una publicación: atributos técnicos (ficha), estado, garantía, descripción. */
export async function item(id: string, withDescription = true) {
  const d = await api(`/items/${id}`);
  let description: string | undefined;
  if (withDescription) description = await api(`/items/${id}/description`).then((x) => x.plain_text, () => undefined);
  return {
    id: d.id,
    title: d.title,
    price: d.price,
    original_price: d.original_price ?? undefined,
    currency: d.currency_id,
    condition: d.condition,
    status: d.status,
    available_quantity: d.available_quantity,
    sold_quantity: d.sold_quantity,
    warranty: d.warranty,
    free_shipping: d.shipping?.free_shipping,
    seller_id: d.seller_id,
    location: [d.seller_address?.city?.name, d.seller_address?.state?.name].filter(Boolean).join(", ") || undefined,
    permalink: d.permalink,
    attributes: Object.fromEntries((d.attributes ?? []).filter((a: any) => a.value_name).map((a: any) => [a.name, a.value_name])),
    description: description?.slice(0, 4000),
  };
}
