import axios from "axios";
import { SocksProxyAgent } from "socks-proxy-agent";
import * as cheerio from "cheerio";

export const SEARXNG_URL = process.env.SEARXNG_URL ?? "http://localhost:8888";
export const TOR_PROXY = process.env.TOR_PROXY ?? "socks5h://127.0.0.1:9050";
const AHMIA_ONION = "http://juhanurmihxlp77nkq76byazcldy2hlmovfu2epvl5ankdibsot4csyd.onion";

const torAgent = new SocksProxyAgent(TOR_PROXY);
export const USER_AGENTS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:144.0) Gecko/20100101 Firefox/144.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
];
export const randomUA = () => USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** códigos que suelen indicar bloqueo anti-bot o saturación temporal */
export const BLOCK_STATUS = new Set([403, 429, 503, 520, 521, 522, 523, 524]);

export const isOnion = (url: string) => /\.onion(:\d+)?(\/|$)/i.test(new URL(url).host + "/");

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
  viaTor: boolean;
}

/** Descarga con user-agent rotativo y reintentos con pausa creciente ante bloqueos, respuestas vacías o errores de red. */
export const TOR_ENABLED = process.env.ENABLE_TOR === "1";

export async function fetchUrl(url: string, opts: { tor?: boolean; timeoutMs?: number; retries?: number } = {}): Promise<FetchResult> {
  const viaTor = opts.tor ?? isOnion(url);
  if (viaTor && !TOR_ENABLED) throw new Error("Tor desactivado (ENABLE_TOR=1 para habilitar)");
  const retries = opts.retries ?? 2;
  let last: FetchResult | null = null;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt ** 2 + Math.random() * 1000); // 1.5s, 6s (+ jitter)
    try {
      const res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: opts.timeoutMs ?? (viaTor ? 90_000 : 30_000),
        maxContentLength: 50 * 1024 * 1024,
        maxRedirects: 5,
        validateStatus: () => true,
        headers: {
          "User-Agent": randomUA(),
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,*/*;q=0.8",
          "Accept-Language": "es-MX,es;q=0.9,en-US;q=0.8,en;q=0.7",
          "Upgrade-Insecure-Requests": "1",
        },
        ...(viaTor ? { httpAgent: torAgent, httpsAgent: torAgent, proxy: false } : {}),
      });
      last = {
        url: res.request?.res?.responseUrl ?? url,
        status: res.status,
        contentType: String(res.headers["content-type"] ?? ""),
        body: Buffer.from(res.data),
        viaTor,
      };
      if (!BLOCK_STATUS.has(res.status) && last.body.length > 0) return last;
    } catch (e) {
      lastErr = e;
    }
  }
  if (last) return last; // se devuelve la última respuesta (aunque sea bloqueo) para que el llamador decida usar el navegador
  throw lastErr;
}

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  source: string;
  engine?: string;
}

export interface SearxOpts {
  categories?: string;
  language?: string;
  time_range?: string;
  pages?: number;
  engines?: string;
}

export async function searchClear(query: string, o: SearxOpts = {}): Promise<SearchHit[]> {
  const hits: SearchHit[] = [];
  for (let p = 1; p <= (o.pages ?? 1); p++) {
    const res = await axios.get(`${SEARXNG_URL}/search`, {
      timeout: 40_000,
      params: {
        q: query,
        format: "json",
        pageno: p,
        categories: o.categories,
        language: o.language,
        time_range: o.time_range,
        engines: o.engines,
      },
    });
    for (const r of res.data.results ?? []) {
      hits.push({ title: r.title, url: r.url, snippet: r.content ?? "", source: "clearweb", engine: r.engine });
    }
  }
  return dedupe(hits);
}

export async function searchDark(query: string): Promise<SearchHit[]> {
  // Ahmia pide un token oculto (anti-bot) que viene en su página principal
  const home = await fetchUrl(`${AHMIA_ONION}/`, { tor: true });
  const h$ = cheerio.load(home.body.toString("utf8"));
  const params = new URLSearchParams({ q: query });
  h$('form input[type="hidden"]').each((_, el) => {
    const n = h$(el).attr("name");
    if (n) params.set(n, h$(el).attr("value") ?? "");
  });
  const res = await fetchUrl(`${AHMIA_ONION}/search/?${params}`, { tor: true });
  const $ = cheerio.load(res.body.toString("utf8"));
  const hits: SearchHit[] = [];
  $("li.result").each((_, el) => {
    const a = $(el).find("h4 a").first();
    const cite = $(el).find("cite").first().text().trim();
    let url = cite ? (cite.startsWith("http") ? cite : `http://${cite}`) : "";
    const href = a.attr("href") ?? "";
    const m = href.match(/redirect_url=([^&]+)/);
    if (m) url = decodeURIComponent(m[1]);
    if (!url) return;
    hits.push({
      title: a.text().trim(),
      url,
      snippet: $(el).find("p").first().text().trim(),
      source: "darkweb",
      engine: "ahmia",
    });
  });
  return dedupe(hits);
}

function dedupe(h: SearchHit[]) {
  const seen = new Set<string>();
  return h.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
}
