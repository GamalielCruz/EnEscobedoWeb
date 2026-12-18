"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MapboxMap,
  type MapboxMapHandle,
  type MapboxMapLine,
  type MapboxMapMarker,
} from "./map/MapboxMap";
import {
  mapboxForwardGeocode,
  mapboxReverseGeocode,
} from "@/lib/mapbox";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Bike,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  House,
  MessageCircle,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Pencil,
  Phone,
  Plus,
  Route,
  Search,
  ShieldCheck,
  ShoppingBasket,
  Store,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { SegmentedTabs } from "./SegmentedTabs";
import {
  calculateMandadoQuote,
  type MandadoAddressPoint,
  type MandadoMode,
  type MandadoPointQuote,
} from "@/lib/mandado";
import { useUser } from "@clerk/nextjs";
import { AddressSelector } from "./AddressSelector";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { customerAddressToMandadoPoint } from "@/lib/address-utils";
import type { CustomerAddress } from "@/lib/customer-address";
import { useUserAddresses } from "@/hooks/useUserAddresses";
import {
  DRIVE_ELEVATION,
  DRIVE_MOTION_DURATION,
  DRIVE_MOTION_EASE,
} from "@/components/drive/motion";

type Mode = MandadoMode;
type View = "main" | "picking";
// Comercio de la zona que NO está en la app (farmacia, tienda, súper). Se
// puede elegir como punto de compra desde el mapa.
type NearbyPlace = {
  id: string;
  name: string;
  category: string;
  addressLine: string;
  lat: number;
  lng: number;
  distance: number;
};
// Recuadro geográfico (lo que se ve en el mapa).
type MapBox = { west: number; east: number; south: number; north: number };
type ConfirmStep = 1 | 2;
type AddressPoint = MandadoAddressPoint;
type QuoteState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; price: number }
  | { status: "outside"; point: "origin" | "destination" | null }
  | { status: "error" };

const defaultCenter = { lat: 20.502, lng: -100.145 };

// Distancia en metros entre dos puntos (haversine).
const distanceMeters = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
) => {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const MODE_OPTIONS: Array<{ value: Mode; label: string }> = [
  { value: "pickup", label: "Enviar" },
  { value: "purchase", label: "Recibir" },
];

// Pin personalizado (vector negro) para los marcadores del mapa.
// Con etiqueta: pin con número (1 = recolección, 2 = entrega).
// Sin etiqueta: pin con anillo para el punto que se está colocando.
const pinIcon = (label?: string) => {
  const inner = label
    ? `<text x="12" y="11.4" text-anchor="middle" font-size="9" font-weight="bold" fill="#ffffff" font-family="Helvetica, Arial, sans-serif">${label}</text>`
    : `<circle cx="12" cy="9" r="3.2" fill="none" stroke="#ffffff" stroke-width="1.5"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#09193B" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>${inner}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

// Punto azul del cliente: ubicación aproximada mientras elige sus puntos.
// El pulso reutiliza animate-ping (ya presente en la app).
// Comercio cercano en el mapa: etiqueta blanca con el nombre y un cuadro
// rojo con el ícono de bolsa. Se toca para usarlo como punto de compra (el
// pin numerado del punto queda libre para ajustes manuales).
const placePinHtml = (name: string) => {
  // Se recorta el nombre ANTES de escapar, para no cortar una entidad (&quot;).
  const label = (name.length > 22 ? `${name.slice(0, 21)}…` : name)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const bag = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`;
  return `<div style="display:flex;align-items:center;gap:5px;background:#ffffff;border:2px solid #09193B;padding:3px 7px 3px 4px;box-shadow:0 2px 10px rgba(15,23,42,0.28);white-space:nowrap;font-family:Helvetica,Arial,sans-serif;font-size:10px;font-weight:800;color:#09193B"><span style="display:flex;align-items:center;justify-content:center;width:15px;height:15px;background:#EB1901">${bag}</span>${label}</div>`;
};

const userLocationPinHtml = `<div style="position:relative;width:18px;height:18px"><span style="position:absolute;bottom:26px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#ffffff;color:#09193B;font-family:Helvetica,Arial,sans-serif;font-size:9px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;padding:3px 7px;box-shadow:0 2px 10px rgba(15,23,42,0.25)">Tu ubicación</span><span class="animate-ping motion-reduce:animate-none" style="position:absolute;inset:-10px;border-radius:9999px;background:rgba(37,99,235,0.25)"></span><span style="position:absolute;inset:0;border-radius:9999px;background:#2563EB;border:2.5px solid #ffffff;box-shadow:0 1px 6px rgba(15,23,42,0.45)"></span></div>`;

// El mapa llena exactamente su contenedor absoluto (inset-0 del overlay fijo).
// Estilo Standard de Mapbox: cartografía más rica (edificios, parques, POIs),
// porque el light-v11 se veía plano y lavado detrás de la interfaz blanca.
// Un estilo propio se puede fijar con NEXT_PUBLIC_MAPBOX_MANDADO_STYLE.
const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAPBOX_MANDADO_STYLE?.trim() ||
  "mapbox://styles/mapbox/standard";

// Sin POIs: sus iconos y etiquetas saturados competían con el rojo de la
// marca, los pines y el punto del cliente. Quedan calles, zonas y edificios.
const MAP_STYLE_CONFIG = MAP_STYLE_URL.includes("/standard")
  ? { basemap: { lightPreset: "day", showPointOfInterestLabels: false } }
  : undefined;

const inputCls =
  "w-full border-2 border-gray-200 bg-white px-3.5 py-3 text-sm font-medium text-[#09193B] placeholder:text-gray-400 transition focus:border-[#09193B] focus:outline-none";
const labelCls = "mb-1.5 block text-xs font-bold uppercase tracking-wide text-gray-500";

export default function MandadoMapFlow() {
  const router = useRouter();

  // ── Flujo principal ───────────────────────────────────────────────
  const [mode, setMode] = useState<Mode>("pickup");
  // El contenedor del selector Enviar/Recibir se compacta tras la primera
  // elección para que no tape el mapa con demasiada interfaz.
  const [modeCompact, setModeCompact] = useState(false);
  const [view, setView] = useState<View>("main");
  const [pickingFor, setPickingFor] = useState<"origin" | "destination">("origin");
  // Vista de ruta a pantalla completa (cuando ya están ambos puntos)
  const [routeOpen, setRouteOpen] = useState(false);
  // Después de elegir ambos puntos, los datos se piden en pantallas cortas.
  // Esto evita que el cliente tenga que descubrir el CTA bajando toda la hoja.
  const [confirmStep, setConfirmStep] = useState<ConfirmStep>(1);

  const [origin, setOrigin] = useState<AddressPoint | null>(null);
  const [destination, setDestination] = useState<AddressPoint | null>(null);
  const [draftAddress, setDraftAddress] = useState<AddressPoint | null>(null);

  // Libreta de direcciones compartida (Clerk privateMetadata).
  const { user, isLoaded: clerkLoaded } = useUser();
  // Misma fuente de direcciones que el basket: se ofrecen como sugerencias al
  // elegir un punto, sin sacar al cliente de donde ya está en el mapa.
  const { addresses: savedAddresses } = useUserAddresses(user?.id);
  const [addressDialogFor, setAddressDialogFor] = useState<"origin" | "destination" | null>(null);

  // Indicaciones opcionales para el repartidor (recolección y entrega).
  // Se guardan en la orden como mandadoOriginReference/mandadoDestinationReference
  // y el webhook las envía al repartidor en el mensaje posterior al ACEPTO.
  const [originReference, setOriginReference] = useState("");
  const [destinationReference, setDestinationReference] = useState("");
  // Al confirmar un punto nuevo en el mapa, opción NO obligatoria de guardarlo
  // en la libreta para reutilizarlo después.
  const [saveDraftPoint, setSaveDraftPoint] = useState(false);

  const [details, setDetails] = useState("");

  // Entrega segura (NIP): el código se envía al canal configurado (destinatario
  // o remitente) según lib/mandado-nip-channel.ts. Nunca se exige en la puerta un
  // código sin ruta de entrega (gate del PASO 1).
  const [pinEnabled, setPinEnabled] = useState(false);
  // Destinatario: nombre y teléfono. Con NIP activo definen quién recibe el envío.
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  // Flujo explícito: el remitente recibe el código aunque no haya datos del
  // destinatario. ACTIVADO POR DEFECTO: es la ruta más simple y no exige datos
  // extra (el código llega al WhatsApp del que envía).
  const [nipToSender, setNipToSender] = useState(true);

  // Progressive disclosure de los detalles opcionales: cada bloque se expande
  // solo cuando el usuario lo pide. Los datos escritos NO se borran al colapsar
  // (se conservan durante la sesión).
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [notifyActive, setNotifyActive] = useState(false);

  // Cotización
  const [quote, setQuote] = useState<QuoteState>({ status: "idle" });
  const [quoteNonce, setQuoteNonce] = useState(0);

  // Mapa / búsqueda
  const [searchInput, setSearchInput] = useState("");
  const [predictions, setPredictions] = useState<AddressPoint[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapCenter, setMapCenter] = useState(defaultCenter);
  const [mapZoom, setMapZoom] = useState(14);
  const [mapReady, setMapReady] = useState(false);
  // Posición del cliente (GPS o aproximada por red). Se dibuja como punto azul
  // y define la vista inicial del mapa.
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [locationDetected, setLocationDetected] = useState(false);
  const [locationError, setLocationError] = useState("");
  // Dirección legible de "Tu ubicación" (geocodificación inversa del GPS).
  // Sin ella el cliente no sabe en dónde está parado en la hoja de selección.
  const [currentPlaceLabel, setCurrentPlaceLabel] = useState("");
  const [locatingCurrent, setLocatingCurrent] = useState(false);
  const currentPlaceKey = useRef("");
  // Comercios de la zona (farmacias, tiendas, súper) para elegir el punto de
  // compra sin buscarlos a mano en el mapa.
  const [places, setPlaces] = useState<NearbyPlace[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  // Recuadro ya consultado: no se repite la consulta en cada movimiento.
  const placesBox = useRef<MapBox | null>(null);
  // Qué parte del mapa ve el cliente. La lista muestra solo esos comercios.
  const [mapBounds, setMapBounds] = useState<MapBox | null>(null);
  // La hoja de la lista se puede plegar para dejar el mapa libre.
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [pinHint, setPinHint] = useState(false);
  const pinHintTimer = useRef<number | null>(null);

  const mapRef = useRef<MapboxMapHandle | null>(null);
  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const pickingHeaderRef = useRef<HTMLDivElement | null>(null);
  const pickingSheetRef = useRef<HTMLDivElement | null>(null);
  const latestGpsLocation = useRef<{ lat: number; lng: number } | null>(null);
  const pendingGpsRecenter = useRef(false);
  const pendingUserFocus = useRef(false);
  // Una vez que el cliente coloca un punto, la ubicación del dispositivo ya
  // no debe mover la cámara.
  const pointsChosen = useRef(false);
  const viewRef = useRef<View>("main");
  viewRef.current = view;
  const mounted = useRef(true);
  const skipPrediction = useRef(false);
  const fittedRouteKey = useRef<string | null>(null);

  const getVisibleMapPadding = useCallback(() => {
    const viewport = mapViewportRef.current?.getBoundingClientRect();
    if (!viewport) return { top: 0, right: 0, bottom: 0, left: 0 };

    const header = pickingHeaderRef.current?.getBoundingClientRect();
    const sheet = pickingSheetRef.current?.getBoundingClientRect();
    const maxPadding = Math.max(0, Math.floor(viewport.height) - 1);
    const top = header ? Math.max(0, Math.ceil(header.bottom - viewport.top)) : 0;
    const bottom = sheet ? Math.max(0, Math.ceil(viewport.bottom - sheet.top)) : 0;
    const verticalPadding = top + bottom;
    const scale = verticalPadding > maxPadding ? maxPadding / verticalPadding : 1;
    return {
      top: Math.floor(top * scale),
      right: 0,
      bottom: Math.floor(bottom * scale),
      left: 0,
    };
  }, []);

  const centerOnGpsLocation = useCallback((position: { lat: number; lng: number }) => {
    latestGpsLocation.current = position;
    const map = mapRef.current?.map;
    if (!map || !map.loaded()) {
      pendingGpsRecenter.current = true;
      return;
    }

    pendingGpsRecenter.current = false;
    map.easeTo({
      center: [position.lng, position.lat],
      zoom: 16,
      padding: getVisibleMapPadding(),
      retainPadding: false,
      duration: 900,
      essential: true,
    });
  }, [getVisibleMapPadding]);

  // Centra y aplica zoom sobre la instancia viva del mapa (la cámara de Mapbox
  // no sigue las props center/zoom después del montaje). Sin esto, al editar
  // un punto el pin quedaba fuera de pantalla.
  const panMap = useCallback((position: { lat: number; lng: number }, zoom: number) => {
    setMapCenter(position);
    setMapZoom(zoom);
    mapRef.current?.map?.jumpTo({ center: [position.lng, position.lat], zoom });
  }, []);

  // Vista inicial sobre el cliente. Si el mapa aún no existe se guarda la
  // intención y se aplica en onLoad (la cámara de Mapbox no sigue props).
  const focusUserLocation = useCallback(
    (position: { lat: number; lng: number }, options: { animate?: boolean } = {}) => {
      setMapCenter(position);
      setMapZoom(15);
      const map = mapRef.current?.map;
      if (!map) {
        pendingUserFocus.current = true;
        return;
      }
      pendingUserFocus.current = false;
      if (options.animate && map.loaded()) {
        map.easeTo({
          center: [position.lng, position.lat],
          zoom: 15,
          duration: 900,
          essential: true,
        });
      } else {
        map.jumpTo({ center: [position.lng, position.lat], zoom: 15 });
      }
    },
    []
  );

  useEffect(() => {
    pointsChosen.current = Boolean(origin || destination);
  }, [origin, destination]);

  const isPickup = mode === "pickup";
  const originTitle = isPickup ? "¿Dónde recogemos?" : "¿Dónde compramos?";
  const originCardTitle = isPickup ? "Recolección" : "Compra";
  const originPlaceholder = isPickup ? "Elegir punto de recolección" : "Elegir tienda o punto de compra";
  const detailsPlaceholder = isPickup
    ? "Ej. Medicamentos, documentos, comida, paquete."
    : "Ej. 2 litros de leche, pan integral y 1 kg de manzanas…";

  // Progreso del flujo: el panel se adapta solo, sin flechas manuales.
  // 1) eligiendo recolección → panel pequeño con el paso 1
  // 2) eligiendo entrega → panel pequeño con el origen resumido + paso 2
  // 3) ambos listos → pantalla completa para revisar y confirmar
  const progress: "step1" | "step2" | "confirm" =
    !origin ? "step1" : !destination ? "step2" : "confirm";

  useEffect(() => () => {
    mounted.current = false;
    if (pinHintTimer.current) window.clearTimeout(pinHintTimer.current);
  }, []);

  // ── Cotización (se dispara al cambiar los puntos) ─────────────────
  useEffect(() => {
    if (!origin || !destination) {
      setQuote({ status: "idle" });
      return;
    }
    let cancelled = false;
    setQuote({ status: "loading" });

    const getQuote = (point: AddressPoint) =>
      fetch("/api/delivery-pricing/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: point.lat, lng: point.lng }),
      }).then(async (response) => {
        if (!response.ok) throw new Error("quote");
        const data = await response.json();
        return data.quote as MandadoPointQuote;
      });

    Promise.all([getQuote(origin), getQuote(destination)])
      .then(([originQuote, destinationQuote]) => {
        if (cancelled) return;
        const result = calculateMandadoQuote(originQuote, destinationQuote);
        if (result.allowed && result.finalPrice != null) {
          setQuote({ status: "ready", price: result.finalPrice });
        } else {
          setQuote({ status: "outside", point: result.outsidePoint });
        }
      })
      .catch(() => {
        if (!cancelled) setQuote({ status: "error" });
      });

    return () => {
      cancelled = true;
    };
  }, [origin, destination, quoteNonce]);

  // ── Ajustar la vista del mapa a la ruta completa en la vista principal ──
  useEffect(() => {
    if (view !== "main" || !origin || !destination || !mapRef.current) return;
    const key = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}|${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}|${routeOpen ? "route" : "panel"}`;
    if (fittedRouteKey.current === key) return;
    fittedRouteKey.current = key;
    const height = window.innerHeight || 0;
    // El padding de fitBounds se mide desde los bordes del mapa. Con el panel
    // de direcciones abierto (68svh) la ruta debe quedar centrada en la franja
    // libre de arriba, así que el padding inferior equivale a la altura del
    // panel (+ margen para el pin). Con la vista de ruta ocupa el mapa entero.
    mapRef.current.map?.fitBounds(
      [
        [Math.min(origin.lng, destination.lng), Math.min(origin.lat, destination.lat)],
        [Math.max(origin.lng, destination.lng), Math.max(origin.lat, destination.lat)],
      ],
      {
        padding: routeOpen
          ? { top: 84, bottom: 130, left: 48, right: 48 }
          : { top: 84, bottom: height * 0.68 + 56, left: 48, right: 48 },
        maxZoom: 16,
        duration: 0,
      }
    );
  }, [view, origin, destination, routeOpen]);

  // ── Al salir de la pantalla de confirmación o al editar un punto,
  //    la vista de ruta vuelve al contenedor de direcciones. ──
  useEffect(() => {
    if (view !== "main" || progress !== "confirm" || confirmStep !== 2) setRouteOpen(false);
  }, [view, progress, confirmStep]);

  // ── Autocompletado de búsqueda ────────────────────────────────────
  useEffect(() => {
    if (searchInput.trim().length < 3 || skipPrediction.current) {
      skipPrediction.current = false;
      setPredictions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/geocode/search?q=${encodeURIComponent(searchInput)}`, { signal: controller.signal });
        setPredictions(response.ok ? await response.json() : []);
      } catch {
        if (!controller.signal.aborted) setPredictions([]);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchInput]);

  // ── Comercios del mapa visible (solo al comprar por el cliente) ─────
  // Se pide un recuadro más grande que el visible (60 % por lado) para no
  // repetir la consulta con cada movimiento corto. Si falla, el cliente elige
  // el punto a mano.
  useEffect(() => {
    if (mode !== "purchase" || !mapBounds) return;

    const padX = (mapBounds.east - mapBounds.west) * 0.6;
    const padY = (mapBounds.north - mapBounds.south) * 0.6;
    const requestBox: MapBox = {
      west: mapBounds.west - padX,
      south: mapBounds.south - padY,
      east: mapBounds.east + padX,
      north: mapBounds.north + padY,
    };

    const cached = placesBox.current;
    const covered =
      cached !== null &&
      mapBounds.west >= cached.west &&
      mapBounds.east <= cached.east &&
      mapBounds.south >= cached.south &&
      mapBounds.north <= cached.north;
    if (covered) return;

    let cancelled = false;
    setPlacesLoading(true);
    const timer = window.setTimeout(() => {
      const query =
        `west=${requestBox.west}&south=${requestBox.south}` +
        `&east=${requestBox.east}&north=${requestBox.north}`;
      fetch(`/api/mandado/nearby-places?${query}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (cancelled || !mounted.current) return;
          if (Array.isArray(data?.places)) {
            placesBox.current = requestBox;
            setPlaces(data.places as NearbyPlace[]);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled && mounted.current) setPlacesLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, mapBounds]);

  const choosePoint = useCallback(async (
    position: { lat: number; lng: number },
    address?: string,
    options: { pan?: boolean } = {}
  ) => {
    setIsGeocoding(true);
    (document.activeElement as HTMLElement | null)?.blur?.();
    const fallback = address || "";
    const next = { label: fallback, ...position };
    setDraftAddress(next);
    setSearchInput(fallback || "Buscando dirección...");
    setPredictions([]);
    if (options.pan !== false) panMap(position, 16);

    if (fallback) {
      setIsGeocoding(false);
      return;
    }

    const resolved = await mapboxReverseGeocode(position.lat, position.lng);
    if (!mounted.current) return;
    setIsGeocoding(false);
    if (!resolved?.fullAddress) {
      setSearchInput("Dirección no encontrada");
      return;
    }
    skipPrediction.current = true;
    setDraftAddress({ ...next, label: resolved.fullAddress });
    setSearchInput(resolved.fullAddress);
  }, [panMap]);

  const choosePrediction = useCallback((prediction: AddressPoint) => {
    choosePoint(prediction, prediction.label);
  }, [choosePoint]);

  const movePoint = useCallback(async (position: { lat: number; lng: number }, target: "draft" | "origin" | "destination") => {
    setIsGeocoding(true);
    const fallback =
      target === "draft" ? draftAddress?.label || ""
        : target === "origin" ? origin?.label || ""
          : destination?.label || "";
    const next = { label: fallback, ...position };

    if (target === "draft") {
      setDraftAddress(next);
      setSearchInput("Buscando dirección...");
    } else if (target === "origin") {
      setOrigin(next);
    } else {
      setDestination(next);
    }

    const resolved = await mapboxReverseGeocode(position.lat, position.lng);
    if (!mounted.current) return;
    setIsGeocoding(false);
    if (!resolved?.fullAddress) {
      if (target === "draft") setSearchInput(fallback || "Dirección no encontrada");
      return;
    }
    const resolvedPoint = { ...next, label: resolved.fullAddress };
    if (target === "draft") {
      skipPrediction.current = true;
      setDraftAddress(resolvedPoint);
      setSearchInput(resolved.fullAddress);
    } else if (target === "origin") {
      setOrigin(resolvedPoint);
    } else {
      setDestination(resolvedPoint);
    }
  }, [draftAddress, origin, destination]);

  const searchAddress = useCallback(async (event: React.FormEvent) => {
    event.preventDefault();
    if (!searchInput.trim()) return;
    setSearching(true);
    const [match] = await mapboxForwardGeocode(searchInput, { limit: 1, country: "mx", language: "es" });
    if (!mounted.current) return;
    setSearching(false);
    if (!match) return;
    await choosePoint({ lat: match.latitude, lng: match.longitude }, match.fullAddress || match.label);
  }, [searchInput, choosePoint]);

  const useMyLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError("Tu dispositivo no permite compartir la ubicación.");
      return;
    }
    setLocating(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        setLocationDetected(true);
        const position = { lat: coords.latitude, lng: coords.longitude };
        latestGpsLocation.current = position;
        setUserLocation(position);
        void choosePoint(position, undefined, { pan: false });
        centerOnGpsLocation(position);
      },
      () => {
        setLocating(false);
        setLocationDetected(false);
        setLocationError("No pudimos obtener tu ubicación. Revisa el permiso de GPS e inténtalo de nuevo.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [centerOnGpsLocation, choosePoint]);

  // ── Ubicación del cliente al entrar ───────────────────────────────
  // El mapa abre centrado en una vista genérica; en cuanto el navegador
  // entrega una posición (precisa o aproximada por red) la marcamos y
  // centramos ahí, salvo que el cliente ya haya elegido un punto.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (cancelled || !mounted.current) return;
        const position = { lat: coords.latitude, lng: coords.longitude };
        latestGpsLocation.current = position;
        setUserLocation(position);
        if (!pointsChosen.current && viewRef.current === "main") {
          focusUserLocation(position, { animate: true });
        }
      },
      () => {
        // Sin permiso o sin señal: se conserva la vista por defecto y el
        // cliente puede ubicarse a mano con el buscador o el mapa.
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 }
    );
    return () => {
      cancelled = true;
    };
  }, [focusUserLocation]);

  // ── Navegación del flujo ──────────────────────────────────────────
  const startPicking = useCallback((target: "origin" | "destination") => {
    setPickingFor(target);
    setView("picking");
    setDraftAddress(null);
    setSearchInput("");
    setPredictions([]);
    setLocationDetected(false);
    setSaveDraftPoint(false);
    setSheetCollapsed(false);
    const point = target === "origin" ? origin : destination;
    if (point) {
      // Al editar un punto ya elegido, el pin se mantiene visible y la vista
      // se centra en él (no hay que volver a buscarlo en el mapa).
      setDraftAddress(point);
      setSearchInput(point.label);
      skipPrediction.current = true; // evita disparar el autocompletado con la etiqueta
      panMap(point, 16);
    } else if (target === "destination" && origin) {
      // Vista lejana centrada al norte del origen (primer marcador 2): deja
      // claro que el marcador 1 ya quedó colocado y ahora toca el marcador 2.
      panMap({ lat: origin.lat + 0.006, lng: origin.lng }, 13);
    } else if (userLocation) {
      // Sin punto que editar: el mapa NO salta a Pedro Escobedo. Se queda en
      // la ubicación que ya conoce del cliente (su GPS), como en el basket.
      focusUserLocation(userLocation, { animate: true });
    } else {
      panMap(defaultCenter, 13);
    }
  }, [origin, destination, panMap, userLocation, focusUserLocation]);

  // Nombre de "Tu ubicación" para la hoja: se resuelve una vez por posición.
  useEffect(() => {
    if (view !== "picking" || !userLocation) return;
    const key = `${userLocation.lat.toFixed(5)},${userLocation.lng.toFixed(5)}`;
    if (currentPlaceKey.current === key) return;
    let cancelled = false;
    currentPlaceKey.current = key;
    void mapboxReverseGeocode(userLocation.lat, userLocation.lng).then((resolved) => {
      if (cancelled || !mounted.current) return;
      setCurrentPlaceLabel(resolved?.fullAddress || "");
    });
    return () => {
      cancelled = true;
    };
  }, [view, userLocation]);

  const cancelPicking = useCallback(() => {
    setView("main");
    setDraftAddress(null);
    setSearchInput("");
    setPredictions([]);
    setSaveDraftPoint(false);
  }, []);

  // ── Usar una dirección guardada de la libreta compartida ──
  // Se convierte al snapshot de Mandado (label + lat + lng) y se congela en la
  // orden. Si la dirección guardada no tiene coordenadas, se abre el mapa para
  // ubicar el punto exacto.
  const applySavedAddress = useCallback(
    (address: Parameters<typeof customerAddressToMandadoPoint>[0], target: "origin" | "destination") => {
      setAddressDialogFor(null);
      const point = customerAddressToMandadoPoint(address);
      if (point) {
        if (target === "origin") {
          setOrigin(point);
        } else {
          setDestination(point);
          setConfirmStep(1);
        }
        fittedRouteKey.current = null;
        setModeCompact(true);
      } else {
        // Sin coordenadas guardadas: pedir confirmación del punto en el mapa.
        startPicking(target);
        if (address.formattedAddress) {
          setSearchInput(address.formattedAddress);
        }
      }
    },
    [startPicking]
  );

  // Tras fijar el primer punto, la vista se queda en esa zona con el pin
  // arriba de la hoja: el cliente ve en dónde está sin que el mapa salte.
  const revealFirstPoint = useCallback(
    (point: { lat: number; lng: number }) => {
      panMap({ lat: point.lat - 0.0018, lng: point.lng }, 16);
    },
    [panMap]
  );

  // Aplica un punto ya resuelto (libreta o GPS) sin pasar por "Continuar":
  // la hoja se cierra, igual que cuando se elige una dirección en el basket.
  const applyPickedPoint = useCallback(
    (point: AddressPoint) => {
      pointsChosen.current = true;
      if (pickingFor === "origin") {
        setOrigin(point);
        if (!destination && !origin) revealFirstPoint(point);
      } else {
        setDestination(point);
        setConfirmStep(1);
      }
      fittedRouteKey.current = null;
      setModeCompact(true);
      setDraftAddress(null);
      setSearchInput("");
      setPredictions([]);
      setLocationDetected(false);
      setSaveDraftPoint(false);
      setView("main");
    },
    [pickingFor, origin, destination, revealFirstPoint]
  );

  // Elegir una dirección guardada DESDE la pantalla de selección de punto.
  const pickSavedAddress = useCallback(
    (address: CustomerAddress) => {
      const point = customerAddressToMandadoPoint(address);
      if (!point) {
        // Sin coordenadas: se deja el texto listo para colocarlo en el mapa.
        setSearchInput(address.formattedAddress);
        return;
      }
      applyPickedPoint(point);
    },
    [applyPickedPoint]
  );

  const pickPlace = useCallback(
    (place: NearbyPlace) => {
      const point: AddressPoint = {
        label: place.addressLine ? `${place.name} · ${place.addressLine}` : place.name,
        lat: place.lat,
        lng: place.lng,
      };
      pointsChosen.current = true;
      setPickingFor("origin");
      setOrigin(point);
      setModeCompact(true);
      fittedRouteKey.current = null;
      setDraftAddress(null);
      setSearchInput("");
      setPredictions([]);
      setLocationDetected(false);
      setSaveDraftPoint(false);
      setView("main");
      panMap(point, 16);
    },
    [panMap]
  );

  // Solo los comercios que caen dentro del mapa visible: la lista cambia al
  // mover o acercar el mapa, en vez de mostrar todos los de la zona.
  const visiblePlaces = useMemo(() => {
    if (!mapBounds) return places;
    const center = {
      lat: (mapBounds.south + mapBounds.north) / 2,
      lng: (mapBounds.west + mapBounds.east) / 2,
    };
    return places
      .filter(
        (place) =>
          place.lng >= mapBounds.west &&
          place.lng <= mapBounds.east &&
          place.lat >= mapBounds.south &&
          place.lat <= mapBounds.north
      )
      // La distancia se mide desde lo que el cliente ve, no desde la consulta.
      .map((place) => ({ ...place, distance: Math.round(distanceMeters(center, place)) }))
      .sort((a, b) => a.distance - b.distance);
  }, [places, mapBounds]);

  // La lista conserva los comercios visibles. En el mapa se muestran hasta 6,
  // pero se omiten los pines cuyas etiquetas quedarían encima de otra.
  const nearbyPlaces = useMemo(() => visiblePlaces.slice(0, 8), [visiblePlaces]);
  const mapPlaces = useMemo(() => {
    const map = mapRef.current?.map;
    if (!map || typeof document === "undefined") return visiblePlaces.slice(0, 6);

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (context) context.font = "800 10px Helvetica, Arial, sans-serif";
    const placed: Array<{ left: number; right: number; top: number; bottom: number }> = [];
    const result: NearbyPlace[] = [];
    const mapRect = map.getCanvas().getBoundingClientRect();

    for (const place of visiblePlaces) {
      const point = map.project([place.lng, place.lat]);
      const label = place.name.length > 22 ? `${place.name.slice(0, 21)}…` : place.name;
      // Ancho del texto + ícono, espacio, bordes y relleno del pin.
      const width = (context?.measureText(label).width ?? label.length * 6) + 35;
      const height = 25;
      const gap = 8;
      const halfWidth = width / 2;
      // Un rótulo cortado por el borde del mapa se ve igual de mal que dos
      // rótulos juntos: se omite hasta que el cliente mueva el mapa.
      if (point.x - halfWidth < 2 || point.x + halfWidth > mapRect.width - 2) continue;
      const bounds = {
        left: point.x - halfWidth - gap,
        right: point.x + halfWidth + gap,
        top: point.y - height / 2 - gap,
        bottom: point.y + height / 2 + gap,
      };
      const overlaps = placed.some(
        (other) =>
          bounds.left < other.right &&
          bounds.right > other.left &&
          bounds.top < other.bottom &&
          bounds.bottom > other.top
      );
      if (overlaps) continue;

      placed.push(bounds);
      result.push(place);
      if (result.length === 6) break;
    }

    return result;
  }, [visiblePlaces, mapBounds]);

  // Elegir "Tu ubicación" DESDE la hoja: usa el GPS ya conocido (o lo pide)
  // y aplica el punto en el acto. La etiqueta es la dirección real del punto.
  const pickCurrentLocation = useCallback(() => {
    const settle = (position: { lat: number; lng: number }) => {
      const key = `${position.lat.toFixed(5)},${position.lng.toFixed(5)}`;
      const finish = (label: string) => {
        setLocatingCurrent(false);
        applyPickedPoint({ label: label || "Mi ubicación actual", lat: position.lat, lng: position.lng });
      };
      if (currentPlaceKey.current === key && currentPlaceLabel) {
        finish(currentPlaceLabel);
        return;
      }
      setIsGeocoding(true);
      void mapboxReverseGeocode(position.lat, position.lng).then((resolved) => {
        if (!mounted.current) return;
        setIsGeocoding(false);
        currentPlaceKey.current = key;
        setCurrentPlaceLabel(resolved?.fullAddress || "");
        finish(resolved?.fullAddress || "");
      });
    };

    if (userLocation) {
      settle(userLocation);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Tu dispositivo no permite compartir la ubicación.");
      return;
    }
    setLocatingCurrent(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const position = { lat: coords.latitude, lng: coords.longitude };
        latestGpsLocation.current = position;
        setUserLocation(position);
        setLocationDetected(true);
        settle(position);
      },
      () => {
        setLocatingCurrent(false);
        setLocationError("No pudimos obtener tu ubicación. Revisa el permiso de GPS e inténtalo de nuevo.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [applyPickedPoint, currentPlaceLabel, userLocation]);

  // Guardar el punto nuevo del mapa en la libreta (opcional, NO obligatorio).
  // Reutiliza POST /api/user/addresses; si falla no bloquea el mandado.
  const saveDraftToAddressBook = useCallback(async (point: AddressPoint) => {
    if (!user?.id) return;
    const payload = {
      label: point.label || "Dirección",
      formattedAddress: point.label,
      street: point.label,
      city: "",
      state: "",
      postalCode: "",
      country: "México",
      latitude: point.lat,
      longitude: point.lng,
    };
    try {
      await fetch("/api/user/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: payload }),
      });
    } catch {
      // El mandado continúa aunque no se pueda guardar la dirección.
    }
  }, [user?.id]);

  const confirmPick = useCallback(() => {
    if (!draftAddress) return;
    const point = draftAddress;
    const shouldSave = saveDraftPoint && !point.label.startsWith("Buscando dirección");
    if (shouldSave) void saveDraftToAddressBook(point);
    if (pickingFor === "origin") {
      setOrigin(point);
      // Solo al colocar el origen por primera vez (sin destino aún) se aleja
      // la vista para que el cliente note que sigue el marcador 2. Al re-editar
      // el origen el mapa no se mueve para no confundir.
      if (!destination && !origin) revealFirstPoint(point);
    } else {
      setDestination(point);
      setConfirmStep(1);
    }
    fittedRouteKey.current = null; // recalcula el encuadre al volver
    setModeCompact(true);
    setDraftAddress(null);
    setSearchInput("");
    setLocationDetected(false);
    setSaveDraftPoint(false);
    setView("main");
  }, [draftAddress, pickingFor, origin, destination, revealFirstPoint, saveDraftPoint, saveDraftToAddressBook]);

  const selectMode = useCallback((nextMode: Mode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setModeCompact(true);
    // Los puntos ya elegidos siguen siendo válidos; solo cambian las etiquetas.
    if (origin || destination) fittedRouteKey.current = null;
  }, [mode, origin, destination]);



  // ── Validación y CTA ──────────────────────────────────────────────
  // Con Entrega segura el cliente solo decide quién recibe el código:
  //  - «Yo» → se envía al WhatsApp del remitente (no exige datos extra);
  //  - «La persona que recibe» → se necesitan su nombre y su WhatsApp.
  const recipientPhoneDigits = recipientPhone.replace(/\D/g, "");
  const recipientIdentified = recipientName.trim().length > 0 && recipientPhoneDigits.length === 10;
  const recipientGetsCode = pinEnabled && !nipToSender;
  const nipChannel: "sender" | "recipient" | null = !pinEnabled
    ? null
    : nipToSender
      ? "sender"
      : recipientIdentified
        ? "recipient"
        : null;
  // Los datos de quien recibe solo se guardan si hacen falta: para enviarle el
  // código o para avisarle cuando no hay protección activa.
  const includesRecipient = recipientGetsCode || (!pinEnabled && notifyActive);
  const canConfirm =
    Boolean(origin && destination && details.trim() && quote.status === "ready") &&
    (nipChannel !== null || !pinEnabled);

  // Campos compartidos del destinatario: se pintan UNA sola vez, dentro del
  // bloque opcional que los necesita (Proteger la entrega o Avisar).
  const recipientFieldsNode = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className={labelCls} htmlFor="recipient-name">Nombre</label>
        <input
          id="recipient-name"
          value={recipientName}
          onChange={(e) => setRecipientName(e.target.value.slice(0, 60))}
          placeholder="Ej. María Fernández"
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls} htmlFor="recipient-phone">WhatsApp</label>
        <div className="flex items-center gap-2 border-2 border-gray-200 bg-white px-3 py-3 transition focus-within:border-[#09193B]">
          <span className="whitespace-nowrap text-sm font-semibold text-gray-600">+52</span>
          <div className="h-4 w-px bg-gray-300" />
          <input
            id="recipient-phone"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            inputMode="numeric"
            maxLength={10}
            placeholder="4421234567"
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[#09193B] placeholder:text-gray-400 focus:outline-none"
          />
        </div>
        {recipientPhoneDigits.length > 0 && recipientPhoneDigits.length < 10 && (
          <p className="mt-1.5 text-xs font-medium text-[#eb1901]">Ingresa los 10 dígitos del teléfono.</p>
        )}
      </div>
    </div>
  );

  // Controles del canal del código: viven dentro de "Proteger la entrega".
  // Una sola pregunta con dos opciones claras, sin preguntas encadenadas.
  const nipControlsNode = (
    <div className="space-y-2">
      <p className="text-xs font-black text-[#09193B]">¿Quién recibe el código?</p>
      <div role="radiogroup" aria-label="¿Quién recibe el código?" className="grid grid-cols-2 gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={nipToSender}
          onClick={() => setNipToSender(true)}
          className={`flex flex-col justify-center border-2 px-3 py-2.5 text-left transition ${
            nipToSender
              ? "border-[#09193B] bg-[#09193B] text-white"
              : "border-gray-200 bg-white text-[#09193B]"
          }`}
        >
          <span className="block text-sm font-black leading-4">Yo</span>
          <span className={`mt-0.5 block text-[11px] leading-4 ${nipToSender ? "text-white/75" : "text-gray-500"}`}>
            A mi WhatsApp
          </span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!nipToSender}
          onClick={() => setNipToSender(false)}
          className={`flex flex-col justify-center border-2 px-3 py-2.5 text-left transition ${
            !nipToSender
              ? "border-[#09193B] bg-[#09193B] text-white"
              : "border-gray-200 bg-white text-[#09193B]"
          }`}
        >
          <span className="block text-sm font-black leading-4">La persona que recibe</span>
          <span className={`mt-0.5 block text-[11px] leading-4 ${!nipToSender ? "text-white/75" : "text-gray-500"}`}>
            A su WhatsApp
          </span>
        </button>
      </div>
      {nipToSender && (
        <p className="text-[11px] leading-4 text-gray-500">
          Te lo enviamos a tu WhatsApp y tú se lo das al repartidor.
        </p>
      )}
    </div>
  );

  const goToCheckout = useCallback(() => {
    if (!canConfirm || quote.status !== "ready" || !origin || !destination) return;
    const draft = {
      mode,
      origin,
      destination,
      details: details.trim(),
      price: quote.price,
      // Indicaciones opcionales para el repartidor: llegan a la orden como
      // mandadoOriginReference/mandadoDestinationReference y el webhook las
      // envía al repartidor tras el ACEPTO.
      originReference: originReference.trim() || undefined,
      destinationReference: destinationReference.trim() || undefined,
      pinEnabled,
      recipientName: includesRecipient ? recipientName.trim() || undefined : undefined,
      recipientPhone: includesRecipient ? recipientPhoneDigits : "",
      // Declaración y canal del NIP (el servidor decide igualmente con
      // lib/mandado-nip-channel.ts). Si elige "Yo", se registra el fallback al
      // remitente sin obligar al destinatario a tener WhatsApp.
      recipientWhatsAppDeclared: recipientGetsCode,
      senderNipFallbackAccepted: pinEnabled && nipToSender,
      nipRecipient: pinEnabled ? (nipToSender ? "sender" : "recipient") : undefined,
    };
    try {
      sessionStorage.setItem("mandadoCheckoutDraft", JSON.stringify(draft));
    } catch {
      return;
    }
    router.push("/mandado/basket");
  }, [
    canConfirm, quote, mode, origin, destination, details, originReference, destinationReference,
    pinEnabled, recipientName, recipientPhoneDigits, recipientGetsCode, includesRecipient,
    nipToSender, router,
  ]);

  const ctaLabel =
    quote.status === "ready"
      ? `Confirmar Mandado  •  $${quote.price.toFixed(2)}`
      : quote.status === "loading"
        ? "Calculando tu mandado…"
        : quote.status === "outside"
          ? "Fuera de nuestra zona"
          : quote.status === "error"
            ? "No pudimos calcular el costo"
            : "Completa los datos de tu mandado";

  const canContinueConfirmStep =
    confirmStep === 1
      ? Boolean(details.trim()) && (!pinEnabled || nipChannel !== null)
      : canConfirm;

  const confirmStepLabel =
    confirmStep === 1
      ? "Detalles del envío"
      : "Revisa tu mandado";

  const continueConfirm = () => {
    if (!canContinueConfirmStep) return;
    if (confirmStep < 2) setConfirmStep((step) => (step + 1) as ConfirmStep);
    else goToCheckout();
  };

  // Cuando el panel de confirmación está abierto se bloquea el arrastre y el
  // zoom para que el mapa no se mueva (la hoja haría scroll) mientras el
  // cliente completa cada pantalla. La vista de ruta vuelve a ser interactiva.
  const lockMap = view === "main" && progress === "confirm" && !routeOpen;

  useEffect(() => {
    const map = mapRef.current?.map;
    if (!map) return;
    if (lockMap) {
      map.dragPan.disable();
      map.scrollZoom.disable();
      map.doubleClickZoom.disable();
    } else {
      map.dragPan.enable();
      map.scrollZoom.enable();
      map.doubleClickZoom.enable();
    }
  }, [lockMap, mapReady]);

  // ── Comercios visibles en el mapa ──
  // Se mide el recuadro del mapa al terminar de mover, acercar, cambiar de
  // tamaño o plegar la hoja. Así la lista sigue al cliente y no crece sin
  // límite.
  const measureVisibleMap = useCallback(() => {
    const map = mapRef.current?.map;
    if (!map) return;

    // Solo la franja del mapa que queda a la vista: arriba empieza abajo del
    // encabezado y abajo termina donde tapa la hoja.
    const canvas = map.getCanvas();
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const header = pickingHeaderRef.current?.getBoundingClientRect();
    const sheet = pickingSheetRef.current?.getBoundingClientRect();
    const clamp = (value: number) => Math.min(Math.max(0, value), rect.height);
    const top = clamp(header ? header.bottom - rect.top : 0);
    const bottom = clamp(sheet ? sheet.top - rect.top : rect.height);
    if (bottom - top < 40) return;
    const northWest = map.unproject([0, top]);
    const southEast = map.unproject([rect.width, bottom]);
    setMapBounds({
      west: northWest.lng,
      north: northWest.lat,
      east: southEast.lng,
      south: southEast.lat,
    });
  }, []);

  useEffect(() => {
    const map = mapRef.current?.map;
    if (!map || !mapReady) return;
    measureVisibleMap();
    map.on("moveend", measureVisibleMap);
    map.on("resize", measureVisibleMap);
    return () => {
      map.off("moveend", measureVisibleMap);
      map.off("resize", measureVisibleMap);
    };
  }, [mapReady, measureVisibleMap]);

  // Al plegar o desplegar la hoja cambia el mapa visible. Se mide en el
  // siguiente cuadro, cuando el navegador ya aplicó la nueva altura.
  useEffect(() => {
    const frame = requestAnimationFrame(measureVisibleMap);
    return () => cancelAnimationFrame(frame);
  }, [sheetCollapsed, measureVisibleMap]);

  const pinHtml = (url: string) =>
    `<img src="${url}" width="42" height="42" alt="" style="display:block" />`;

  const mapMarkers = useMemo<MapboxMapMarker[]>(() => {
    const list: MapboxMapMarker[] = [];
    const draggable = view !== "picking" && !routeOpen;

    // Comercios cercanos: solo al comprar por el cliente, mientras elige el
    // punto de compra (paso 1) o en la hoja de selección del origen. Al tocar
    // uno se usa como punto de compra y la hoja se cierra.
    const showPlaces =
      mode === "purchase" &&
      (view === "picking" ? pickingFor === "origin" : progress === "step1");
    if (showPlaces) {
      for (const place of mapPlaces) {
        list.push({
          id: `mandado-place-${place.id}`,
          lat: place.lat,
          lng: place.lng,
          html: placePinHtml(place.name),
          anchor: "center",
          zIndex: 6,
          title: place.name,
          onClick: () => pickPlace(place),
        });
      }
    }

    // Dónde está el cliente (o su posición aproximada). Queda debajo de los
    // pines 1 y 2 para no estorbar al elegir los puntos.
    if (userLocation) {
      list.push({
        id: "mandado-user-location",
        lat: userLocation.lat,
        lng: userLocation.lng,
        html: userLocationPinHtml,
        anchor: "center",
        zIndex: 5,
        title: "Tu ubicación aproximada",
      });
    }

    if (origin) {
      list.push({
        id: "mandado-origin",
        lat: origin.lat,
        lng: origin.lng,
        html: pinHtml(pinIcon("1")),
        anchor: "bottom",
        draggable,
        zIndex: 10,
        onClick: () => {
          if (view === "picking" && pickingFor === "destination") {
            setPinHint(true);
            if (pinHintTimer.current) window.clearTimeout(pinHintTimer.current);
            pinHintTimer.current = window.setTimeout(() => setPinHint(false), 2600);
          }
        },
        onDragEnd: (next) => void movePoint(next, "origin"),
      });
    }

    if (destination) {
      list.push({
        id: "mandado-destination",
        lat: destination.lat,
        lng: destination.lng,
        html: pinHtml(pinIcon("2")),
        anchor: "bottom",
        draggable,
        zIndex: 10,
        onDragEnd: (next) => void movePoint(next, "destination"),
      });
    }

    if (draftAddress && view === "picking") {
      list.push({
        id: "mandado-draft",
        lat: draftAddress.lat,
        lng: draftAddress.lng,
        html: pinHtml(pinIcon()),
        anchor: "bottom",
        draggable: true,
        zIndex: 20,
        onDragEnd: (next) => void movePoint(next, "draft"),
      });
    }

    return list;
  }, [userLocation, origin, destination, draftAddress, view, routeOpen, pickingFor, movePoint, mapPlaces, pickPlace, mode, progress]);

  const mapLines = useMemo<MapboxMapLine[]>(() => {
    if (!origin || !destination || view !== "main") return [];
    return [
      {
        id: "mandado-route",
        points: [
          { lat: origin.lat, lng: origin.lng },
          { lat: destination.lat, lng: destination.lng },
        ],
        color: "#EB1901",
        width: routeOpen ? 5 : 4,
        opacity: 0.95,
      },
    ];
  }, [origin, destination, view, routeOpen]);

  return (
    <div ref={mapViewportRef} className="fixed inset-0 overflow-hidden bg-gray-100">
      {/* ── Mapa de fondo (siempre fijo) ── */}
      <div className="absolute inset-0 z-0">
        <MapboxMap
          ref={mapRef}
          className="h-full w-full"
          center={mapCenter}
          zoom={mapZoom}
          styleUrl={MAP_STYLE_URL}
          styleConfig={MAP_STYLE_CONFIG}
          markers={mapMarkers}
          lines={mapLines}
          onLoad={() => {
            setMapReady(true);
            if (pendingGpsRecenter.current && latestGpsLocation.current) {
              centerOnGpsLocation(latestGpsLocation.current);
            } else if (pendingUserFocus.current && latestGpsLocation.current) {
              focusUserLocation(latestGpsLocation.current);
            }
          }}
          onClick={(point) => {
            if (view === "picking") {
              void choosePoint(point);
            } else if (view === "main" && progress === "confirm" && confirmStep === 2 && origin && destination) {
              // Al tocar el mapa se alterna entre ver la ruta y volver a las direcciones
              setRouteOpen((open) => !open);
            }
          }}
        />

        {/* Guía flotante mientras se elige un punto */}
        {view === "picking" && !draftAddress && (
          <div className="pointer-events-none absolute bottom-64 left-1/2 z-10 -translate-x-1/2">
            <div className="flex items-center gap-2 whitespace-nowrap border-2 border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 shadow-[0_8px_28px_rgba(0,0,0,0.18)]">
              <MapPin className="h-4 w-4 text-[#eb1901]" /> Toca el mapa o arrastra el pin
            </div>
          </div>
        )}

        {pinHint && view === "picking" && pickingFor === "destination" && (
          <div className="pointer-events-none absolute left-1/2 top-[42%] z-30 -translate-x-1/2 -translate-y-1/2">
            <div className="animate-pulse bg-[#09193B] px-4 py-2 text-sm font-bold text-white shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
              Este es el punto de recogida. Toca el mapa para elegir la entrega
            </div>
          </div>
        )}

        {view === "main" && progress === "confirm" && confirmStep === 2 && routeOpen && (
          <div className="pointer-events-none absolute left-1/2 top-4 z-30 -translate-x-1/2">
            <div className="flex items-center gap-2 whitespace-nowrap bg-[#09193B] px-4 py-2 text-sm font-bold text-white shadow-[0_8px_28px_rgba(0,0,0,0.35)]">
              {isPickup ? <Bike className="h-4 w-4" /> : <ShoppingBasket className="h-4 w-4" />}
              <span className="flex items-center gap-1.5">
                {isPickup ? "Enviando tu mandado" : "Comprando por ti"}
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#d4e400] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#d4e400]" />
                </span>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Botón flotante: salir en la pantalla de confirmación */}
      {view === "main" && progress === "confirm" && !routeOpen && (
        <button
          onClick={() => router.push("/")}
          className="absolute left-4 top-4 z-40 flex h-11 w-11 items-center justify-center border-2 border-gray-200 bg-white text-[#09193B] shadow-[0_8px_28px_rgba(0,0,0,0.18)] transition active:bg-gray-50"
          aria-label="Salir de mandados"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}

      {/* Botón flotante: cerrar la vista de ruta */}
      {view === "main" && progress === "confirm" && confirmStep === 2 && routeOpen && (
        <button
          onClick={() => setRouteOpen(false)}
          className="absolute left-4 top-4 z-50 flex h-11 w-11 items-center justify-center border-2 border-gray-200 bg-white text-[#09193B] shadow-[0_8px_28px_rgba(0,0,0,0.18)] transition active:bg-gray-50"
          aria-label="Volver a las direcciones"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      {/* Diálogo: elegir una dirección guardada de la libreta compartida */}
      {clerkLoaded && user && (
        <Dialog
          open={addressDialogFor !== null}
          onOpenChange={(open) => {
            if (!open) setAddressDialogFor(null);
          }}
        >
          <DialogContent className="w-[calc(100vw-1.5rem)] max-w-xl overflow-hidden p-0">
            <DialogHeader className="border-b px-5 py-4">
              <DialogTitle>
                {addressDialogFor === "origin"
                  ? isPickup
                    ? "¿Dónde recogemos?"
                    : "¿Dónde compramos?"
                  : "¿A dónde lo entregamos?"}
              </DialogTitle>
            </DialogHeader>
            <div className="max-h-[calc(85vh-6rem)] overflow-y-auto px-4 pb-5 pt-4 sm:px-5">
              <AddressSelector
                userId={user.id}
                onSelect={(address) => {
                  if (addressDialogFor) applySavedAddress(address, addressDialogFor);
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ═══════════ VISTA: ELECCIÓN DE PUNTO EN EL MAPA ═══════════ */}
      <AnimatePresence>
        {view === "picking" && (
          <>
            {/* Tarjeta superior de búsqueda */}
            <motion.div
              key="picking-top"
              ref={pickingHeaderRef}
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -20, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="absolute left-4 right-4 top-4 z-40 sm:left-8 sm:right-8"
            >
              <div className="overflow-visible border-2 border-gray-200 bg-white shadow-[0_8px_28px_rgba(0,0,0,0.18)]">
                <div className="flex items-center gap-3 px-3 pb-1 pt-2">
                  <button
                    onClick={cancelPicking}
                    className="flex h-9 w-9 shrink-0 items-center justify-center text-[#09193B] transition active:bg-gray-100"
                    aria-label="Volver"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#eb1901]">
                      {pickingFor === "origin" ? "Punto de inicio" : "Punto de entrega"}
                    </p>
                    <p className="truncate text-sm font-semibold leading-tight text-[#09193B]">
                      {pickingFor === "origin" ? originTitle : "¿A dónde lo entregamos?"}
                    </p>
                  </div>
                </div>

                {pickingFor === "destination" && origin && (
                  <div className="mx-3 mb-2 flex items-center gap-2 border border-gray-200 bg-gray-50 px-3 py-2">
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center bg-[#09193B]">
                      <CheckCircle className="h-3.5 w-3.5 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold uppercase tracking-wide text-[#09193B]">
                        {mode === "purchase" ? "Tienda confirmada" : "Origen confirmado"}
                      </p>
                      <p className="truncate text-xs text-gray-500">{origin.label}</p>
                    </div>
                  </div>
                )}

                <div className="relative px-3 pb-3">
                  <form onSubmit={searchAddress} className="relative">
                    <MapPin className="absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <Input
                      value={searchInput}
                      onChange={(e) => {
                        skipPrediction.current = false;
                        setSearchInput(e.target.value);
                      }}
                      placeholder="Buscar dirección..."
                      autoComplete="off"
                      className="h-10 pl-9 pr-12 text-sm"
                    />
                    <Button
                      type="submit"
                      size="icon"
                      disabled={searching || !searchInput.trim()}
                      className="absolute right-1 top-1 h-8 w-8 bg-[#09193B] hover:bg-[#162d5c]"
                    >
                      {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                    </Button>
                  </form>

                  {predictions.length > 0 && (
                    <div className="absolute left-3 right-3 top-full z-50 mt-1 overflow-hidden border-2 border-gray-200 bg-white shadow-[0_8px_28px_rgba(0,0,0,0.18)]">
                      {predictions.slice(0, 5).map((prediction) => (
                        <button
                          key={`${prediction.lat}-${prediction.lng}`}
                          type="button"
                          onClick={() => choosePrediction(prediction)}
                          className="flex w-full items-start gap-3 border-b border-gray-100 px-4 py-3 text-left text-sm last:border-0 hover:bg-rose-50"
                        >
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#eb1901]" />
                          <span className="flex-1">{prediction.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    onClick={useMyLocation}
                    disabled={locating}
                    className="mt-2 h-9 w-full border-2 border-gray-200 text-sm font-bold text-[#09193B] hover:bg-gray-50"
                  >
                    {locating ? (
                      <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Detectando ubicación...</>
                    ) : locationDetected ? (
                      <><CheckCircle className="mr-2 h-3.5 w-3.5" /> Ubicación actual detectada</>
                    ) : (
                      <><Navigation className="mr-2 h-3.5 w-3.5" /> Usar mi ubicación</>
                    )}
                  </Button>
                  {locationError && (
                    <p role="alert" className="mt-2 text-xs text-red-600">
                      {locationError}
                    </p>
                  )}
                </div>
              </div>
            </motion.div>

            {/* Panel inferior de confirmación */}
            <motion.div
              key="picking-sheet"
              ref={pickingSheetRef}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: DRIVE_MOTION_DURATION.standard, ease: DRIVE_MOTION_EASE.enter }}
              className="absolute bottom-0 left-0 right-0 z-40"
            >
              <div className={`${DRIVE_ELEVATION.sheet} flex flex-col border-t border-black/[0.06] bg-white`}>
                {/* Barra táctil: baja o sube la hoja para dejar el mapa libre. */}
                <button
                  type="button"
                  onClick={() => setSheetCollapsed((value) => !value)}
                  aria-expanded={!sheetCollapsed}
                  aria-label={sheetCollapsed ? "Mostrar la lista" : "Ocultar la lista y ver el mapa"}
                  className="flex w-full flex-col items-center gap-1 pb-2 pt-4"
                >
                  <span className="h-1 w-10 bg-gray-300" aria-hidden />
                  <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.14em] text-gray-400">
                    {sheetCollapsed ? "Ver negocios y direcciones" : "Ocultar lista"}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${sheetCollapsed ? "rotate-180" : ""}`}
                    />
                  </span>
                </button>

                <div className={`px-6 pb-6 ${sheetCollapsed ? "hidden" : ""}`}>
                  {draftAddress ? (
                    <div className="mb-4 text-center">
                      <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                        {pickingFor === "origin" ? "Punto de recolección" : "Punto de entrega"}
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm font-semibold text-[#09193B]">{draftAddress.label}</p>
                    </div>
                  ) : (
                    <p className="mb-4 text-center text-sm text-gray-500">
                      Toca el mapa, busca una dirección o arrastra el pin
                    </p>
                  )}

                  {/* Comercios de la zona (solo al comprar por el cliente) y
                      direcciones comparten una sola zona con scroll, para que
                      la hoja no tape el mapa en teléfonos pequeños. */}
                  {!draftAddress && (
                  <div className="mb-3 max-h-[32svh] overflow-y-auto text-left">
                  {!isPickup && pickingFor === "origin" && (
                    <div className="mb-3">
                      <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-gray-400">
                        Negocios en el mapa
                      </p>
                      <p className="mb-1.5 text-[11px] leading-4 text-gray-500">
                        Los artículos comprados se cobran aparte en puerta.
                      </p>
                      {placesLoading && places.length === 0 ? (
                        <p className="flex items-center justify-center gap-1.5 border-2 border-gray-200 px-3 py-3 text-[11px] font-semibold text-gray-500">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando negocios…
                        </p>
                      ) : nearbyPlaces.length > 0 ? (
                        <div className="border-2 border-gray-200">
                          {nearbyPlaces.map((place) => (
                            <button
                              key={place.id}
                              type="button"
                              onClick={() => pickPlace(place)}
                              className="flex w-full items-center gap-2.5 border-b border-gray-100 px-3 py-2.5 text-left transition last:border-0 active:bg-gray-50"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-[#EB1901]">
                                <ShoppingBasket className="h-3.5 w-3.5 text-white" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-bold text-[#09193B]">
                                  {place.name}
                                </span>
                                <span className="block truncate text-[11px] text-gray-500">
                                  {place.addressLine || place.category}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10px] font-bold text-gray-400">
                                {place.distance < 1000
                                  ? `${place.distance} m`
                                  : `${(place.distance / 1000).toFixed(1)} km`}
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="border-2 border-gray-200 px-3 py-2.5 text-[11px] leading-4 text-gray-500">
                          No hay negocios en esta parte del mapa. Muévelo, acércalo o elige el punto a mano.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Sugerencias: "Tu ubicación" siempre primero (para saber
                      en dónde estamos) y después el historial de direcciones
                      del cliente, con el mismo origen de datos que el basket. */}
                    <div>
                      <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-gray-400">
                        {clerkLoaded && user && savedAddresses.length > 0
                          ? "Tu ubicación y tus direcciones"
                          : "Tu ubicación"}
                      </p>
                      <div className="border-2 border-gray-200">
                        <button
                          type="button"
                          onClick={pickCurrentLocation}
                          disabled={locatingCurrent}
                          className="flex w-full items-center gap-2.5 border-b border-gray-100 bg-blue-50/50 px-3 py-2.5 text-left transition active:bg-blue-50"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-[#2563EB]">
                            {locatingCurrent ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                            ) : (
                              <Navigation className="h-3.5 w-3.5 text-white" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-bold text-[#09193B]">
                              Tu ubicación
                            </span>
                            <span className="block truncate text-[11px] text-gray-500">
                              {locatingCurrent
                                ? "Buscando tu dirección..."
                                : currentPlaceLabel ||
                                  (userLocation ? "Ubicación detectada en el mapa" : "Usar el GPS del teléfono")}
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                        </button>

                        {clerkLoaded && user && savedAddresses.slice(0, 4).map((address) => (
                          <button
                            key={address.id || address.formattedAddress}
                            type="button"
                            onClick={() => pickSavedAddress(address)}
                            className="flex w-full items-center gap-2.5 border-b border-gray-100 px-3 py-2.5 text-left transition last:border-0 active:bg-gray-50"
                          >
                            <MapPin className="h-4 w-4 shrink-0 text-[#eb1901]" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-bold text-[#09193B]">
                                {address.label}
                              </span>
                              <span className="block truncate text-[11px] text-gray-500">
                                {address.formattedAddress}
                              </span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  )}

                  {isGeocoding && (
                    <p className="mb-3 flex items-center justify-center gap-1.5 text-center text-xs text-gray-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Obteniendo dirección…
                    </p>
                  )}

                  {draftAddress && user && (
                    <button
                      type="button"
                      onClick={() => setSaveDraftPoint((value) => !value)}
                      className={`mb-2 flex w-full items-center gap-2.5 border-2 px-3.5 py-2.5 text-left text-xs transition ${
                        saveDraftPoint
                          ? "border-[#eb1902] bg-[#eb1902]/[0.05] text-[#09193B]"
                          : "border-gray-200 bg-white text-gray-600"
                      }`}
                    >
                      <span
                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center border ${
                          saveDraftPoint ? "border-[#eb1902] bg-[#eb1902]" : "border-gray-300 bg-white"
                        }`}
                      >
                        {saveDraftPoint && <CheckCircle className="h-3 w-3 text-white" />}
                      </span>
                      <span className="flex-1">
                        <strong>Guardar esta dirección</strong>{" "}
                        <span className="text-gray-400">(opcional)</span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-gray-500">
                          La guardamos en tu libreta para usarla después. Si no, solo se usará para este mandado.
                        </span>
                      </span>
                    </button>
                  )}

                  <Button
                    onClick={confirmPick}
                    disabled={!draftAddress}
                    className={`w-full py-3.5 text-base font-black uppercase tracking-wide transition-all active:scale-[0.99] ${
                      draftAddress
                        ? "bg-[#eb1902] text-white hover:bg-[#c11300]"
                        : "cursor-not-allowed bg-gray-200 text-gray-500"
                    }`}
                  >
                    {draftAddress ? (
                      <>Continuar <ChevronRight className="ml-2 h-5 w-5" /></>
                    ) : pickingFor === "origin" ? (
                      "Elige el punto de recolección"
                    ) : (
                      "Elige el punto de entrega"
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ═══════════ VISTA PRINCIPAL: TARJETAS SOBRE EL MAPA ═══════════ */}
      <AnimatePresence>
        {view === "main" && !(progress === "confirm" && routeOpen) && (
          <>
            {/* Control superior: atrás + selector Enviar/Recibir.
                Tras la primera elección se compacta para no tapar el mapa;
                el selector compacto sigue permitiendo cambiar de Enviar a
                Recibir y viceversa. En la confirmación se oculta para dejar
                más espacio al mapa. */}
            {progress !== "confirm" && (
            <motion.div
              key="main-top"
              initial={{ y: -24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -24, opacity: 0 }}
              transition={{ duration: 0.28 }}
              className="absolute left-4 right-4 top-4 z-40 mx-auto w-auto sm:left-8 sm:right-8"
            >
              <div className="w-full">
                {modeCompact ? (
                  <div className="flex items-center gap-2 border-2 border-gray-200 bg-white p-2 shadow-[0_8px_28px_rgba(0,0,0,0.18)]">
                    <button
                      onClick={() => router.push("/")}
                      className="flex h-9 w-9 shrink-0 items-center justify-center text-[#09193B] transition active:bg-gray-100"
                      aria-label="Salir de mandados"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <SegmentedTabs value={mode} onChange={selectMode} options={MODE_OPTIONS} compact layoutId="mode-pill" />
                    </div>
                  </div>
                ) : (
                  <div className="border-2 border-gray-200 bg-white shadow-[0_8px_28px_rgba(0,0,0,0.18)]">
                    <div className="flex items-center gap-3 px-3 pt-3">
                      <button
                        onClick={() => router.push("/")}
                        className="flex h-9 w-9 shrink-0 items-center justify-center text-[#09193B] transition active:bg-gray-100"
                        aria-label="Salir de mandados"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <div>
                            <p className="truncate text-sm font-semibold text-[#09193B]">¿Qué necesitas hoy?</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-3 pb-3 pt-2.5">
                      <SegmentedTabs value={mode} onChange={selectMode} options={MODE_OPTIONS} layoutId="mode-pill" />
                      <p className="mt-2 text-center text-xs leading-4 text-gray-500">
                        {isPickup
                          ? "Pasamos por un artículo y lo entregamos donde indiques."
                          : "Compramos por ti y te lo llevamos. El costo de los productos se paga por separado."}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
            )}

            {/* Panel de tarjetas + CTA fijo */}
            <motion.div
              key="main-sheet"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: DRIVE_MOTION_DURATION.standard, ease: DRIVE_MOTION_EASE.enter }}
              className="absolute inset-x-0 bottom-0 z-40 w-full"
            >
              <div className={`${DRIVE_ELEVATION.sheet} flex flex-col overflow-hidden border-t border-black/[0.06] bg-white`}>
                {/* Altura inteligente según el progreso del flujo (sin flechas).
                    Se usa svh (viewport mínimo estable) en lugar de dvh: en móvil,
                    cuando la barra del navegador se oculta, dvh cambia y la
                    transición de altura anima el panel durante el scroll (se traba).
                    Con svh la altura es estable y la transición solo anima al
                    cambiar de paso. */}
                <div className={`transition-[height] duration-500 ease-in-out ${progress === "confirm" ? "h-[68svh]" : progress === "step2" ? "h-[44svh]" : "h-[38svh]"}`}>
                  <div className="flex h-full flex-col">
                    <div className="flex justify-center pb-1 pt-3">
                      <span className="h-1 w-10 bg-gray-300" aria-hidden />
                    </div>

                    {/* Acceso a la vista de ruta a pantalla completa */}
                    {progress === "confirm" && confirmStep === 2 && (
                      <div className="shrink-0 px-4 pb-2">
                        <button
                          onClick={() => setRouteOpen(true)}
                          className="flex w-full items-center justify-center gap-2 border-2 border-gray-200 bg-white py-2.5 text-sm font-black text-[#09193B] transition active:bg-gray-50"
                        >
                          <Route className="h-4 w-4 text-[#eb1901]" /> Ver ruta en el mapa
                          <ChevronDown className="h-4 w-4 text-gray-400" />
                        </button>
                      </div>
                    )}

                    {/* ── Tarjetas según el paso (fade al cambiar de paso) ── */}
                    {/* touch-pan-y: en iOS/Android el gesto vertical se atribuye
                        explícitamente a este contenedor (scroll del panel) y no se
                        traba ni lo toma el mapa de fondo. */}
                    {/* En "Detalles del envío" las tarjetas van de borde a borde:
                        el bloque no lleva relleno horizontal para que ocupen todo
                        el ancho de la hoja. */}
                    <div className={`min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pb-4 pt-1 ${progress === "confirm" && confirmStep === 1 ? "px-0" : "px-4"}`}>
                      <motion.div
                        key={progress}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, ease: "easeOut" }}
                        className={progress === "confirm" && confirmStep === 1 ? "" : "space-y-3"}
                      >
                      {progress !== "confirm" ? (
                        <p className="text-center text-[11px] font-bold uppercase tracking-wide text-gray-500">
                          {progress === "step1"
                            ? isPickup
                              ? "Elige dónde recogemos"
                              : "Elige dónde compramos"
                            : "¿A dónde lo entregamos?"}
                        </p>
                      ) : (
                        <p className="text-center text-[11px] font-bold uppercase tracking-wide text-gray-500">
                          {confirmStepLabel}
                        </p>
                      )}

                      {/* En el paso 2, el origen ya elegido se muestra compacto */}
                      {progress === "step2" && (
                        <AddressSummaryRow
                          label={isPickup ? "Recolección" : "Compra"}
                          icon={Store}
                          point={origin!}
                          onEdit={() => startPicking("origin")}
                        />
                      )}

                      {/* 1. Recolección (solo se elige en el mapa durante el paso 1) */}
                      {progress === "step1" && (
                      <Card>
                        <div className="mb-2 flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center bg-gray-100">
                            <Store className="h-4 w-4 text-[#09193B]" />
                          </div>
                          <h3 className="text-sm font-bold text-[#09193B]">{originCardTitle}</h3>
                        </div>
                        <button
                          onClick={() => startPicking("origin")}
                          className="flex w-full items-center gap-3 border-2 border-dashed border-gray-200 px-4 py-4 text-left transition hover:border-emerald-500/50 hover:bg-emerald-50/40"
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-gray-100">
                            <Store className="h-5 w-5 text-[#09193B]" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-[#09193B]">{originPlaceholder}</p>
                            <p className="mt-0.5 text-xs text-gray-500">Toca para elegirlo en el mapa</p>
                          </div>
                        </button>

                        {clerkLoaded && user && (
                          <button
                            type="button"
                            onClick={() => setAddressDialogFor("origin")}
                            className="mt-2 flex w-full items-center justify-center gap-1.5 border-2 border-gray-200 bg-white px-4 py-2.5 text-sm font-black text-[#09193B] transition active:bg-gray-50"
                          >
                            <MapPin className="h-4 w-4 text-[#eb1901]" /> Usar una dirección guardada
                          </button>
                        )}
                      </Card>
                      )}

                      {/* 2. Entrega (solo se elige en el mapa durante el paso 2) */}
                      {progress === "step2" && (
                      <Card>
                        <div className="mb-2 flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center bg-gray-100">
                            <House className="h-4 w-4 text-[#09193B]" />
                          </div>
                          <h3 className="text-sm font-bold text-[#09193B]">Entrega</h3>
                        </div>
                        <button
                          onClick={() => startPicking("destination")}
                          className="flex w-full items-center gap-3 border-2 border-dashed border-gray-200 px-4 py-4 text-left transition hover:border-[#eb1902]/50 hover:bg-[#eb1902]/[0.04]"
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-gray-100">
                            <House className="h-5 w-5 text-[#09193B]" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-[#09193B]">Elegir punto de entrega</p>
                            <p className="mt-0.5 text-xs text-gray-500">Toca para elegirlo en el mapa</p>
                          </div>
                        </button>

                        {clerkLoaded && user && (
                          <button
                            type="button"
                            onClick={() => setAddressDialogFor("destination")}
                            className="mt-2 flex w-full items-center justify-center gap-1.5 border-2 border-gray-200 bg-white px-4 py-2.5 text-sm font-black text-[#09193B] transition active:bg-gray-50"
                          >
                            <MapPin className="h-4 w-4 text-[#eb1901]" /> Usar una dirección guardada
                          </button>
                        )}
                      </Card>
                      )}

                      {/* 3. Artículo (solo al confirmar). Va de borde a borde y
                          sin caja interior: solo una línea que lo separa del
                          siguiente bloque. */}
                      {progress === "confirm" && confirmStep === 1 && (
                      <section className="border-b border-gray-200 bg-white px-4 py-4">
                        <div className="mb-2 flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center bg-gray-100">
                            <Package className="h-4 w-4 text-[#09193B]" />
                          </div>
                          <h3 className="text-sm font-bold text-[#09193B]">
                            {isPickup ? "¿Qué vas a enviar?" : "¿Qué quieres que compremos?"}
                          </h3>
                        </div>
                        <textarea
                          value={details}
                          onChange={(e) => setDetails(e.target.value)}
                          placeholder={detailsPlaceholder}
                          maxLength={800}
                          rows={3}
                          className="w-full resize-none border-2 border-gray-200 p-4 text-base leading-6 text-[#09193B] placeholder:text-gray-400 focus:border-[#09193B] focus:outline-none"
                        />
                        <p className="mt-2 text-xs leading-5 text-gray-500">
                          {isPickup
                            ? "Cuéntale al repartidor qué llevará y cómo debe manejarlo."
                            : "Escribe productos, cantidades y cualquier indicación útil. Te confirmamos el total antes de comprar."}
                        </p>
                      </section>
                      )}

                      {/* Detalles OPCIONALES — progressive disclosure: cada
                          función se ofrece como acción compacta y su formulario
                          se despliega EN LÍNEA, justo debajo de la opción. El `+`
                          activa la función directamente (sin paso "Activar"). */}
                      {progress === "confirm" && confirmStep === 1 && (
                      <section className="bg-white px-4 py-4">
                        <h3 className="text-sm font-black text-[#09193B]">
                          ¿Quieres agregar algún detalle?
                        </h3>
                        <p className="mt-0.5 text-xs leading-5 text-gray-500">
                          Opcional. Si no necesitas nada de esto, puedes continuar.
                        </p>
                        {/* Una sola lista con líneas separadoras: cada opción
                            es una fila, no una caja dentro de otra caja. */}
                        <div className="mt-2 divide-y divide-gray-200 border-t border-gray-200">
                          {/* Instrucciones: el `+` despliega los campos aquí mismo. */}
                          <OptionalOption
                            icon={Navigation}
                            label="Instrucciones de entrega"
                            hint="¿Qué debe saber el repartidor?"
                            active={instructionsOpen}
                            onClick={() => setInstructionsOpen((open) => !open)}
                          >
                            <div className="space-y-3 pb-3">
                              <div>
                                <label className={labelCls} htmlFor="origin-reference">
                                  {isPickup ? "Recolección" : "Compra"}{" "}
                                  <span className="font-medium text-gray-400">(opcional)</span>
                                </label>
                                <textarea
                                  id="origin-reference"
                                  value={originReference}
                                  onChange={(e) => setOriginReference(e.target.value.slice(0, 120))}
                                  maxLength={120}
                                  rows={2}
                                  placeholder={
                                    isPickup
                                      ? "Ej. Local rojo junto a la farmacia, entrada por la esquina."
                                      : "Ej. Tienda con toldo rojo, entrada por la calle lateral."
                                  }
                                  className="w-full resize-none border-2 border-gray-200 p-3 text-sm leading-5 text-[#09193B] placeholder:text-gray-400 focus:border-[#09193B] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className={labelCls} htmlFor="destination-reference">
                                  Entrega <span className="font-medium text-gray-400">(opcional)</span>
                                </label>
                                <textarea
                                  id="destination-reference"
                                  value={destinationReference}
                                  onChange={(e) => setDestinationReference(e.target.value.slice(0, 120))}
                                  maxLength={120}
                                  rows={2}
                                  placeholder="Ej. Casa con portón negro, frente al parque."
                                  className="w-full resize-none border-2 border-gray-200 p-3 text-sm leading-5 text-[#09193B] placeholder:text-gray-400 focus:border-[#09193B] focus:outline-none"
                                />
                              </div>
                            </div>
                          </OptionalOption>

                          {/* Proteger la entrega: el `+` activa la función y muestra
                              una sola elección: quién recibe el código. */}
                          <OptionalOption
                            icon={ShieldCheck}
                            label="Proteger la entrega"
                            hint="El repartidor pide un código al entregar."
                            active={pinEnabled}
                            onClick={() => setPinEnabled((value) => !value)}
                          >
                            <div className="space-y-3 pb-3">
                              {nipControlsNode}
                              {recipientGetsCode && (
                                <div className="space-y-1.5">
                                  {recipientFieldsNode}
                                  <p className="text-[11px] leading-4 text-gray-500">
                                    Necesitamos su nombre y su WhatsApp.
                                  </p>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => setPinEnabled(false)}
                                className="w-full text-center text-xs font-bold text-gray-500 underline underline-offset-2"
                              >
                                Desactivar la protección
                              </button>
                            </div>
                          </OptionalOption>

                          {/* Avisar a quien recibe: solo cuando no hay código de por
                              medio, para no mezclar dos funciones. */}
                          {!pinEnabled && (
                            <OptionalOption
                              icon={Phone}
                              label="Avisar a quien recibe"
                              hint="Le avisamos cuando llegue el repartidor."
                              active={notifyActive}
                              onClick={() => setNotifyActive((value) => !value)}
                            >
                              <div className="space-y-3 pb-3">
                                <p className="text-xs leading-5 text-gray-500">
                                  Le enviaremos un aviso por WhatsApp cuando llegue el repartidor.
                                </p>
                                {recipientFieldsNode}
                              </div>
                            </OptionalOption>
                          )}
                        </div>
                      </section>
                      )}

                      {progress === "confirm" && confirmStep === 2 && origin && destination && (
                        <Card>
                          <div className="mb-3 flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center bg-[#eb1902]/10">
                              <CheckCircle className="h-4 w-4 text-[#eb1902]" />
                            </div>
                            <div>
                              <h3 className="text-sm font-bold text-[#09193B]">Tu mandado está listo</h3>
                              <p className="text-xs text-gray-500">Revisa los datos antes de continuar.</p>
                            </div>
                          </div>
                          <div className="space-y-2">
                            <AddressSummaryRow label={originCardTitle} icon={Store} point={origin} onEdit={() => startPicking("origin")} />
                            {originReference.trim() && (
                              <p className="flex items-start gap-1.5 px-1 text-xs text-gray-500">
                                <MessageCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#eb1901]" />
                                {originReference.trim()}
                              </p>
                            )}
                            <AddressSummaryRow label="Entrega" icon={House} point={destination} onEdit={() => startPicking("destination")} />
                            {destinationReference.trim() && (
                              <p className="flex items-start gap-1.5 px-1 text-xs text-gray-500">
                                <MessageCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#eb1901]" />
                                {destinationReference.trim()}
                              </p>
                            )}
                            <div className="bg-gray-50 px-3.5 py-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{isPickup ? "Enviarás" : "Compra"}</p>
                              <p className="mt-0.5 text-sm font-medium text-[#09193B]">{details}</p>
                            </div>
                            {pinEnabled && (
                              <div className="bg-gray-50 px-3.5 py-3 text-xs text-[#09193B]">
                                Protección activada · el código {nipChannel === "recipient" ? "le llega a quien recibe" : "te llega a ti"}
                              </div>
                            )}
                          </div>
                        </Card>
                      )}
                      </motion.div>
                    </div>

                    {/* Avisos de cotización (fuera de zona / error) */}
                    {progress === "confirm" && quote.status === "outside" && (
                      <div className="shrink-0 px-4 pb-2">
                        <div className="border-2 border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800">
                          Todavía no llegamos hasta{" "}
                          {quote.point === "origin" ? "el punto de recolección" : "el punto de entrega"}.{" "}
                          Toca <strong>Editar</strong> para cambiarlo.
                        </div>
                      </div>
                    )}

                    {progress === "confirm" && quote.status === "error" && (
                      <div className="shrink-0 px-4 pb-2">
                        <div className="flex items-center justify-between gap-3 border-2 border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                          <span>No pudimos calcular el costo del mandado.</span>
                          <button
                            type="button"
                            onClick={() => setQuoteNonce((n) => n + 1)}
                            className="shrink-0 font-bold underline underline-offset-2"
                          >
                            Reintentar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* ── CTA fijo: siempre indica el siguiente paso ── */}
                    {progress === "confirm" && (
                    <div className="shrink-0 border-t border-gray-100 bg-white px-4 pt-3" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}>
                      {confirmStep > 1 && (
                        <button
                          type="button"
                          onClick={() => setConfirmStep((step) => (step - 1) as ConfirmStep)}
                          className="mb-2 w-full text-center text-sm font-semibold text-[#09193B]"
                        >
                          Volver al paso anterior
                        </button>
                      )}
                      <Button
                        onClick={continueConfirm}
                        disabled={!canContinueConfirmStep}
                        className={`w-full py-4 text-base font-black uppercase tracking-wide transition-all active:scale-[0.99] ${
                          canContinueConfirmStep
                            ? "bg-[#eb1902] text-white hover:bg-[#c11300]"
                            : "bg-gray-200 text-gray-500"
                        }`}
                      >
                        {confirmStep === 2 ? ctaLabel : <>Continuar <ChevronRight className="ml-2 h-5 w-5" /></>}
                      </Button>
                    </div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}

        {/* ── Vista de ruta a pantalla completa (barra delgada + mapa) ── */}
        {view === "main" && progress === "confirm" && confirmStep === 2 && routeOpen && (
          <motion.div
            key="route-bar"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: DRIVE_MOTION_DURATION.standard, ease: DRIVE_MOTION_EASE.enter }}
            className="absolute inset-x-0 bottom-0 z-40 mx-auto w-full max-w-md"
          >
            <div
              className={`${DRIVE_ELEVATION.sheet} border-t border-black/[0.06] bg-white px-4 pt-3`}
              style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)" }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                  {isPickup ? "Enviando tu mandado" : "Comprando por ti"}
                </p>
                <button
                  onClick={() => setRouteOpen(false)}
                  className="flex shrink-0 items-center gap-1 border-2 border-gray-200 px-3 py-1.5 text-xs font-black text-[#09193B] transition active:bg-gray-50"
                >
                  <ChevronDown className="h-3.5 w-3.5" /> Ver direcciones
                </button>
              </div>
              <Button
                onClick={goToCheckout}
                disabled={!canConfirm}
                className={`w-full py-4 text-base font-black uppercase tracking-wide transition-all active:scale-[0.99] ${
                  canConfirm
                    ? "bg-[#eb1902] text-white hover:bg-[#c11300]"
                    : "bg-gray-200 text-gray-500"
                }`}
              >
                {ctaLabel}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ─────────────────────────── UI helpers ─────────────────────────── */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="border-2 border-gray-200 bg-white p-4">
      {children}
    </section>
  );
}

/**
 * Acción OPCIONAL compacta para el bloque de detalles. Se ve como una acción
 * (no como un campo obligatorio): el usuario entiende que puede ignorarla y
 * continuar. Al tocarla se expande el formulario correspondiente.
 */
function OptionalOption({
  icon: Icon,
  label,
  hint,
  active,
  onClick,
  children,
}: {
  icon: typeof Navigation;
  label: string;
  hint: string;
  active: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-expanded={active}
        className="flex w-full items-center gap-3 py-3 text-left transition active:opacity-70"
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center ${
            active ? "bg-[#eb1902]/10 text-[#eb1902]" : "bg-gray-100 text-[#09193B]"
          }`}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black text-[#09193B]">{label}</span>
          <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>
        </span>
        <span
          aria-hidden
          className={`flex h-6 w-6 shrink-0 items-center justify-center text-white ${
            active ? "bg-[#eb1902]" : "bg-gray-300"
          }`}
        >
          {active ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        </span>
      </button>
      {/* Formulario del detalle: se despliega EN LÍNEA, dentro de la misma
          tarjeta y justo debajo de su opción (nunca al final de la lista). */}
      <AnimatePresence initial={false}>
        {active && children && (
          <motion.div
            key="detail"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: DRIVE_MOTION_DURATION.standard, ease: DRIVE_MOTION_EASE.enter }}
            className="overflow-hidden"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AddressSummaryRow({
  label,
  icon: Icon,
  point,
  onEdit,
}: {
  label: string;
  icon: typeof Store;
  point: AddressPoint;
  onEdit: () => void;
}) {
  return (
    <div className="flex items-center gap-3 border-2 border-gray-200 bg-white p-3.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center bg-gray-100">
        <Icon className="h-4 w-4 text-[#09193B]" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
        <p className="line-clamp-2 text-sm font-semibold leading-5 text-[#09193B]">{point.label}</p>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="flex shrink-0 items-center gap-1 border-2 border-gray-200 px-3 py-1.5 text-xs font-black text-[#09193B] transition active:bg-gray-50"
      >
        <Pencil className="h-3 w-3" /> Editar
      </button>
    </div>
  );
}
