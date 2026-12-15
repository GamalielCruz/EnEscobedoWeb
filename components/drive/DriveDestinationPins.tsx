/**
 * Pines de destino del mapa (Fase 4).
 *
 * MISMA filosofía que los buckets de icono del marcador del conductor (H1,
 * Fase 3 LOCKED): todos los data-URIs y el HTML de cada variante se pre-generan
 * UNA vez a nivel módulo y el swap standard→arriving es SOLO un cambio de
 * referencia (evento de etapa). Cero construcción por render, cero
 * asignaciones en tiempo de navegación.
 *
 * Con Mapbox el "icono" es HTML (imagen). El DESTINO (entrega al cliente)
 * mantiene el pin rojo de marca #EB1902, sin etiqueta en caja encima (el
 * nombre del negocio y la dirección ya viven en la hoja de ruta); el ORIGEN
 * (recolección en tienda) usa un badge circular con el logo del negocio, para
 * que la ruta muestre de un golpe dónde empieza y dónde termina.
 */

type PinKind = "store" | "dest";

/** Rojo de la identidad visual de ElMenu (mismo BRAND_RED del tema). */
const PIN_COLOR = "#EB1902";

/** Tamaños de pantalla del pin (el trazo SVG escala nítido desde el viewBox 28). */
const PIN_SIZE_STANDARD = 40;
const PIN_SIZE_ARRIVING = 54;

/** Trazo original de la página (28×28), sin tocar: shape probado visualmente. */
const PIN_BODY =
  'M14 2C9.03 2 5 6.03 5 11c0 6.75 9 15 9 15s9-8.25 9-15c0-4.97-4.03-9-9-9z';

function pinSvg(emphasize: boolean): string {
  // Aro de énfasis alrededor de la cabeza del pin (coordenadas del viewBox 28).
  const ring = emphasize
    ? '<circle cx="14" cy="11" r="10" fill="none" stroke="' + PIN_COLOR + '" stroke-opacity="0.35" stroke-width="2"/>'
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
    ring +
    `<path fill="${PIN_COLOR}" d="${PIN_BODY}"/>` +
    `<circle cx="14" cy="11" r="3" fill="white"/>` +
    `</svg>`
  );
}

export type DestinationPinVariant = {
  /** `<img>` del pin ya escalado (40px o 54px). */
  iconHtml: string;
};

function imageHtml(emphasize: boolean): string {
  const size = emphasize ? PIN_SIZE_ARRIVING : PIN_SIZE_STANDARD;
  const svg = pinSvg(emphasize);
  return `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}" width="${size}" height="${size}" alt="" style="display:block" />`;
}

function buildVariants(): {
  standard: DestinationPinVariant;
  arriving: DestinationPinVariant;
} {
  return {
    standard: { iconHtml: imageHtml(false) },
    arriving: { iconHtml: imageHtml(true) },
  };
}

// Construcción única a nivel módulo; posteriores llamadas reutilizan referencia.
const variants = buildVariants();
const cache = {
  store: variants,
  dest: variants,
};

export function getDestinationPinVariants(): {
  store: { standard: DestinationPinVariant; arriving: DestinationPinVariant };
  dest: { standard: DestinationPinVariant; arriving: DestinationPinVariant };
} {
  return cache;
}

// ── Origen del trayecto: badge con el logo del negocio ──────────────
//
// El pin de destino (rojo, con pie) y el del origen eran el MISMO dibujo: en
// la ruta no se distinguía dónde empieza y dónde termina. El origen pasa a un
// badge circular con el logo del restaurante (o el de mandados), centrado en
// la coordenada: dos formas distintas, lectura inmediata.

const START_SIZE_STANDARD = 40;
const START_SIZE_ARRIVING = 52;

/** Glifo de respaldo (tienda) cuando el negocio no tiene logo. */
const STORE_GLYPH =
  '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/>' +
  '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>' +
  '<path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/>' +
  '<path d="M2 7h20"/>';

/** Cache por logo: el HTML se construye una vez por URL y se reutiliza. */
const startPinCache = new Map<string, string>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Badge circular del PUNTO DE PARTIDA: logo del restaurante, logo de mandados
 * (PNG con transparencia → `contain`) o glifo de tienda si no hay logo.
 * `emphasize` conserva el énfasis de llegada (badge más grande + aro rojo).
 */
export function storeStartPinHtml(
  logoUrl: string | null,
  options: { contain?: boolean; emphasize?: boolean } = {}
): string {
  const contain = options.contain === true;
  const emphasize = options.emphasize === true;
  const key = `${logoUrl ?? ""}|${contain ? 1 : 0}|${emphasize ? 1 : 0}`;
  const cached = startPinCache.get(key);
  if (cached) return cached;

  const size = emphasize ? START_SIZE_ARRIVING : START_SIZE_STANDARD;
  const ring = emphasize
    ? `box-shadow:0 0 0 3px rgba(235,25,2,0.35),0 1px 5px rgba(0,0,0,0.3);`
    : `box-shadow:0 1px 5px rgba(0,0,0,0.3);`;
  const inner = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="" style="width:100%;height:100%;object-fit:${contain ? "contain" : "cover"};display:block${contain ? ";padding:3px" : ""}" />`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(size * 0.5)}" height="${Math.round(size * 0.5)}" viewBox="0 0 24 24" fill="none" stroke="${PIN_COLOR}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${STORE_GLYPH}</svg>`;

  const html =
    `<div style="width:${size}px;height:${size}px;border-radius:9999px;` +
    `background:#ffffff;border:2px solid #ffffff;overflow:hidden;` +
    `display:flex;align-items:center;justify-content:center;${ring}">` +
    inner +
    `</div>`;

  startPinCache.set(key, html);
  return html;
}

/**
 * HTML final del marcador: pin directo, con el pie apoyado en la coordenada
 * (anchor "bottom" en Mapbox). Sin etiqueta encima.
 */
export function destinationPinHtml(variant: DestinationPinVariant): string {
  return (
    `<div style="display:flex;flex-direction:column;align-items:center;line-height:1">` +
    variant.iconHtml +
    `</div>`
  );
}

/** Resetea el cache (map unmount / reset). No toca referencias ya asignadas. */
export function resetDestinationPins(): void {
  // El cache es constante (HTML inmutable): nada que liberar. Se mantiene la
  // exportación para no romper el ciclo de limpieza de la página del driver.
}
