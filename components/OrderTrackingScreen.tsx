"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Bike,
  CheckCircle2,
  House,
  Loader2,
  MapPin,
  Phone,
  Star,
  Store,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useOrderTracking } from "@/hooks/useOrderTracking";
import type { RestaurantState } from "@/hooks/useOrderTracking";
import type { CustomerTrackingPhase } from "@/lib/order-tracking";
import { mapboxDirections, type MapboxPoint } from "@/lib/mapbox";
import type { MapboxMapMarker } from "@/components/map/MapboxMap";
import { RatingSection } from "@/components/ratings/RatingSection";
import { PickupPreparationDiagram } from "@/components/PickupPreparationDiagram";

// ────────────────────────────────────────────────────────────────────
// Pantalla de seguimiento del pedido (experiencia del cliente, estilo Uber).
//
// Jerarquía: 1) estado principal (fase), 2) barra de espera, 3) repartidor
// una vez asignado, 4) card plegable de detalles, 5) acciones discretas.
// Sin cronómetros con números, sin estados técnicos, sin datos de
// repartidores aún no asignados. Mismo lenguaje visual que las cards del
// app del repartidor: superficies limpias, navy #09193B, un solo acento.
// ────────────────────────────────────────────────────────────────────

const NAVY = "#09193B";
const BRAND = "#eb1902";

/**
 * Mapa de la ubicación del repartidor: se carga solo al abrir el panel, para
 * no arrastrar Mapbox GL en cada visita a la pantalla del cliente.
 */
const DriverLocationMap = dynamic(
  () => import("@/components/map/MapboxMap").then((mod) => mod.MapboxMap),
  { ssr: false }
);

/** Ciclos de sondeo lentos (~20 s) antes del aviso de espera prolongada. */
const PROLONGED_AFTER_CYCLES = 6;

/** Ventana de búsqueda de repartidor: 15 minutos que se agotan en vivo. */
const SEARCH_WINDOW_MS = 15 * 60 * 1000;

function formatRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Barra + temporizador de la búsqueda: arranca en 15:00 al abrir la pantalla
 * y el ancho y el tiempo restante bajan con el reloj hasta 0.
 */
function SearchCountdown({ active }: { active: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  const mountedAtRef = useRef<number | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
    setNow(mountedAtRef.current);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining =
    mountedAtRef.current != null && now != null
      ? Math.max(0, mountedAtRef.current + SEARCH_WINDOW_MS - now)
      : SEARCH_WINDOW_MS;
  const percent = active ? (remaining / SEARCH_WINDOW_MS) * 100 : 0;

  return (
    <div>
      <div
        className="h-1.5 w-full overflow-hidden bg-gray-100"
        role="progressbar"
        aria-label="Tiempo restante de búsqueda"
        aria-valuemin={0}
        aria-valuemax={15}
        aria-valuenow={Math.ceil(remaining / 60000)}
      >
        <div
          className="relative h-full overflow-hidden bg-[#09193B] transition-[width] duration-1000 ease-linear"
          style={{ width: `${percent}%` }}
        >
          <span className="tracking-bar-shine" aria-hidden />
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] font-black uppercase tracking-wide text-gray-400">
        Tiempo restante{" "}
        <span className="font-mono text-sm text-[#09193B]">{formatRemaining(remaining)}</span>
      </p>
    </div>
  );
}

/**
 * Etapas del trayecto en versión vectorial, en el orden real del recorrido:
 * el repartidor acepta, llega al comercio y luego al domicilio. Sustituye la
 * frase "Tu repartidor ha aceptado el pedido / Irá por tu pedido y lo verás
 * aquí en el mapa." por un recorrido de un vistazo.
 */

/** Paso actual por fase: asignado → en el comercio → en camino al domicilio. */
const ROUTE_STEP_BY_PHASE: Partial<Record<CustomerTrackingPhase, number>> = {
  accepted: 0,
  pickup_arrival: 1,
  en_route: 2,
};

/** Colores del paso del restaurante según su estado de preparación. */
const RESTAURANT_STATE_STYLE: Record<
  RestaurantState,
  { label: string; box: string; text: string }
> = {
  received: {
    label: "Recibido",
    box: "border-gray-200 bg-white text-gray-300",
    text: "text-gray-400",
  },
  preparing: {
    label: "En preparación",
    box: "border-amber-500 bg-amber-500 text-white",
    text: "text-amber-600",
  },
  ready: {
    label: "Listo",
    box: "border-[#eb1902] bg-[#eb1902] text-white",
    text: "text-[#eb1902]",
  },
  picked_up: {
    label: "Recogido",
    box: "border-[#09193B] bg-[#09193B] text-white",
    text: "text-[#09193B]",
  },
};

/**
 * Proporción del tramo repartidor → restaurante ya "recorrida": se tiñe de
 * rojo a medida que el repartidor se acerca al comercio según su ubicación reportada.
 */
function approachProgress(
  phase: CustomerTrackingPhase,
  progress: number | null | undefined
): number {
  if (phase !== "accepted") return 1;
  if (typeof progress !== "number") return 0;
  return Math.min(1, Math.max(0, progress));
}

function RouteSteps({
  phase,
  label,
  restaurantState,
  driverApproachProgress,
  driverOpen,
  onDriverClick,
}: {
  phase: CustomerTrackingPhase;
  label: string;
  restaurantState: RestaurantState;
  driverApproachProgress: number | null | undefined;
  driverOpen: boolean;
  onDriverClick: () => void;
}) {
  const current = ROUTE_STEP_BY_PHASE[phase] ?? 0;
  const restaurant = RESTAURANT_STATE_STYLE[restaurantState];
  const approach = approachProgress(phase, driverApproachProgress);
  const driverActive = current === 0;
  const homeActive = current === 2;

  return (
    <div className="relative flex items-start">
      {/* La fase sigue siendo legible para lectores de pantalla. */}
      <p className="sr-only">{label}</p>
      {/* Carril gris y tramo de aproximación que se pinta de rojo. */}
      <span
        className="absolute top-[21px] h-0.5 bg-gray-200"
        style={{ left: "16.6667%", right: "16.6667%" }}
        aria-hidden
      />
      <span
        className="absolute top-[21px] h-0.5 bg-[#eb1902] transition-[width] duration-700 ease-out"
        style={{ left: "16.6667%", width: `calc(${approach} * (100% / 3))` }}
        aria-hidden
      />

      {/* Repartidor: al tocarlo se abre su ubicación. */}
      <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
        <button
          type="button"
          onClick={onDriverClick}
          aria-expanded={driverOpen}
          aria-label="Ver ubicación del repartidor"
          title="Ver ubicación del repartidor"
          className={`flex h-11 w-11 items-center justify-center border-2 transition-colors ${
            driverActive
              ? "border-[#eb1902] bg-[#eb1902] text-white hover:bg-[#c11300]"
              : "border-[#09193B] bg-[#09193B] text-white hover:bg-[#132a5e]"
          }`}
        >
          <Bike className="h-5 w-5" strokeWidth={2.25} />
        </button>
        <span
          className={`text-center text-[10px] font-black uppercase leading-tight tracking-[0.16em] ${
            driverActive ? "text-[#eb1902]" : "text-[#09193B]"
          }`}
        >
          Repartidor
        </span>
      </div>

      {/* Restaurante: su color cuenta el estado de preparación. */}
      <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
        <div
          className={`flex h-11 w-11 items-center justify-center border-2 ${restaurant.box}`}
        >
          <Store className="h-5 w-5" strokeWidth={2.25} />
        </div>
        <span className="text-center text-[10px] font-black uppercase leading-tight tracking-[0.16em] text-[#09193B]">
          Restaurante
        </span>
        <span
          className={`-mt-1 text-center text-[9px] font-black uppercase tracking-[0.14em] ${restaurant.text}`}
        >
          {restaurant.label}
        </span>
      </div>

      {/* Casa: destino final. */}
      <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
        <div
          className={`flex h-11 w-11 items-center justify-center border-2 ${
            homeActive
              ? "border-[#eb1902] bg-[#eb1902] text-white"
              : "border-gray-200 bg-white text-gray-300"
          }`}
        >
          <House className="h-5 w-5" strokeWidth={2.25} />
        </div>
        <span
          className={`text-center text-[10px] font-black uppercase leading-tight tracking-[0.16em] ${
            homeActive ? "text-[#eb1902]" : "text-gray-400"
          }`}
        >
          Tu casa
        </span>
      </div>
    </div>
  );
}

/** Trazos de los iconos que se dibujan dentro del mapa (SVG en línea). */
const MAP_ICON = {
  bike: '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
  store:
    '<path d="m3 9 1.5-5h15L21 9"/><path d="M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>',
  house:
    '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .8-1.5l7-6a2 2 0 0 1 2.4 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
} as const;

/**
 * Insignia cuadrada del mapa con el mismo lenguaje que RouteSteps (cuadro de
 * 2 px, sin esquinas redondeadas) para que el inicio y el final de la ruta se
 * reconozcan de un vistazo.
 */
function mapBadge(icon: string, background: string, color: string): string {
  return (
    '<div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;' +
    `background:${background};border:2px solid #fff;box-shadow:0 2px 8px rgba(9,25,59,0.28)">` +
    `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="${color}" ` +
    'stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">' +
    `${icon}</svg></div>`
  );
}

/** Distancia aproximada en metros entre dos puntos (para el patrón de guiones). */
function segmentMeters(a: MapboxPoint, b: MapboxPoint): number {
  const metersPerLat = 111320;
  const metersPerLng =
    111320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lat - a.lat) * metersPerLat, (b.lng - a.lng) * metersPerLng);
}

/**
 * Divide la ruta en guiones separados y desplaza el patrón con `phase` (0-1),
 * de modo que al avanzar la fase los guiones caminan hacia el destino. Se usa
 * geometría real: `line-dasharray` de Mapbox se hornea en el atlas del tile y
 * animarlo provoca parpadeos.
 */
function dashSegments(path: MapboxPoint[], phase: number): MapboxPoint[][] {
  if (path.length < 2) return [];

  const legs: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const meters = segmentMeters(path[i - 1], path[i]);
    legs.push(meters);
    total += meters;
  }
  if (total <= 0) return [];

  // Número fijo de periodos por ruta: como el mapa encuadra el trayecto
  // completo, el tamaño en pantalla se mantiene igual sea de 300 m o 20 km.
  const period = Math.max(total / 38, 1);
  const dash = period * 0.55;

  const pointAt = (distance: number): MapboxPoint => {
    let remaining = Math.max(0, Math.min(distance, total));
    for (let i = 0; i < legs.length; i++) {
      if (remaining <= legs[i] || i === legs.length - 1) {
        const ratio = legs[i] > 0 ? remaining / legs[i] : 0;
        return {
          lat: path[i].lat + (path[i + 1].lat - path[i].lat) * ratio,
          lng: path[i].lng + (path[i + 1].lng - path[i].lng) * ratio,
        };
      }
      remaining -= legs[i];
    }
    return path[path.length - 1];
  };

  const offset = ((phase % 1) + 1) % 1;
  const segments: MapboxPoint[][] = [];
  for (let start = offset * period; start < total; start += period) {
    const end = Math.min(start + dash, total);
    if (end - start < 0.5) continue;
    const segment: MapboxPoint[] = [pointAt(start)];
    let walked = 0;
    for (let i = 1; i < path.length; i++) {
      walked += legs[i - 1];
      if (walked > start && walked < end) segment.push(path[i]);
      if (walked >= end) break;
    }
    segment.push(pointAt(end));
    segments.push(segment);
  }
  return segments;
}

/**
 * Mapa del repartidor con la ruta punteada en movimiento. Se aísla en su
 * propio componente para que el avance de los guiones no re-renderice la
 * tarjeta completa del pedido.
 */
function DriverRouteMap({
  driver,
  destination,
  route,
  markers,
}: {
  driver: MapboxPoint;
  destination: MapboxPoint | null;
  route: MapboxPoint[];
  markers: MapboxMapMarker[];
}) {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (route.length < 2) return;
    const timer = window.setInterval(() => {
      setPhase((value) => (value + 0.02) % 1);
    }, 160);
    return () => window.clearInterval(timer);
  }, [route]);

  const dashes = useMemo(() => dashSegments(route, phase), [route, phase]);

  return (
    <DriverLocationMap
      center={driver}
      zoom={15}
      markers={markers}
      lines={
        dashes.length > 0
          ? [
              {
                id: "driver-route",
                points: route,
                segments: dashes,
                color: BRAND,
                width: 4,
              },
            ]
          : []
      }
      fitPoints={destination ? [driver, destination] : undefined}
      fitMaxZoom={15}
      className="h-44 w-full"
    />
  );
}

function DriverAvatar({ foto, nombre }: { foto: unknown; nombre: string | null }) {
  const src =
    typeof foto === "object" && foto !== null && "asset" in foto
      ? (foto as { asset?: { url?: string } }).asset?.url
      : null;
  if (src) {
    return (
      <Image
        src={src}
        alt={nombre ? `Foto de ${nombre}` : "Repartidor"}
        width={56}
        height={56}
        className="h-14 w-14 object-cover"
      />
    );
  }
  const initial = (nombre ?? "R").trim().charAt(0).toUpperCase();
  return (
    <div
      className="flex h-14 w-14 items-center justify-center text-lg font-black text-white"
      style={{ backgroundColor: NAVY }}
      aria-hidden
    >
      {initial}
    </div>
  );
}

export default function OrderTrackingScreen({
  orderNumber,
  embedded = false,
}: {
  orderNumber: string;
  /** Sin shell de página completa: se monta dentro de /orders. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const { state, fetchState, notFound } = useOrderTracking(orderNumber);
  const [metaOpen, setMetaOpen] = useState(false);
  const [driverLocationOpen, setDriverLocationOpen] = useState(false);
  const [driverRoute, setDriverRoute] = useState<MapboxPoint[]>([]);
  const routeRequestRef = useRef(0);
  const routeRequestedAtRef = useRef(0);
  const routeDestinationKeyRef = useRef("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelledDone, setCancelledDone] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const slowCyclesRef = useRef(0);
  const previousPhaseRef = useRef<CustomerTrackingPhase | null>(null);

  // Contador de ciclos lentos para el aviso de espera prolongada. Solo aplica
  // mientras phase === "searching"; cualquier asignación lo reinicia.
  useEffect(() => {
    if (state?.phase === "searching") {
      slowCyclesRef.current += 1;
    } else {
      slowCyclesRef.current = 0;
    }
  }, [state?.phase, state?.updatedAt]);

  // Anuncio accesible SOLO al cambiar de fase (texto vivo pequeño; la
  // animación de la barra nunca es el único canal de información).
  useEffect(() => {
    const previous = previousPhaseRef.current;
    const current = state?.phase ?? null;
    if (current && current !== previous) {
      previousPhaseRef.current = current;
      if (previous !== null) {
        setAnnouncement(state?.phaseLabel ?? "");
      }
    }
  }, [state?.phase, state?.phaseLabel]);

  const phase = state?.phase ?? "searching";
  const isSearch = phase === "searching";
  // Recogida en tienda: mientras se prepara, el estado se cuenta con el
  // diagrama (pedido → preparando → listo) en vez de una frase de espera.
  const showPickupDiagram =
    Boolean(state?.isPickup) &&
    phase !== "delivered" &&
    state?.restaurantState !== "ready" &&
    state?.restaurantState !== "picked_up";

  useEffect(() => {
    const origin = state?.driverLocation;
    const destination = state?.routeDestination;
    if (!driverLocationOpen || !origin || !destination) {
      routeRequestRef.current += 1;
      routeRequestedAtRef.current = 0;
      routeDestinationKeyRef.current = "";
      setDriverRoute([]);
      return;
    }

    const destinationKey = `${destination.lat},${destination.lng}`;
    const now = Date.now();
    if (
      destinationKey === routeDestinationKeyRef.current &&
      now - routeRequestedAtRef.current < 20_000
    ) {
      return;
    }

    routeRequestedAtRef.current = now;
    routeDestinationKeyRef.current = destinationKey;
    const requestId = ++routeRequestRef.current;
    void mapboxDirections(
      { lat: origin.lat, lng: origin.lng },
      destination,
      { profile: "driving-traffic", language: "es", steps: false }
    ).then((route) => {
      if (requestId === routeRequestRef.current) {
        setDriverRoute(route?.path ?? []);
      }
    });
  }, [driverLocationOpen, state?.driverLocation, state?.routeDestination]);
  const showProlonged = isSearch && slowCyclesRef.current >= PROLONGED_AFTER_CYCLES;
  const prolongedCopy = showProlonged
    ? state?.prolonged ?? {
        message: "La búsqueda está tardando más de lo normal",
        hint: "Seguimos buscando por ti. También puedes cancelar tu pedido si prefieres.",
      }
    : null;

  // Mismos productos repetidos se agrupan en una sola línea (2 x Pepperoni)
  // en lugar de repetir el artículo una vez por unidad.
  const items = useMemo(() => {
    const grouped = new Map<string, { name: string; quantity: number; image: string | null }>();
    for (const item of state?.summary.items ?? []) {
      const key = item.name.trim().toLowerCase();
      const current = grouped.get(key);
      if (current) {
        current.quantity += item.quantity;
      } else {
        grouped.set(key, {
          name: item.name,
          quantity: item.quantity,
          image: item.image ?? null,
        });
      }
    }
    return Array.from(grouped.values());
  }, [state?.summary.items]);

  const createdAt = state?.createdAt ? new Date(state.createdAt) : null;
  const createdLabel =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? `${createdAt.toLocaleDateString("es-MX")} · ${createdAt.toLocaleTimeString("es-MX", {
          hour: "2-digit",
          minute: "2-digit",
        })}`
      : null;

  const handleCancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "customer_cancelled_from_tracking" }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "No pudimos cancelar tu pedido.");
      }
      setConfirmCancel(false);
      setCancelledDone(true);
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : "No pudimos cancelar tu pedido.");
    } finally {
      setCancelling(false);
    }
  };

  // ── Estados sin datos ──────────────────────────────────────────────
  if (notFound) {
    return (
      <div
        className={
          embedded
            ? "flex flex-col items-center justify-center px-2 py-4"
            : "flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4"
        }
      >
        <div className="w-full max-w-md border-2 border-gray-200 bg-white p-8 text-center">
          <MapPin className="mx-auto h-10 w-10 text-gray-300" />
          <h1 className="mt-4 text-xl font-black" style={{ color: NAVY }}>
            Pedido no encontrado
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Verifica el enlace o consulta tus pedidos desde tu cuenta.
          </p>
          <button
            onClick={() => router.push("/orders")}
            className="mt-6 w-full px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
            style={{ backgroundColor: BRAND }}
          >
            Ver mis pedidos
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div
        className={
          embedded
            ? "flex items-center justify-center py-8"
            : "flex min-h-screen items-center justify-center bg-gray-50"
        }
      >
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (cancelledDone || phase === "cancelled") {
    return (
      <div
        className={
          embedded
            ? "flex flex-col items-center justify-center px-2 py-4"
            : "flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4"
        }
      >
        <div className="ui-enter w-full max-w-md border-2 border-gray-200 bg-white p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
            <CheckCircle2 className="h-7 w-7 text-gray-500" />
          </div>
          <h1 className="mt-4 text-xl font-black" style={{ color: NAVY }}>
            Pedido cancelado
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            {state.paymentStatus === "requires_refund"
              ? "Tu pago fue registrado y el reembolso se procesará automáticamente."
              : "Tu pedido fue cancelado. Puedes volver a pedir cuando quieras."}
          </p>
          <button
            onClick={() => router.push("/")}
            className="mt-6 w-full px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
            style={{ backgroundColor: BRAND }}
          >
            Volver al inicio
          </button>
        </div>
      </div>
    );
  }

  // Extremos de la ruta: el repartidor al inicio y el comercio (o el domicilio
  // cuando ya va en camino) al final, para que el trazo se lea completo.
  const driverMarkers: MapboxMapMarker[] = state.driverLocation
    ? [
        {
          id: "driver-location",
          lat: state.driverLocation.lat,
          lng: state.driverLocation.lng,
          html: mapBadge(MAP_ICON.bike, BRAND, "#fff"),
          anchor: "center",
          title: "Repartidor",
        },
        ...(state.routeDestination
          ? [
              {
                id: "route-destination",
                lat: state.routeDestination.lat,
                lng: state.routeDestination.lng,
                html: mapBadge(
                  phase === "en_route" ? MAP_ICON.house : MAP_ICON.store,
                  NAVY,
                  "#fff"
                ),
                anchor: "center" as const,
                title: phase === "en_route" ? "Tu casa" : "Restaurante",
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className={embedded ? "w-full" : "min-h-screen bg-gray-50 px-4 pb-10 pt-8"}>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      {/* Embebido: ocupa el ancho de la tarjeta que lo contiene (p. ej. /orders). */}
      <div className={`mx-auto w-full space-y-4 ${embedded ? "" : "max-w-md"}`}>
        {/* ── Estado principal ── */}
        <div key={phase} className="ui-enter border-2 border-gray-200 bg-white">
          {/* Cabecera: orden (click = fecha y hora) a la izquierda, total a la derecha. */}
          <div className="flex items-start justify-between gap-3 border-b-2 border-gray-200 px-4 py-3">
            <div className="flex min-w-0 flex-1 items-center">
              <button
                type="button"
                onClick={() => setMetaOpen((open) => !open)}
                aria-expanded={metaOpen}
                aria-label={
                  createdLabel
                    ? metaOpen
                      ? "Ocultar fecha del pedido"
                      : "Ver fecha del pedido"
                    : "Número de pedido"
                }
                disabled={!createdLabel}
                className={`h-9 min-w-0 px-2.5 font-mono text-[11px] font-black tracking-wide transition-colors ${
                  metaOpen
                    ? "bg-[#EB1902] text-white"
                    : createdLabel
                      ? "bg-[#09193B] text-white hover:bg-[#132a5e]"
                      : "bg-[#09193B] text-white"
                }`}
              >
                <span className="block truncate">#{state.orderNumber}</span>
              </button>
              <div
                className={`grid transition-[grid-template-columns] duration-300 ease-out ${
                  metaOpen ? "grid-cols-[1fr]" : "grid-cols-[0fr]"
                }`}
              >
                <div className="overflow-hidden">
                  <p
                    className={`whitespace-nowrap pl-2.5 text-[11px] font-bold text-gray-500 transition-opacity duration-200 ${
                      metaOpen ? "opacity-100" : "opacity-0"
                    }`}
                  >
                    {createdLabel}
                  </p>
                </div>
              </div>
            </div>
            {state.summary.total != null && (
              <p className="shrink-0 text-lg font-black" style={{ color: NAVY }}>
                ${state.summary.total.toFixed(2)}
              </p>
            )}
          </div>

          <div className="px-4 py-6">
            {phase === "delivered" && (
              <div className="flex items-center justify-center">
                <div className="flex h-12 w-12 items-center justify-center bg-green-50">
                  <CheckCircle2 className="h-6 w-6 text-green-600" />
                </div>
              </div>
            )}

            {/* Reparto en curso: el trayecto se lee de un vistazo (repartidor →
                restaurante → casa) en lugar de la frase larga. */}
            {!state.isPickup && ROUTE_STEP_BY_PHASE[phase] !== undefined ? (
              <div className="mt-2">
                <RouteSteps
                  phase={phase}
                  label={state.phaseLabel}
                  restaurantState={state.restaurantState ?? "received"}
                  driverApproachProgress={state.driverApproachProgress}
                  driverOpen={driverLocationOpen}
                  onDriverClick={() => setDriverLocationOpen((open) => !open)}
                />
                <p className="mt-3 text-center text-[10px] font-black uppercase tracking-[0.18em] text-gray-400">
                  Toca al repartidor para ver dónde está
                </p>

                {driverLocationOpen && state.driverLocation && (
                  <div className="ui-enter mt-3 border-2 border-gray-200">
                    <DriverRouteMap
                      driver={{
                        lat: state.driverLocation.lat,
                        lng: state.driverLocation.lng,
                      }}
                      destination={state.routeDestination ?? null}
                      route={driverRoute}
                      markers={driverMarkers}
                    />
                  </div>
                )}
              </div>
            ) : showPickupDiagram ? (
              <PickupPreparationDiagram
                state={state.restaurantState === "preparing" ? "preparing" : "received"}
              />
            ) : (
              <>
                <h1
                  className={`${phase === "delivered" ? "mt-4" : "mt-0"} text-center text-2xl font-black leading-snug`}
                  style={{ color: NAVY }}
                >
                  {state.phaseLabel}
                </h1>
                {state.phaseHint && (
                  <p className="mt-1.5 text-center text-sm text-gray-500">{state.phaseHint}</p>
                )}
              </>
            )}

            {/* Cuenta atrás de 15 min mientras se busca repartidor. */}
            {isSearch && (
              <div className="mt-5">
                <SearchCountdown active />
                <p className="sr-only" role="status">
                  Buscando repartidor
                </p>
              </div>
            )}

            {/* Aviso de espera prolongada / sin repartidores: humano y breve */}
            {prolongedCopy && (
              <div className="ui-enter mt-5 border-2 border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-bold text-amber-900">{prolongedCopy.message}</p>
                <p className="mt-1 text-xs leading-5 text-amber-800">{prolongedCopy.hint}</p>
              </div>
            )}

            {/* Reconexión temporal: nunca parece un fallo del pedido */}
            {fetchState === "reconnecting" && (
              <p className="mt-4 text-center text-xs font-medium text-gray-400">Reconectando…</p>
            )}
          </div>

          {/* Detalles: dirección de entrega (o tienda al recoger) y artículos. */}
          <div className="border-t-2 border-gray-200">
            <div className="flex items-start gap-3 px-4 py-3">
              {state.isPickup ? (
                <Store className="mt-0.5 h-4 w-4 shrink-0" style={{ color: BRAND }} />
              ) : (
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" style={{ color: BRAND }} />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                  {state.isPickup ? "Recoges en" : "Entrega en"}
                </p>
                <p className="mt-0.5 break-words text-sm font-bold" style={{ color: NAVY }}>
                  {state.isPickup
                    ? state.summary.storeName
                    : state.summary.destination || "Tu dirección"}
                </p>
                {state.isPickup && state.summary.storeAddress && (
                  <p className="mt-0.5 text-xs text-gray-500">{state.summary.storeAddress}</p>
                )}
              </div>
            </div>

            {items.length > 0 && (
              <div className="border-t-2 border-gray-200 px-4 py-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                  Tu pedido
                </p>
                <ul className="mt-2">
                  {items.map((item) => (
                    <li
                      key={item.name}
                      className="flex items-center gap-3 border-t-2 border-gray-100 py-2 first:border-t-0 first:pt-0"
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden bg-gray-100">
                        {item.image ? (
                          <Image
                            src={item.image}
                            alt={item.name}
                            width={40}
                            height={40}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[10px] font-black text-gray-400">
                            {item.quantity}
                          </span>
                        )}
                      </div>
                      <p className="min-w-0 flex-1 truncate text-sm font-bold" style={{ color: NAVY }}>
                        <span className="mr-1.5 font-black">{item.quantity} x</span>
                        {item.name}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* ── Código de recogida (Click & Collect, sin repartidor) ── */}
        {state.isPickup && state.pickupCode && phase !== "delivered" && (
          <div className="ui-enter border-2 border-gray-200 bg-white p-5 text-center">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-gray-500">
              Tu código de recogida
            </p>
            <p className="mt-2 font-mono text-3xl font-black tracking-[0.35em]" style={{ color: NAVY }}>
              {state.pickupCode}
            </p>
            <p className="mt-2 text-xs text-gray-500">Muéstralo al recoger tu pedido.</p>
          </div>
        )}

        {/* ── Repartidor (solo cuando ya existe) ── */}
        {state.driver && (
          <div className="ui-enter border-2 border-gray-200 bg-white p-5">
            <div className="flex items-center gap-4">
              <DriverAvatar foto={state.driver.foto} nombre={state.driver.nombre} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-black" style={{ color: NAVY }}>
                  {state.driver.nombre ?? "Tu repartidor"}
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-gray-500">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {state.driver.calificacion != null
                    ? state.driver.calificacion.toFixed(1)
                    : "Repartidor verificado"}
                </p>
              </div>
            </div>
            {items.length > 0 && (
              <div className="mt-4 border-t-2 border-gray-200 pt-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">Tu pedido</p>
                <p className="mt-1 text-sm font-bold text-gray-800">
                  {items
                    .slice(0, 3)
                    .map((item) => `${item.quantity} x ${item.name}`)
                    .join(" · ")}
                  {items.length > 3 ? ` · +${items.length - 3}` : ""}
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── Evaluación del repartidor (solo al entregar) ── */}
        {phase === "delivered" && (
          <RatingSection
            orderNumber={state.orderNumber}
            role="customer"
            endpoint={`/api/orders/${encodeURIComponent(state.orderNumber)}/rating`}
          />
        )}

        {/* ── Acciones discretas ── */}
        <div className="space-y-2">
          {confirmCancel ? (
            <div className="ui-enter border-2 border-gray-200 bg-white p-5">
              <p className="text-sm font-black" style={{ color: NAVY }}>
                ¿Seguro que quieres cancelar tu pedido?
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {state.paymentStatus === "paid"
                  ? "El pago será reembolsado automáticamente."
                  : "Esta acción no se puede deshacer."}
              </p>
              {cancelError && (
                <p className="mt-2 text-xs font-medium text-red-600">{cancelError}</p>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  disabled={cancelling}
                  className="border-2 border-gray-200 px-3 py-3 text-[11px] font-black uppercase tracking-wide text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                >
                  Seguir esperando
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="px-3 py-3 text-[11px] font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300] disabled:opacity-50"
                  style={{ backgroundColor: BRAND }}
                >
                  {cancelling ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "Sí, cancelar"}
                </button>
              </div>
            </div>
          ) : state.canCancel ? (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="w-full border-2 border-gray-200 bg-white py-3 text-[11px] font-black uppercase tracking-wide text-gray-500 transition hover:border-gray-300 hover:text-gray-700"
            >
              Cancelar pedido
            </button>
          ) : null}

          <p className="text-center text-xs font-semibold text-gray-400">
            ¿Necesitas ayuda?{" "}
            <a href="#" className="font-black uppercase tracking-wide underline underline-offset-4" style={{ color: BRAND }} onClick={(event) => {
              event.preventDefault();
              // El launcher de soporte vive en el layout global; abrirlo si existe.
              const w = window as unknown as { $chatwoot?: { toggle: (state?: "open" | "close") => void } };
              if (w.$chatwoot) w.$chatwoot.toggle("open");
              else router.push("/orders");
            }}>
              Contacta soporte
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
