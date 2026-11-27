// Navegador real (Chromium headless vía Playwright) para páginas que arman su contenido con JavaScript.
import type { Browser, BrowserContext } from "playwright";
import { randomUA, TOR_PROXY } from "./net.js";

let clearBrowser: Promise<Browser> | null = null;
let torBrowser: Promise<Browser> | null = null;

async function launch(tor: boolean): Promise<Browser> {
  const { chromium } = await import("playwright");
  return chromium.launch({
    headless: true,
    args: ["--disable-blink-features=AutomationControlled", "--no-sandbox"],
    // Chromium resuelve DNS a través del proxy SOCKS5, necesario para .onion
    ...(tor && { proxy: { server: TOR_PROXY.replace("socks5h://", "socks5://") } }),
  });
}

function getBrowser(tor: boolean) {
  if (tor) return (torBrowser ??= launch(true).catch((e) => ((torBrowser = null), Promise.reject(e))));
  return (clearBrowser ??= launch(false).catch((e) => ((clearBrowser = null), Promise.reject(e))));
}

export interface RenderResult {
  url: string;
  status: number;
  html: string;
}

export async function renderPage(url: string, opts: { tor?: boolean; waitMs?: number; timeoutMs?: number } = {}): Promise<RenderResult> {
  const browser = await getBrowser(!!opts.tor);
  const ua = randomUA();
  const ctx: BrowserContext = await browser.newContext({
    userAgent: ua,
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    viewport: { width: 1366, height: 900 },
    extraHTTPHeaders: { "Accept-Language": "es-MX,es;q=0.9,en-US;q=0.8" },
  });
  // ocultar la marca más obvia de automatización
  await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => undefined }));
  const page = await ctx.newPage();
  // no descargar imágenes, fuentes ni video: más rápido
  await page.route("**/*", (r) => (["image", "media", "font"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
  try {
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: opts.timeoutMs ?? (opts.tor ? 120_000 : 45_000) });
    // esperar a que la red se calme (precios cargados por XHR), sin bloquear para siempre
    await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {});
    // desplazar para disparar contenido perezoso (lazy-load)
    await page.evaluate(async () => {
      for (let y = 0; y < 4; y++) {
        window.scrollBy(0, window.innerHeight);
        await new Promise((r) => setTimeout(r, 300));
      }
    }).catch(() => {});
    if (opts.waitMs) await page.waitForTimeout(opts.waitMs);
    return { url: page.url(), status: resp?.status() ?? 0, html: await page.content() };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function closeBrowsers() {
  for (const b of [clearBrowser, torBrowser]) if (b) await (await b).close().catch(() => {});
}
