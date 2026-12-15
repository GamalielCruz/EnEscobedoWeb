"use client";

// AddressForm: creación y edición de direcciones por ubicación.
//
// En vez de un formulario de texto ("Dirección completa" + "Etiqueta"), el
// usuario descubre su dirección de tres formas y después la confirma:
//
//   ¿Dónde quieres guardar esta dirección?
//     📍 Usar mi ubicación      → navigator.geolocation → geocodificación inversa
//     🔎 Buscar una dirección   → sugerencias de Mapbox (México)
//     🗺️ Elegir en el mapa      → pin arrastrable + geocodificación inversa
//        ↓
//   Confirma tu ubicación (mapa + dirección encontrada)
//        ↓
//   ¿Cómo quieres guardarla? (Casa · Oficina · Casa de mamá · Otro)
//        ↓
//   Guardar dirección
//
// El resultado es siempre un CustomerAddress estructurado (texto + lat/lng)
// para que restaurantes, cobertura, tarifas, tienda y Mandados lo reutilicen
// sin geocodificar de nuevo.
//
// El mapa y la búsqueda usan Mapbox (components/map/MapboxMap + lib/mapbox.ts).
// La interfaz de props no cambia: los consumidores (AddressManager,
// AddressSelector, AddressPicker) siguen funcionando igual.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  CheckCircle2,
  Home,
  Loader2,
  MapPin,
  MoreHorizontal,
  Navigation,
  Search,
  Users,
} from "lucide-react";
import { CustomerAddress } from "@/lib/customer-address";
import {
  geocodeCustomerAddress,
  mapboxResultToCustomerAddress,
  reverseGeocodeCustomerAddress,
} from "@/lib/address-utils";
import { MAPBOX_STYLE_STREETS, mapboxForwardGeocode } from "@/lib/mapbox";
import {
  MapboxMap,
  type MapboxMapHandle,
  type MapboxMapMarker,
} from "./map/MapboxMap";

const LABEL_OPTIONS = ["Casa", "Oficina", "Casa de mamá", "Otro"] as const;
const DEFAULT_CENTER = { lat: 20.502, lng: -100.145 };

type Step = "start" | "map" | "label";
type AddressStatus = "idle" | "resolving" | "resolved" | "failed";
type Suggestion = { label: string; lat: number; lng: number };

const LABEL_ICONS: Record<string, React.ReactNode> = {
  Casa: <Home className="h-4 w-4" />,
  Oficina: <Briefcase className="h-4 w-4" />,
  "Casa de mamá": <Users className="h-4 w-4" />,
  Otro: <MoreHorizontal className="h-4 w-4" />,
};

const inputCls =
  "box-border w-full min-w-0 max-w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#eb1901] focus:ring-2 focus:ring-[#eb1901]/20";

const PIN_HTML = `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 28 28"><path fill="#EB1901" d="M14 2C9.03 2 5 6.03 5 11c0 6.75 9 15 9 15s9-8.25 9-15c0-4.97-4.03-9-9-9z"/><circle cx="14" cy="11" r="3.2" fill="white"/></svg>'
)}" width="40" height="40" alt="" style="display:block" />`;

export function AddressForm({
  initial,
  onSave,
  busy,
  submitLabel,
  title,
  fixedConfirm = false,
}: {
  /** Dirección existente en modo edición (null en modo crear). */
  initial?: CustomerAddress | null;
  /** Recibe la dirección con la etiqueta ya aplicada. */
  onSave: (address: CustomerAddress) => void;
  busy?: boolean;
  submitLabel?: string;
  /** Encabezado del primer paso (cambia según el contexto de uso). */
  title?: string;
  /** Checkout: el botón "Confirmar ubicación" va suspendido al pie. */
  fixedConfirm?: boolean;
}) {
  // ── Estado del flujo ────────────────────────────────────────────────
  // En edición se abre directo en el mapa con la ubicación actual (si tiene
  // coordenadas) para poder ajustarla sin volver a escribir nada.
  const [step, setStep] = useState<Step>(initial ? "map" : "start");
  const [draft, setDraft] = useState<CustomerAddress | null>(initial ?? null);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [addressStatus, setAddressStatus] = useState<AddressStatus>("idle");
  const [locationError, setLocationError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geocodingFallback, setGeocodingFallback] = useState(false);

  // Búsqueda
  const [searchText, setSearchText] = useState(initial?.formattedAddress ?? "");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const skipPrediction = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<MapboxMapHandle | null>(null);
  const mounted = useRef(true);
  // Indica si el punto actual ya resolvió su dirección (evita geocodificar
  // dos veces el mismo punto al crearse el mapa).
  const resolvedOnceRef = useRef(false);
  // Token de la última geocodificación inversa disparada al mover el pin:
  // si llega una respuesta vieja (drag rápido) se descarta para que el pin
  // no "regrese" a una posición anterior.
  const reverseTokenRef = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);


  const hasCoords = draft?.latitude != null && draft?.longitude != null;

  // ── Mover el pin: actualiza coordenadas y resuelve la dirección ─────
  const movePin = useCallback(
    (lat: number, lng: number) => {
      setAddressStatus("resolving");
      setLocationError(false);
      resolvedOnceRef.current = false;
      const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setDraft((prev) => ({
        id: prev?.id ?? initial?.id ?? "",
        label: prev?.label ?? "",
        formattedAddress: prev?.formattedAddress || fallback,
        street: prev?.street || fallback,
        city: prev?.city || "",
        state: prev?.state || "",
        postalCode: prev?.postalCode || "",
        country: prev?.country || "México",
        latitude: lat,
        longitude: lng,
      }));

      const token = ++reverseTokenRef.current;
      reverseGeocodeCustomerAddress(lat, lng).then((resolved) => {
        if (!mounted.current || token !== reverseTokenRef.current) return;
        if (resolved) {
          resolvedOnceRef.current = true;
          setDraft((prev) => (prev ? { ...prev, ...resolved, latitude: lat, longitude: lng } : null));
          setAddressStatus("resolved");
          skipPrediction.current = true;
          setSearchText(resolved.formattedAddress || fallback);
        } else {
          setAddressStatus("failed");
        }
      });
    },
    [initial?.id]
  );

  // Aplica una dirección ya resuelta (sugerencia o geocode por texto):
  // reemplaza los campos estructurados + coloca el pin en el mapa.
  const applyLocation = useCallback(
    (partial: Partial<CustomerAddress>) => {
      const lat = partial.latitude;
      const lng = partial.longitude;
      if (lat == null || lng == null) return;
      const formattedAddress =
        partial.formattedAddress ||
        [partial.street, partial.city, partial.state].filter(Boolean).join(", ") ||
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      setDraft((prev) => ({
        id: prev?.id ?? initial?.id ?? "",
        label: prev?.label ?? "",
        formattedAddress,
        street: partial.street || formattedAddress,
        city: partial.city || prev?.city || "",
        state: partial.state || prev?.state || "",
        postalCode: partial.postalCode || prev?.postalCode || "",
        country: partial.country || prev?.country || "México",
        latitude: lat,
        longitude: lng,
      }));
      setAddressStatus("resolved");
      setLocationError(false);
      resolvedOnceRef.current = true;
      skipPrediction.current = true;
      setSearchText(formattedAddress);

      mapRef.current?.map?.jumpTo({ center: [lng, lat], zoom: 17 });
    },
    [initial?.id]
  );

  // ── Autocompletado: sugerencias de Mapbox (México) ─────────────────
  useEffect(() => {
    if (step !== "map") {
      setSuggestions([]);
      return;
    }
    const text = searchText.trim();
    if (text.length < 3 || skipPrediction.current) {
      skipPrediction.current = false;
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const results = await mapboxForwardGeocode(text, {
        limit: 5,
        country: "mx",
        language: "es",
      });
      if (cancelled || !mounted.current) return;
      setSuggestions(
        results.map((result) => ({
          label: result.fullAddress || result.label,
          lat: result.latitude,
          lng: result.longitude,
        }))
      );
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchText, step]);

  const chooseSuggestion = async (suggestion: Suggestion) => {
    setSuggestions([]);
    const [match] = await mapboxForwardGeocode(suggestion.label, {
      limit: 1,
      country: "mx",
      language: "es",
      proximity: { lat: suggestion.lat, lng: suggestion.lng },
    });
    const partial = mapboxResultToCustomerAddress(match);
    applyLocation(partial ?? suggestion);
  };

  // Al entrar al mapa con coordenadas (edición o "Usar mi ubicación" con red
  // lenta) se reintenta la geocodificación inversa del punto actual.
  useEffect(() => {
    if (step !== "map" || !hasCoords || resolvedOnceRef.current) return;
    const lat = draft!.latitude as number;
    const lng = draft!.longitude as number;
    reverseGeocodeCustomerAddress(lat, lng).then((resolved) => {
      if (!mounted.current || !resolved) return;
      resolvedOnceRef.current = true;
      // Solo aplica si el pin sigue en el mismo punto que se geocodificó.
      setDraft((prev) =>
        prev && prev.latitude === lat && prev.longitude === lng
          ? { ...prev, ...resolved, latitude: lat, longitude: lng }
          : prev
      );
      setAddressStatus("resolved");
      skipPrediction.current = true;
      setSearchText(resolved.formattedAddress || "");
    });
  }, [step, hasCoords, draft]);

  // ── Geolocalización del dispositivo ─────────────────────────────────
  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError(true);
      return;
    }
    setLocating(true);
    setLocationError(false);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!mounted.current) return;
        setLocating(false);
        setStep("map");
        movePin(coords.latitude, coords.longitude);
        mapRef.current?.map?.jumpTo({
          center: [coords.longitude, coords.latitude],
          zoom: 17,
        });
      },
      () => {
        if (!mounted.current) return;
        setLocating(false);
        setLocationError(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, [movePin]);

  // ── Búsqueda por texto (Enter, sin depender del autocompletado) ─────
  const submitSearch = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const text = searchText.trim();
      if (!text || text.length < 3) return;
      setGeocodingFallback(true);
      setSearching(true);
      const resolved = await geocodeCustomerAddress(text);
      if (!mounted.current) return;
      setGeocodingFallback(false);
      setSearching(false);
      if (resolved && resolved.latitude != null && resolved.longitude != null) {
        applyLocation(resolved);
      } else {
        setAddressStatus("failed");
      }
    },
    [searchText, applyLocation]
  );

  const openMap = useCallback((mode: "search" | "map") => {
    setStep("map");
    if (mode === "search") {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, []);

  const persist = useCallback(
    (rawLabel: string) => {
      const finalLabel = rawLabel.trim().slice(0, 60);
      if (!draft || !finalLabel || busy) return;
      const formattedAddress =
        draft.formattedAddress ||
        [draft.street, draft.city, draft.state].filter(Boolean).join(", ") ||
        "Dirección";
      onSave({
        id: draft.id || initial?.id || "",
        label: finalLabel,
        formattedAddress,
        street: draft.street || formattedAddress,
        city: draft.city || "",
        state: draft.state || "",
        postalCode: draft.postalCode || "",
        country: draft.country || "México",
        latitude: draft.latitude,
        longitude: draft.longitude,
        placeName: draft.placeName,
      });
    },
    [draft, initial?.id, busy, onSave]
  );

  const confirmLocation = useCallback(() => {
    if (!draft) return;
    // Checkout: sin formulario de etiqueta. Se guarda directo en la libreta
    // usando el nombre que el cliente acaba de confirmar (lugar o dirección).
    if (fixedConfirm && !initial) {
      persist(draft.placeName || draft.street || draft.formattedAddress || "Domicilio");
      return;
    }
    setStep("label");
  }, [draft, initial, fixedConfirm, persist]);

  const save = () => persist(label);

  const displayAddress = draft?.formattedAddress || draft?.street || "";
  const cityLine = [draft?.city, draft?.state].filter(Boolean).join(", ");
  // Se puede confirmar con un punto en el mapa o con una dirección de texto
  // (p. ej. una dirección antigua sin coordenadas que solo se está editando).
  const canConfirm = Boolean(draft) && (hasCoords || Boolean(displayAddress));

  // ── Paso 1: ¿Dónde quieres guardar esta dirección? ──────────────────
  if (step === "start") {
    return (
      <div className="space-y-3">
        <p className="text-sm font-bold text-gray-900">
          {title ?? "¿Dónde quieres guardar esta dirección?"}
        </p>

        <button
          type="button"
          onClick={requestLocation}
          disabled={locating}
          className="flex w-full items-center gap-3 rounded-xl border border-[#eb1901]/30 bg-white p-3 text-left transition hover:border-[#eb1901] hover:bg-rose-50"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-[#eb1901]">
            {locating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Navigation className="h-5 w-5" />}
          </span>
          <span className="min-w-0 flex-1 text-sm font-bold text-gray-900">Usar mi ubicación</span>
        </button>

        <button
          type="button"
          onClick={() => openMap("search")}
          className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 text-left transition hover:border-[#eb1901] hover:bg-rose-50"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700">
            <Search className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1 text-sm font-bold text-gray-900">Buscar una dirección</span>
        </button>

        <button
          type="button"
          onClick={() => openMap("map")}
          className="flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 text-left transition hover:border-[#eb1901] hover:bg-rose-50"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700">
            <MapPin className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1 text-sm font-bold text-gray-900">Elegir en el mapa</span>
        </button>

        {locationError && (
          <p className="border-l-2 border-[#EB1902] pl-3 text-xs font-semibold leading-relaxed text-[#09193B]">
            No pudimos acceder a tu ubicación. Elígela con cualquiera de las opciones de arriba.
          </p>
        )}
      </div>
    );
  }

  const pinMarkers: MapboxMapMarker[] = hasCoords
    ? [
        {
          id: "address-pin",
          lat: draft!.latitude as number,
          lng: draft!.longitude as number,
          html: PIN_HTML,
          anchor: "bottom",
          draggable: true,
          onDragEnd: (next) => movePin(next.lat, next.lng),
        },
      ]
    : [];

  // ── Paso 2: Confirma tu ubicación (mapa) ────────────────────────────
  if (step === "map") {
    return (
      <div className="space-y-3">
        {/* Volver + búsqueda + usar mi ubicación */}
        <div className="flex items-stretch gap-2">
        {!initial && (
          <button
            type="button"
            onClick={() => setStep("start")}
            aria-label="Volver"
            className="flex w-[42px] shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <form onSubmit={submitSearch} className="relative min-w-0 flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            ref={searchInputRef}
            value={searchText}
            onChange={(event) => {
              skipPrediction.current = false;
              setSearchText(event.target.value);
            }}
            autoComplete="off"
            placeholder="Busca calle, colonia, lugar o negocio"
            className={inputCls}
          />
          {geocodingFallback || searching ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />
          ) : null}

          {suggestions.length ? (
            <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl">
              {suggestions.map((suggestion) => (
                <button
                  key={`${suggestion.lat}-${suggestion.lng}`}
                  type="button"
                  onClick={() => void chooseSuggestion(suggestion)}
                  className="flex w-full items-start gap-2 border-b border-gray-100 px-3 py-2.5 text-left text-xs last:border-0 hover:bg-rose-50"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#eb1901]" />
                  <span>{suggestion.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </form>

        <button
          type="button"
          onClick={requestLocation}
          disabled={locating}
          aria-label="Usar mi ubicación"
          title="Usar mi ubicación"
          className="flex w-[42px] shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-[#eb1901] transition hover:border-[#eb1901] hover:bg-rose-50 disabled:opacity-60"
        >
          {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
        </button>
        </div>

        {/* Mapa */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-100">
          <MapboxMap
            ref={mapRef}
            styleUrl={MAPBOX_STYLE_STREETS}
            followCenter={false}
            className="h-64 w-full sm:h-72"
            center={
              hasCoords
                ? { lat: draft!.latitude as number, lng: draft!.longitude as number }
                : DEFAULT_CENTER
            }
            zoom={hasCoords ? 17 : 13}
            markers={pinMarkers}
            onClick={(next) => {
              const firstPoint = !hasCoords;
              movePin(next.lat, next.lng);
              // Solo el primer punto acerca el mapa; después la cámara no se
              // mueve al tocar/arrastrar para que el pin quede donde se soltó.
              if (firstPoint) {
                mapRef.current?.map?.jumpTo({ center: [next.lng, next.lat], zoom: 17 });
              }
            }}
          />
        </div>

        {/* Confirmación: el mapa y el buscador ya muestran la dirección, así que
            aquí solo se destaca el lugar detectado (si lo hay) y se confirma. */}
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          {addressStatus === "resolving" ? (
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <Loader2 className="h-4 w-4 animate-spin text-[#eb1901]" /> Obteniendo dirección…
            </p>
          ) : hasCoords && draft?.placeName ? (
            <p className="flex items-center gap-1.5 text-sm font-black text-gray-900">
              <Building2 className="h-4 w-4 shrink-0 text-[#eb1901]" />
              <span className="truncate">{draft.placeName}</span>
            </p>
          ) : null}

          {addressStatus === "failed" && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              No encontramos la dirección exacta de este punto. Puedes confirmarla igualmente o mover el pin.
            </p>
          )}
          {locationError && !hasCoords && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              No pudimos acceder a tu ubicación. Busca una dirección o elige el punto en el mapa.
            </p>
          )}

          {!fixedConfirm && (
            <button
              type="button"
              onClick={confirmLocation}
              disabled={!canConfirm || busy}
              className="box-border w-full rounded-full bg-[#eb1901] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c91602] disabled:bg-gray-300"
            >
              Confirmar ubicación
            </button>
          )}
        </div>

        {/* Checkout: CTA suspendido al pie, igual que en el paso 1. */}
        {fixedConfirm && (
          <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 border-t-2 border-gray-200 bg-white px-4 pb-3 pt-3 lg:static lg:mt-3 lg:border-0 lg:bg-transparent lg:p-0">
            <div className="mx-auto max-w-3xl">
              <button
                type="button"
                onClick={confirmLocation}
                disabled={!canConfirm || busy}
                className="w-full bg-[#EB1902] px-4 py-4 font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
              >
                Confirmar ubicación
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Paso 3: ¿Cómo quieres guardar esta dirección? (etiqueta) ────────
  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-gray-900">¿Cómo quieres guardar esta dirección?</p>

      {displayAddress && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50/50 p-3">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#70E000]" />
          <div className="min-w-0">
            {draft?.placeName && (
              <p className="flex items-center gap-1.5 text-sm font-black text-gray-900">
                <Building2 className="h-4 w-4 shrink-0 text-[#eb1901]" />
                <span className="truncate">{draft.placeName}</span>
              </p>
            )}
            <p className={draft?.placeName ? "text-xs text-gray-600" : "text-xs font-bold text-gray-900"}>
              {displayAddress}
            </p>
            {cityLine && <p className="text-xs text-gray-500">{cityLine}</p>}
            {hasCoords && (
              <p className="mt-0.5 text-[11px] text-gray-400">
                {Number(draft!.latitude).toFixed(5)}, {Number(draft!.longitude).toFixed(5)}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {LABEL_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setLabel(option)}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
              label === option
                ? "border-[#eb1901] bg-rose-50 text-[#eb1901]"
                : "border-gray-200 bg-white text-gray-700 hover:border-[#eb1901]/40"
            }`}
          >
            {LABEL_ICONS[option]}
            {option}
          </button>
        ))}
      </div>

      <div className="relative">
        <input
          value={label}
          onChange={(event) => setLabel(event.target.value.slice(0, 60))}
          maxLength={60}
          autoComplete="off"
          placeholder="Etiqueta personalizada…"
          className="box-border w-full min-w-0 max-w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#eb1901] focus:ring-2 focus:ring-[#eb1901]/20"
        />
      </div>

      <button
        onClick={save}
        disabled={!label.trim() || busy}
        className="box-border w-full min-w-0 max-w-full rounded-full bg-[#eb1901] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c91602] disabled:bg-gray-300"
      >
        {busy ? (
          <span className="inline-flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Guardando…
          </span>
        ) : (
          submitLabel ?? (initial ? "Guardar cambios" : "Guardar dirección")
        )}
      </button>

      <button
        type="button"
        onClick={() => setStep("map")}
        className="w-full text-center text-xs font-semibold text-gray-500 transition hover:text-gray-700"
      >
        Ajustar ubicación
      </button>
    </div>
  );
}
