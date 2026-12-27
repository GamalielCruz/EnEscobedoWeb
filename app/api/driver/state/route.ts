import { NextResponse } from "next/server";
import { requireDriver } from "@/lib/driver-auth";
import {
  fetchAssignedOrders,
  type OrderDoc,
} from "@/lib/driver-actions";
import {
  checkDeliveryPinGate,
  type DeliveryPinOrder,
} from "@/lib/delivery-pin-gate";
import { mandadoDriverState } from "@/lib/mandado-driver-flow";
import { haversineKm } from "@/lib/dispatch/dispatch-core";
import { estimateEtaMinutes } from "@/lib/dispatch/dispatch-format";

export const dynamic = "force-dynamic";

type DriverOrderDTO = {
  orderNumber: string;
  serviceKind: "restaurant" | "mandado";
  storeName: string;
  destLabel: string;
  storeLat: number;
  storeLng: number;
  destLat: number;
  destLng: number;
  routeKm: number | null;
  etaMinutes: number | null;
  dispatchStatus: string;
  /**
   * Restaurante: sello del repartidor al confirmar la recolección. La etapa se
   * deriva en la app (con el sello → tramo de entrega). `null` si no aplica o
   * aún no se confirmó. En mandados no se usa (manda `mandadoState`).
   */
  restaurantPickedUpAt: string | null;
  mandadoState: "assigned" | "pickup_arrival" | "en_route" | "destination_arrival" | "delivered" | null;
  /** Sello del repartidor al recoger el pedido en la tienda (restaurantes). */
  driverPickupCompletedAt: string | null;
  mandadoOriginLabel: string | null;
  mandadoDestinationLabel: string | null;
  mandadoDetails: string | null;
  mandadoOriginReference: string | null;
  mandadoDestinationReference: string | null;
  /** Dirección de la tienda/punto de recogida (información secundaria). */
  storeAddress: string | null;
  /** Logo de la tienda, ya dimensionado para la miniatura del panel. */
  storeImageUrl: string | null;
  /** Qué recoger: nombres de productos (restaurantes) hasta 3. */
  itemsSummary: string[] | null;
  /** Foto de cada producto del resumen, en el mismo orden. */
  itemsImageUrls: (string | null)[] | null;
  /** Cantidad de cada producto del resumen, en el mismo orden. */
  itemsQuantities: (number | null)[] | null;
  paymentLabel: string;
  totalPrice: number;
  /** Nombre del cliente/destinatario (para el contexto de entrega). */
  customerName: string | null;
  /** true ⇔ la entrega requiere NIP (calculado con el gate real del servidor). */
  requiresDeliveryPin: boolean;
};

type DriverOfferDTO = {
  orderNumber: string;
  serviceKind: "restaurant" | "mandado";
  /** Envío (delivery) o recibo (pickup): se muestra junto al cronómetro. */
  orderType: "delivery" | "pickup" | null;
  storeName: string;
  destLabel: string;
  storeLat: number;
  storeLng: number;
  destLat: number;
  destLng: number;
  routeKm: number | null;
  etaMinutes: number | null;
  paymentLabel: string;
  totalPrice: number;
  /** Ganancia del repartidor por este servicio (null si el pedido no la trae). */
  driverPayout: number | null;
  /** Logo del restaurante (null en mandados o si la tienda no tiene imagen). */
  storeImageUrl: string | null;
  /** Dirección del punto de recogida (a dónde va el repartidor primero). */
  storeAddress: string | null;
  /** Zona/ciudad del punto de recogida (null en mandados: solo hay dirección). */
  storeZone: string | null;
  /** Zona/ciudad de entrega (título del destino, p. ej. "General Escobedo"). */
  destZone: string | null;
  /** Ventana vigente: PENDING_DELIVERY = entrega; ACTIVE = respuesta (14 s). */
  offerExpiresAt: string;
  offerStatus: "pending_delivery" | "active" | null;
  offerId: string | null;
  offerCreatedAt: string | null;
  offerDeliveryDeadlineAt: string | null;
  offerShownAt: string | null;
  /** Reloj del servidor al consultar (para no confiar en el reloj del teléfono). */
  serverNow: string;
  mandadoOriginLabel: string | null;
  mandadoDestinationLabel: string | null;
};

type DriverStateResponse = {
  connected: boolean;
  estado: "available" | "offline" | "busy" | "offer_pending";
  disponibleHasta: string | null;
  connectedMinutes: number;
  location: { lat: number; lng: number } | null;
  orders: DriverOrderDTO[];
  offer: DriverOfferDTO | null;
  demandSpots: {
    id: string;
    lat: number;
    lng: number;
    /** Minutos que el pedido lleva esperando repartidor (server clock). */
    waitingMinutes: number;
    /** Lugar del pedido (ciudad/colonia o negocio) para el aviso de demanda. */
    label?: string | null;
  }[];
  /** true ⇔ hay orden activa (servicio en curso, independiente de la sesión). */
  inService: boolean;
  /** true ⇔ sesión de disponibilidad vigente (disponible + disponibleHasta > now). */
  sessionValid: boolean;
  /** Intención: false = no recibirá nuevas ofertas al terminar el servicio. */
  aceptaNuevasOfertas: boolean;
  /** Diagnostic: server clock at query time (ISO) */
  serverNow?: string;
  /** Diagnostic: seconds until offer expires (server clock) */
  offerTtlRemaining?: number | null;
};

function paymentLabel(paymentMethod?: string): string {
  return paymentMethod === "cash_on_delivery" || paymentMethod === "cash_on_pickup"
    ? "Efectivo"
    : "Pagado";
}

function toFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Imagen recortada a cuadrado 96×96 (miniatura 36 px, pantallas 2–3x). */
function thumbnailUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}w=96&h=96&fit=crop&auto=format`;
}

function deriveEstado(driver: {
  disponible?: boolean;
  estadoDisponibilidad?: string;
  bloqueado?: boolean;
  activeOrders?: unknown[];
}): "available" | "offline" | "busy" | "offer_pending" {
  if (driver.bloqueado) return "offline";
  if (driver.estadoDisponibilidad === "busy") return "busy";
  if (driver.estadoDisponibilidad === "offer_pending") return "offer_pending";
  if (driver.estadoDisponibilidad === "available" && driver.disponible) return "available";
  return "offline";
}

function mapOrderDTO(order: OrderDoc): DriverOrderDTO {
  // El requisito de NIP se decide SIEMPRE con el gate real del servidor
  // (misma lógica que WhatsApp webhook y la validación de entrega). El
  // cliente solo recibe el booleano; nunca evalúa reglas de NIP.
  const pinGate = checkDeliveryPinGate(order as unknown as DeliveryPinOrder);
  const requiresDeliveryPin = pinGate.action === "request_pin";
  const storeLat = toFinite(order.storeLat);
  const storeLng = toFinite(order.storeLng);
  const destLat = toFinite(order.destLat);
  const destLng = toFinite(order.destLng);
  const routeKm =
    storeLat !== null && storeLng !== null && destLat !== null && destLng !== null
      ? haversineKm({ lat: storeLat, lng: storeLng }, { lat: destLat, lng: destLng })
      : null;

  return {
    orderNumber: order.orderNumber,
    serviceKind: (order.serviceKind === "mandado" ? "mandado" : "restaurant") as "restaurant" | "mandado",
    storeName: order.storeName ?? "Tienda",
    destLabel: order.destLabel ?? "Ver pedido",
    storeLat: storeLat ?? 0,
    storeLng: storeLng ?? 0,
    destLat: destLat ?? 0,
    destLng: destLng ?? 0,
    routeKm,
    etaMinutes: estimateEtaMinutes(routeKm),
    dispatchStatus: order.dispatchStatus ?? "",
    restaurantPickedUpAt: order.restaurantPickedUpAt ?? null,
    driverPickupCompletedAt: order.driverPickupCompletedAt ?? null,
    mandadoState: mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]),
    mandadoOriginLabel: order.mandadoOriginLabel ?? null,
    mandadoDestinationLabel: order.mandadoDestinationLabel ?? null,
    mandadoDetails: order.mandadoDetails ?? null,  mandadoOriginReference: order.mandadoOriginReference ?? null,
  mandadoDestinationReference: order.mandadoDestinationReference ?? null,
  storeAddress: order.storeAddress?.trim() ? order.storeAddress.trim() : null,
  storeImageUrl: thumbnailUrl(order.storeImageUrl),
  /** Qué recoger: mandados usan `mandadoDetails`; restaurantes, los productos. */
  itemsSummary: Array.isArray(order.itemsSummary)
    ? order.itemsSummary.filter((item): item is string => typeof item === "string" && item.length > 0)
    : null,
  itemsImageUrls: Array.isArray(order.itemsImageUrls)
    ? order.itemsImageUrls.map((url) => thumbnailUrl(url))
    : null,
  itemsQuantities: Array.isArray(order.itemsQuantities)
    ? order.itemsQuantities.map((q) => toFinite(q))
    : null,
  paymentLabel: paymentLabel(order.paymentMethod),
  totalPrice: Number(order.totalPrice ?? 0),
  customerName: order.customerName?.trim() ? order.customerName.trim() : null,
  requiresDeliveryPin,
};
}

function mapOfferDTO(order: OrderDoc, serverNow: string): DriverOfferDTO {
  const storeLat = toFinite(order.storeLat);
  const storeLng = toFinite(order.storeLng);
  const destLat = toFinite(order.destLat);
  const destLng = toFinite(order.destLng);
  const routeKm =
    storeLat !== null && storeLng !== null && destLat !== null && destLng !== null
      ? haversineKm({ lat: storeLat, lng: storeLng }, { lat: destLat, lng: destLng })
      : null;

  return {
    orderNumber: order.orderNumber,
    serviceKind: (order.serviceKind === "mandado" ? "mandado" : "restaurant") as "restaurant" | "mandado",
    orderType:
      order.orderType === "pickup"
        ? "pickup"
        : order.orderType === "delivery"
          ? "delivery"
          : null,
    storeName: order.storeName ?? "Tienda",
    destLabel: order.destLabel ?? "Ver pedido",
    storeLat: storeLat ?? 0,
    storeLng: storeLng ?? 0,
    destLat: destLat ?? 0,
    destLng: destLng ?? 0,
    routeKm,
    etaMinutes: estimateEtaMinutes(routeKm),
    paymentLabel: paymentLabel(order.paymentMethod),
    totalPrice: Number(order.totalPrice ?? 0),
    // La ganancia del repartidor NUNCA se deriva del total del cliente.
    driverPayout:
      order.driverPayout != null && Number.isFinite(Number(order.driverPayout))
        ? Number(order.driverPayout)
        : null,
    storeImageUrl: thumbnailUrl(order.storeImageUrl),
    storeAddress: order.storeAddress?.trim() ? order.storeAddress.trim() : null,
    storeZone: order.storeZone?.trim() ? order.storeZone.trim() : null,
    destZone: order.destZone?.trim() ? order.destZone.trim() : null,
    offerExpiresAt: order.deliveryOfertaExpiresAt ?? "",
    offerStatus:
      order.offerStatus === "pending_delivery" || order.offerStatus === "active"
        ? order.offerStatus
        : null,
    offerId: order.offerId ?? null,
    offerCreatedAt: order.offerCreatedAt ?? null,
    offerDeliveryDeadlineAt: order.offerDeliveryDeadlineAt ?? null,
    offerShownAt: order.offerShownAt ?? null,
    serverNow,
    mandadoOriginLabel: order.mandadoOriginLabel ?? null,
    mandadoDestinationLabel: order.mandadoDestinationLabel ?? null,
  };
}

export async function GET() {
  const auth = await requireDriver();
  if (!auth.ok) return auth.error;

  const { repartidor, userId } = auth;

  try {
    const now = Date.now();

    // Fetch assigned orders PRIMERO: la orden activa tiene prioridad para
    // reconstruir el estado del servicio (reload, sesión expirada, corte de
    // conexión). La UI nunca debe asumir "sin sesión → desconectado" si
    // existe una orden activa.
    const rawOrders = await fetchAssignedOrders(repartidor._id);
    const orders = (rawOrders ?? []).map(mapOrderDTO);

    // Sesión de disponibilidad vigente (eje DISPONIBILIDAD).
    const sessionValid =
      repartidor.disponible === true &&
      repartidor.estadoDisponibilidad !== "offline" &&
      (!repartidor.disponibleHasta ||
        new Date(repartidor.disponibleHasta).getTime() > now);

    // En servicio (eje SERVICIO) manda sobre la sesión: con orden activa el
    // repartidor sigue en servicio aunque la sesión haya expirado.
    const inService = orders.length > 0;
    const connected = sessionValid || inService;

    const estado: DriverStateResponse["estado"] = inService
      ? "busy"
      : deriveEstado(repartidor);

    // Connected minutes
    const connectedMinutes =
      repartidor.disponibleDesde && connected
        ? Math.max(0, Math.round((now - new Date(repartidor.disponibleDesde).getTime()) / 60000))
        : 0;

    // Check for active offer (order offered to this driver)
    // Se incluyen tanto PENDING_DELIVERY (ventana de entrega) como ACTIVE
    // (ventana de respuesta); ambas mantienen `deliveryOfertaExpiresAt` vigente.
    const offerQuery = `*[_type == "order" && offeredTo._ref == $driverId && dispatchStatus == "offered" && !defined(repartidorAsignado) && status != "delivered" && status != "cancelled" && defined(deliveryOfertaExpiresAt) && deliveryOfertaExpiresAt > $now] | order(orderDate asc)[0]{
      _id, _rev, orderNumber, serviceKind, orderType, orderStatus, status, dispatchStatus,
      paymentMethod, totalPrice, driverPayout, deliveryOfertaExpiresAt,
      offerStatus, offerId, offerCreatedAt, offerDeliveryDeadlineAt, offerShownAt,
      "repartidorAsignadoRef": repartidorAsignado._ref,
      "offeredToRef": offeredTo._ref,
      mandadoPickupAtDoor, mandadoEnRuta,
      "storeName": coalesce(affiliateStore->name, select(serviceKind == "mandado" => "Punto de inicio")),
      "destLabel": coalesce(shippingAddress.line1, mandadoDestination.label),
      "storeLat": coalesce(affiliateStore->coordinates.latitude, mandadoOrigin.lat),
      "storeLng": coalesce(affiliateStore->coordinates.longitude, mandadoOrigin.lng),
      "destLat": coalesce(shippingAddress.latitude, mandadoDestination.lat),
      "destLng": coalesce(shippingAddress.longitude, mandadoDestination.lng),
      "mandadoOriginLabel": mandadoOrigin.label,
      "mandadoDestinationLabel": mandadoDestination.label,
      "storeImageUrl": affiliateStore->image.asset->url,
      "storeAddress": coalesce(affiliateStore->address.street, mandadoOrigin.label),
      "storeZone": affiliateStore->address.city,
      "destZone": coalesce(shippingAddress.city, mandadoDestination.label)
    }`;

    const { backendClient } = await import("@/sanity/lib/backendClient");
    const serverNow = new Date().toISOString();
    const rawOffer = await backendClient.fetch<OrderDoc | null>(offerQuery, {
      driverId: repartidor._id,
      now: serverNow,
    });

    const offer = rawOffer ? mapOfferDTO(rawOffer, serverNow) : null;

    // Pedidos en cola (sin repartidor): coordenadas de recogida + antigüedad.
    const rawWaiting = await backendClient.fetch<
      {
        id: string;
        lat: number;
        lng: number;
        label?: string | null;
        orderDate?: string | null;
        scheduledDispatchAt?: string | null;
      }[]
    >(
      `*[_type == "order" && dispatchStatus == "waiting_for_driver" && !defined(repartidorAsignado) && !defined(offeredTo) && status != "delivered" && status != "cancelled" && orderStatus != "cancelled" && orderStatus != "delivered" && orderStatus != "completed"][0...10]{
        "id": _id,
        "lat": coalesce(affiliateStore->coordinates.latitude, mandadoOrigin.lat),
        "lng": coalesce(affiliateStore->coordinates.longitude, mandadoOrigin.lng),
        "label": coalesce(affiliateStore->address.city, affiliateStore->address.street, affiliateStore->name, mandadoOrigin.label),
        orderDate,
        scheduledDispatchAt
      }`
    ).catch(() => []);
    const nowMs = now;
    const demandSpots = (rawWaiting ?? [])
      .map((s) => {
        const lat = toFinite(s.lat);
        const lng = toFinite(s.lng);
        if (lat === null || lng === null) return null;
        // Un pedido programado espera desde que entra a la cola de despacho,
        // no desde que el cliente lo creó.
        const startedAt = s.scheduledDispatchAt ?? s.orderDate ?? null;
        const startedMs = startedAt ? new Date(startedAt).getTime() : NaN;
        const waitingMinutes = Number.isFinite(startedMs)
          ? Math.max(0, Math.round((nowMs - startedMs) / 60_000))
          : 0;
        return { id: s.id, lat, lng, waitingMinutes, label: s.label ?? null };
      })
      .filter(
        (s): s is NonNullable<typeof s> => s !== null
      );

    // Diagnostic: log clock comparison
    if (offer?.offerExpiresAt) {
      const ttlRemaining = Math.round((new Date(offer.offerExpiresAt).getTime() - new Date(serverNow).getTime()) / 1000);
      console.log("[driver-state] diagnostic", {
        serverNow,
        offerExpiresAt: offer.offerExpiresAt,
        ttlRemainingSeconds: ttlRemaining,
        offerReturnedByGROQ: true,
      });
    }

    // Location
    const loc = repartidor.ultimaUbicacion;
    const location =
      loc && toFinite(loc.lat) !== null && toFinite(loc.lng) !== null
        ? { lat: loc.lat!, lng: loc.lng! }
        : null;

    const response: DriverStateResponse = {
      connected,
      estado,
      disponibleHasta: sessionValid ? repartidor.disponibleHasta ?? null : null,
      connectedMinutes,
      location,
      orders,
      offer,
      demandSpots,
      inService,
      sessionValid,
      aceptaNuevasOfertas: repartidor.aceptaNuevasOfertas !== false,
      serverNow,
      offerTtlRemaining: offer?.offerExpiresAt
        ? Math.round((new Date(offer.offerExpiresAt).getTime() - new Date(serverNow).getTime()) / 1000)
        : null,
    };

    return NextResponse.json(response, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[driver-state] Error cargando estado", {
      userId,
      repartidorId: repartidor._id,
      error: error instanceof Error ? { message: error.message, stack: error.stack } : error,
    });

    return NextResponse.json(
      {
        error: "No pudimos cargar el estado del repartidor. Intenta nuevamente en unos segundos.",
      },
      { status: 500 }
    );
  }
}
