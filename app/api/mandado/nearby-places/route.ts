import { NextResponse } from "next/server";
import { client } from "@/sanity/lib/client";
import { MAPBOX_ACCESS_TOKEN } from "@/lib/mapbox";

// Comercios de la zona (NO registrados en la app) para elegir el punto de
// compra del mandado desde el mapa: farmacias, tiendas, súper y abarrotes.
// La fuente es Mapbox Search Box (categorías de POI), no Sanity.
const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "pharmacy", label: "Farmacia" },
  { id: "convenience_store", label: "Tienda" },
  { id: "supermarket", label: "Súper" },
  { id: "grocery", label: "Abarrotes" },
  { id: "bakery", label: "Panadería" },
  { id: "butcher_shop", label: "Carnicería" },
  { id: "cheese_shop", label: "Cremería" },
  { id: "fishmonger", label: "Pescadería" },
  { id: "market", label: "Mercado" },
  { id: "hardware_store", label: "Ferretería" },
  { id: "stationery", label: "Papelería" },
  { id: "liquor_store", label: "Vinos y licores" },
  { id: "florist", label: "Florería" },
];

const MAX_RESULTS = 60;

// Negocios que ya se pueden pedir dentro de la app: no tienen caso en la lista
// de comercios externos.
const AFFILIATE_NAMES_QUERY = `*[_type == "affiliateStore" && isActive != false].name`;

type Box = { west: number; south: number; east: number; north: number };

type MapboxFeature = {
  geometry?: { coordinates?: number[] };
  properties?: {
    name?: string;
    mapbox_id?: string;
    full_address?: string;
    place_formatted?: string;
    address?: string;
    context?: { place?: { name?: string } };
    distance?: number;
  };
};

const cleanText = (value: unknown) =>
  String(value || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .trim();

// Clave para comparar nombres: sin acentos, minúsculas y solo alfanumérico.
const nameKey = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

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

async function fetchCategory(category: string, box: Box): Promise<MapboxFeature[]> {
  const url = new URL(`https://api.mapbox.com/search/searchbox/v1/category/${category}`);
  url.searchParams.set("access_token", MAPBOX_ACCESS_TOKEN);
  // El recuadro que ve el cliente: la lista cambia al mover el mapa.
  url.searchParams.set(
    "bbox",
    [box.west, box.south, box.east, box.north].map((value) => value.toFixed(6)).join(",")
  );
  url.searchParams.set("language", "es");
  url.searchParams.set("limit", "25");

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 120 },
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { features?: MapboxFeature[] };
    return data.features ?? [];
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const box: Box = {
    west: Number.parseFloat(params.get("west") ?? ""),
    south: Number.parseFloat(params.get("south") ?? ""),
    east: Number.parseFloat(params.get("east") ?? ""),
    north: Number.parseFloat(params.get("north") ?? ""),
  };
  if (
    !Number.isFinite(box.west) ||
    !Number.isFinite(box.south) ||
    !Number.isFinite(box.east) ||
    !Number.isFinite(box.north)
  ) {
    return NextResponse.json({ error: "Falta el recuadro del mapa." }, { status: 400 });
  }

  // Distancia para ordenar: desde el centro del recuadro pedido.
  const point = {
    lat: (box.south + box.north) / 2,
    lng: (box.west + box.east) / 2,
  };

  const [affiliateNames, ...categoryResults] = await Promise.all([
    client
      .fetch<string[]>(AFFILIATE_NAMES_QUERY)
      .then((names) => (names ?? []).map((name) => nameKey(cleanText(name))))
      .catch(() => [] as string[]),
    ...CATEGORIES.map((category) => fetchCategory(category.id, box)),
  ]);

  const affiliate = new Set(affiliateNames.filter(Boolean));
  const seen = new Set<string>();
  const places = categoryResults
    .flatMap((features, index) => {
      const label = CATEGORIES[index]?.label ?? "";
      return features.map((feature) => ({ feature, label }));
    })
    .flatMap(({ feature, label }) => {
      const name = cleanText(feature.properties?.name);
      const coordinates = feature.geometry?.coordinates ?? [];
      const placeLng = Number(coordinates[0]);
      const placeLat = Number(coordinates[1]);
      if (!name || !Number.isFinite(placeLat) || !Number.isFinite(placeLng)) return [];

      const key = feature.properties?.mapbox_id || `${nameKey(name)}:${placeLat.toFixed(5)}`;
      if (seen.has(key)) return [];
      seen.add(key);

      // Un negocio ya disponible en la app no se ofrece aquí.
      if (affiliate.has(nameKey(name))) return [];

      // Solo lo que cae dentro del recuadro pedido.
      if (
        placeLng < box.west ||
        placeLng > box.east ||
        placeLat < box.south ||
        placeLat > box.north
      ) {
        return [];
      }

      const distance = distanceMeters(point, { lat: placeLat, lng: placeLng });

      // El código postal del inicio no ayuda al cliente; y la ciudad no se
      // repite si la calle ya la incluye.
      const street = cleanText(feature.properties?.address).replace(/^\d{5}\s+/, "");
      const city = cleanText(feature.properties?.context?.place?.name);
      const addressLine =
        street && city && nameKey(street).includes(nameKey(city))
          ? street
          : [street, city].filter(Boolean).join(", ");
      return [
        {
          id: key,
          name,
          category: label,
          addressLine,
          lat: placeLat,
          lng: placeLng,
          distance: Math.round(distance),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance)
    // Varias categorías devuelven el mismo comercio y la base trae nombres
    // repetidos: queda el más cercano de cada nombre.
    .filter((place, index, list) => {
      const key = nameKey(place.name);
      return list.findIndex((candidate) => nameKey(candidate.name) === key) === index;
    })
    .slice(0, MAX_RESULTS);

  return NextResponse.json(
    { places },
    { headers: { "Cache-Control": "public, max-age=60" } }
  );
}
