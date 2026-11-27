# Automatización CAD → BOM → Cotización · CAD-to-quote automation

[Español](#español) · [English](#english)

## Español

Herramientas que uso para pasar de un modelo de Fusion 360 a una cotización con precios reales y trazables.
Es el flujo detrás de [cnc-plasma-5x10](https://github.com/mmartel86/cnc-plasma-5x10) y [carbon-spoiler-mold-cam](https://github.com/mmartel86/carbon-spoiler-mold-cam).

```
Modelo Fusion 360 ──► fusion/ (geometría por script) ──► bom/ (explosión de insumos CSV)
                                                              │
                                    price-search/ (precio + fuente + fecha) ◄┘
                                                              │
                                                    Cotización / análisis de costos
```

| Carpeta | Qué hace |
|---|---|
| `fusion/` | Scripts de la API de Fusion 360 (Python): piñones involutos, cremalleras, poleas y bandas HTD 5M, guías HGR/HGH detalladas, chumaceras, cadenas portacables, eje Z con husillo, perfiles de ángulo y solera, barrenado de placas, superficies por loft. Se ejecutan desde un asistente de IA vía MCP o desde *Scripts y complementos*. |
| `bom/` | `extract_bom.py`: recorre el ensamble y genera la explosión de insumos (cuerpo, material, medidas, volumen, masa, cantidad) en CSV. |
| `price-search/` | Servidor MCP en TypeScript para consulta de precios: búsqueda con SearXNG (autoalojado), lectura de páginas con navegador real (Playwright) cuando la tienda bloquea, extracción de producto/precio/SKU (schema.org y selectores de tiendas), caché con **fecha de consulta e historial de precios**, API oficial de Mercado Libre (OAuth). |

### Por qué importa
- **Velocidad**: rediseñar el bastidor de la mesa de plasma (PTR → ángulo) y regenerar BOM y costo tomó minutos.
- **Trazabilidad**: cada precio guarda fuente y fecha, como exige una cotización seria (vigencia de precios).
- **Precisión**: las cantidades salen del modelo, no de una captura manual.

### Uso rápido (price-search)
```bash
cd price-search
cp .env.example .env                       # define SEARXNG_SECRET
cp searxng/settings.example.yml searxng/settings.yml
docker compose up -d                       # SearXNG en localhost:8888
npm install && npm run build
```
Se registra como servidor MCP (`node dist/index.js`). Uso responsable: pocas consultas por minuto, con reintentos y pausas; para Mercado Libre se prefiere su API oficial.

---

## English

Tools to go from a Fusion 360 model to a quote with traceable, real prices:
- `fusion/` – Fusion 360 API scripts that generate mechanical geometry (involute gears, racks, HTD pulleys and belts, linear rails, drag chains, structural profiles, hole patterns, lofted surfaces).
- `bom/` – exports a bill of materials (body, material, size, volume, mass, quantity) to CSV.
- `price-search/` – TypeScript MCP server for price lookup: self-hosted SearXNG search, headless-browser page rendering, product/price extraction, price cache with check date and history, official Mercado Libre API.

**Autor / Author:** Marco Rodríguez · Ensenada, B.C., México
