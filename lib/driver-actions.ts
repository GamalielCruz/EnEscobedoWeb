// ────────────────────────────────────────────────────────────────────
// Funciones compartidas de transición de estado del conductor.
// WhatsApp webhook Y Drive API importan estas funciones.
//
// Cada función:
//   1. Valida el estado actual (fetch + derive)
//   2. Aplica patch con ifRevisionId (concurrencia)
//   3. Registra appendOrderEvent
//   4. Ejecuta side effects (Baserow, Dispatch, NIP, settlement)
//   5. Retorna el nuevo estado
//
// WhatsApp aporta: notificaciones WhatsApp (sendBotMessage, etc.)
// driver-actions aporta: transiciones de estado + side effects compartidos
// ────────────────────────────────────────────────────────────────────

import { backendClient } from "@/sanity/lib/backendClient";
import { appendOrderEvent, type OrderEventType } from "@/lib/order-events";
import {
  isOrderCancellationReason,
  orderCancellationReasonLabel,
  CANCELLATION_NOTE_MAX_LENGTH,
} from "@/lib/order-cancellation";
import { mandadoDriverState, type MandadoDriverState } from "@/lib/mandado-driver-flow";
import {
  decideRestaurantPickup,
  restaurantDestinationArrivalError,
} from "@/lib/drive/restaurant-pickup";
import {
  releaseOrdersForDriver,
  redispatchOrders,
  dispatchWaitingOrdersForDriver,
} from "@/lib/delivery-dispatch";
import { decideOfferAcceptance, isTerminalOfferStatus } from "@/lib/dispatch/offer-lifecycle";
import { haversineMeters } from "@/lib/dispatch/routing";
import {
  extractRevisionInfo,
  isRevisionConflict,
} from "@/lib/dispatch/dispatch-validation";
import {
  commitWithRevisionRetry,
  REVISION_RETRY_ATTEMPTS,
} from "@/lib/dispatch/revision-retry";
import { nextStateAfterDelivery } from "@/lib/dispatch/driver-availability";
import { resolveSettlementStatusOnDelivery } from "@/lib/order-state";
import { syncBaserowOrderById } from "@/lib/baserow";
import { notifyRestaurantDriverEnRoute } from "@/lib/restaurant-notifications";
import { after } from "next/server";
import {
  checkDeliveryPinGate,
  validateDeliveryPin,
  buildFailedPinPatch,
  type DeliveryPinOrder,
  type GateCheckResult,
  type PinValidationResult,
} from "@/lib/delivery-pin-gate";
import { backendClient as sanityClient } from "@/sanity/lib/backendClient";

// ── Queries ────────────────────────────────────────────────────────

const ORDER_BY_NUMBER_QUERY = `*[_type == "order" && orderNumber == $orderNumber][0]{
  _id,
  _rev,
  orderNumber,
  serviceKind,
  orderType,
  orderStatus,
  status,
  dispatchStatus,
  paymentMethod,
  paymentProvider,
  paymentStatus,
  settlementStatus,
  cashCollectedBy,
  totalPrice,
  fulfillmentTiming,
  "repartidorAsignadoRef": repartidorAsignado._ref,
  "offeredToRef": offeredTo._ref,
  deliveryOfertaEnviada,
  deliveryOfertaExpiresAt,
  offerStatus,
  offerId,
  offerCreatedAt,
  offerDeliveryDeadlineAt,
  offerShownAt,
  mandadoPickupAtDoor,
  mandadoEnRuta,
  driverPickupCompletedAt,
  restaurantPickedUpAt,
  mandadoEntregaSegura,
  deliveryPinHash,
  deliveryPinCiphertext,
  deliveryPinExpiresAt,
  deliveryPinAttemptCount,
  deliveryPinLockedUntil,
  deliveryVerificationMethod,
  deliveryVerificationStatus,
  nipDeliveryStatus,
  nipIncidentAt,
  nipIncidentType,
  "storeName": coalesce(affiliateStore->name, select(serviceKind == "mandado" => "Punto de inicio")),
  "destLabel": coalesce(shippingAddress.line1, mandadoDestination.label),
  "storeLat": coalesce(affiliateStore->coordinates.latitude, mandadoOrigin.lat),
  "storeLng": coalesce(affiliateStore->coordinates.longitude, mandadoOrigin.lng),
  "destLat": coalesce(shippingAddress.latitude, mandadoDestination.lat),
  "destLng": coalesce(shippingAddress.longitude, mandadoDestination.lng),
  "mandadoOriginLabel": mandadoOrigin.label,
  "mandadoDestinationLabel": mandadoDestination.label,
  mandadoDetails,
  mandadoOriginReference,
  mandadoDestinationReference,
  mandadoRecipientPhone,
  mandadoNipRecipient,
  nipDeliveryChannel,
  "shippingAddress": shippingAddress,
  deliveryNotes,
  customerName,
  phone
}`;

const DRIVER_BY_ID_QUERY = `*[_type == "repartidor" && _id == $driverId][0]{
  _id,
  _rev,
  nombre,
  telefono,
  disponible,
  disponibleHasta,
  estadoDisponibilidad,
  aceptaNuevasOfertas,
  ultimaUbicacion,
  ubicacionesRecientes
}`;

const ASSIGNED_ORDERS_QUERY = `*[_type == "order" && repartidorAsignado._ref == $driverId && status == "shipped" && orderStatus != "delivered" && orderStatus != "cancelled" && orderStatus != "completed"] | order(orderDate asc){
  _id,
  _rev,
  orderNumber,
  serviceKind,
  orderType,
  orderStatus,
  status,
  dispatchStatus,
  paymentMethod,
  totalPrice,
  "repartidorAsignadoRef": repartidorAsignado._ref,
  mandadoPickupAtDoor,
  mandadoEnRuta,
  driverPickupCompletedAt,
  restaurantPickedUpAt,
  mandadoEntregaSegura,
  deliveryVerificationMethod,
  deliveryVerificationStatus,
  nipDeliveryStatus,
  deliveryPinExpiresAt,
  deliveryPinLockedUntil,
  customerName,
  "storeName": coalesce(affiliateStore->name, select(serviceKind == "mandado" => "Punto de inicio")),
  "destLabel": coalesce(shippingAddress.line1, mandadoDestination.label),
  "storeLat": coalesce(affiliateStore->coordinates.latitude, mandadoOrigin.lat),
  "storeLng": coalesce(affiliateStore->coordinates.longitude, mandadoOrigin.lng),
  "destLat": coalesce(shippingAddress.latitude, mandadoDestination.lat),
  "destLng": coalesce(shippingAddress.longitude, mandadoDestination.lng),
  "mandadoOriginLabel": mandadoOrigin.label,
  "mandadoDestinationLabel": mandadoDestination.label,
  mandadoDetails,
  mandadoOriginReference,
  mandadoDestinationReference,
  "storeAddress": coalesce(affiliateStore->address.street, mandadoOrigin.label),
  "storeImageUrl": affiliateStore->image.asset->url,
  "itemsSummary": select(
    defined(products[0]) =>
      products[0...3]{quantity, "name": product->name}.name
    , null),
  "itemsImageUrls": select(
    defined(products[0]) => products[0...3].product->image.asset->url
    , null),
  "itemsQuantities": select(defined(products[0]) => products[0...3].quantity, null)
}`;

const OFFER_ORDER_QUERY = `*[_type == "order" && orderNumber == $orderNumber && dispatchStatus == "offered" && defined(offeredTo) && defined(deliveryOfertaExpiresAt) && deliveryOfertaExpiresAt > $now][0]{
  _id,
  _rev,
  orderNumber,
  serviceKind,
  orderType,
  orderStatus,
  status,
  dispatchStatus,
  paymentMethod,
  totalPrice,
  fulfillmentTiming,
  "repartidorAsignadoRef": repartidorAsignado._ref,
  "offeredToRef": offeredTo._ref,
  deliveryOfertaEnviada,
  deliveryOfertaExpiresAt,
  mandadoPickupAtDoor,
  mandadoEnRuta,
  "storeName": coalesce(affiliateStore->name, select(serviceKind == "mandado" => "Punto de inicio")),
  "destLabel": coalesce(shippingAddress.line1, mandadoDestination.label),
  "storeLat": coalesce(affiliateStore->coordinates.latitude, mandadoOrigin.lat),
  "storeLng": coalesce(affiliateStore->coordinates.longitude, mandadoOrigin.lng),
  "destLat": coalesce(shippingAddress.latitude, mandadoDestination.lat),
  "destLng": coalesce(shippingAddress.longitude, mandadoDestination.lng),
  "mandadoOriginLabel": mandadoOrigin.label,
  "mandadoDestinationLabel": mandadoDestination.label,
  mandadoDetails,
  mandadoOriginReference,
  mandadoDestinationReference
}`;

/** Lightweight query for reconciling assignment failures by real Sanity state */
const RECONCILE_ORDER_QUERY = `*[_type == "order" && _id == $orderId][0]{
  _id,
  orderNumber,
  orderStatus,
  dispatchStatus,
  deliveryOfertaExpiresAt,
  "driverId": repartidorAsignado._ref,
  "offeredToRef": offeredTo._ref
}`;

/** Orders shipped to a driver (for post-delivery state resolution) */
const ACTIVE_SHIPPED_ORDERS_QUERY = `*[_type == "order" && repartidorAsignado._ref == $driverId && status == "shipped"]{
  _id
}`;

// ── Helpers ────────────────────────────────────────────────────────


function toFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function getDriverNextState(
  driver: { disponible?: boolean; disponibleHasta?: string },
  nowDate: Date
): "available" | "offline" {
  if (!driver.disponible) return "offline";
  if (!driver.disponibleHasta) return "available";
  const availableUntilMs = new Date(driver.disponibleHasta).getTime();
  if (!Number.isFinite(availableUntilMs)) return "available";
  return availableUntilMs > nowDate.getTime() ? "available" : "offline";
}

// ── Types ──────────────────────────────────────────────────────────

export type OrderDoc = {
  _id: string;
  _rev: string;
  orderNumber: string;
  serviceKind?: string;
  orderType?: string;
  orderStatus?: string;
  status?: string;
  dispatchStatus?: string;
  paymentMethod?: string;
  paymentProvider?: string;
  paymentStatus?: string;
  settlementStatus?: string;
  cashCollectedBy?: string;
  totalPrice?: number;
  /** Parte del pedido que gana el repartidor (NO el total del cliente). */
  driverPayout?: number;
  fulfillmentTiming?: string;
  repartidorAsignadoRef?: string;
  offeredToRef?: string;
  deliveryOfertaEnviada?: boolean;
  deliveryOfertaExpiresAt?: string;
  /** Ciclo de vida server-driven de la oferta vigente. */
  offerStatus?: string;
  offerId?: string;
  offerAttempt?: number;
  offerCreatedAt?: string;
  offerDeliveryDeadlineAt?: string;
  offerShownAt?: string;
  offerDeliveredAt?: string;
  lastOfferStatus?: string;
  mandadoPickupAtDoor?: boolean;
  mandadoEnRuta?: boolean;
  /** Sello actual y legado de confirmación de recolección en restaurantes. */
  driverPickupCompletedAt?: string;
  restaurantPickedUpAt?: string;
  mandadoEntregaSegura?: boolean;
  deliveryPinHash?: string;
  deliveryPinCiphertext?: string;
  deliveryPinExpiresAt?: string;
  deliveryPinAttemptCount?: number;
  deliveryPinLockedUntil?: string;
  deliveryVerificationMethod?: string;
  deliveryVerificationStatus?: string;
  nipDeliveryStatus?: string;
  nipIncidentAt?: string;
  nipIncidentType?: string;
  storeName?: string;
  destLabel?: string;
  /** Zona/ciudad de entrega (título del destino en la tarjeta de oferta). */
  destZone?: string;
  storeLat?: number;
  storeLng?: number;
  destLat?: number;
  destLng?: number;
  mandadoOriginLabel?: string;
  mandadoDestinationLabel?: string;
  mandadoDetails?: string;
  mandadoOriginReference?: string;
  mandadoDestinationReference?: string;
  /** Dirección de la tienda/punto de recogida (información secundaria en la UI). */
  storeAddress?: string;
  /** Zona/ciudad de la tienda (prefijo de la dirección de recogida). */
  storeZone?: string;
  /** Logo de la tienda (imagen del documento affiliateStore). */
  storeImageUrl?: string;
  /** Resumen de productos (nombres, hasta 3) para el destacado "qué recoger". */
  itemsSummary?: string[];
  /** Foto de cada producto del resumen, en el mismo orden (null si no tiene). */
  itemsImageUrls?: (string | null)[];
  /** Cantidad de cada producto del resumen, en el mismo orden. */
  itemsQuantities?: (number | null)[];
  mandadoRecipientPhone?: string;
  mandadoNipRecipient?: string;
  nipDeliveryChannel?: string;
  shippingAddress?: Record<string, unknown>;
  deliveryNotes?: string;
  customerName?: string;
  phone?: string;
};

type DriverDoc = {
  _id: string;
  _rev: string;
  nombre: string;
  telefono: string;
  disponible?: boolean;
  disponibleHasta?: string;
  estadoDisponibilidad?: string;
  /** Intención: false = no quiere recibir nuevas ofertas tras su servicio activo. */
  aceptaNuevasOfertas?: boolean;
  /** Historial corto de posiciones para usar la ubicación más reciente disponible. */
  ubicacionesRecientes?: Array<{ lat?: number; lng?: number; at?: string }>;
  ultimaUbicacion?: { lat?: number; lng?: number; reportedAt?: string } | null;
};

export type TransitionResult =
  | { ok: true; newState: string; dispatchStatus: string }
  | { ok: false; error: string };

export type { GateCheckResult, PinValidationResult };

// ── Fetch helpers ──────────────────────────────────────────────────

export async function fetchOrderByNumber(orderNumber: string): Promise<OrderDoc | null> {
  return backendClient.fetch(ORDER_BY_NUMBER_QUERY, { orderNumber });
}

export async function fetchAssignedOrders(driverId: string): Promise<OrderDoc[]> {
  return backendClient.fetch(ASSIGNED_ORDERS_QUERY, { driverId });
}

export async function fetchOfferOrder(orderNumber: string): Promise<OrderDoc | null> {
  const now = new Date().toISOString();
  return backendClient.fetch(OFFER_ORDER_QUERY, { orderNumber, now });
}

// ── Shared side-effect: clear pending offer fields on driver ──────

async function clearPendingOfferForDriver(
  driverId: string,
  now: string,
  nextState: "available" | "busy" | "offline"
) {
  await backendClient
    .patch(driverId)
    .set({
      estadoDisponibilidad: nextState,
      ultimaActividad: now,
    })
    .unset([
      "ultimoPedidoOfertado",
      "pedidosOfertados",
      "restauranteOferta",
      "ofertaTipo",
      "ofertaEnviadaAt",
      "ofertaExpiraAt",
    ])
    .commit()
    .catch((error) =>
      console.error("[driver-actions] clearPendingOfferForDriver error:", error)
    );
}

// ── Shared side-effect: clear competing offers for other drivers ──

async function clearCompetingOffers(
  orderIds: string[],
  acceptedDriverId: string,
  orderNumberLabel: string,
  now: string
) {
  const competingDrivers: Array<{ _id: string; nombre: string; telefono: string }> =
    await backendClient
      .fetch(
        `*[_type == "repartidor" && _id != $acceptedDriverId && (ultimoPedidoOfertado._ref in $orderIds || count(pedidosOfertados[_ref in $orderIds]) > 0)]{
          _id,
          nombre,
          telefono
        }`,
        { acceptedDriverId, orderIds }
      )
      .catch(() => []);

  if (competingDrivers.length === 0) return;

  await Promise.allSettled(
    competingDrivers.map(async (driver) => {
      await clearPendingOfferForDriver(driver._id, now, "available");
      // WhatsApp notification is NOT sent from here — the webhook caller
      // handles that. We only clean the driver state.
    })
  );
}

// ── Shared side-effect: complete delivered order (settlement + Baserow + state) ──

async function completeDeliveredOrder(
  targetOrder: Record<string, unknown>,
  driverId: string,
  nowDate: Date,
  now: string,
  opts: { verifiedByDriver?: boolean } = {}
): Promise<{ nextState: string }> {
  // COMMIT CON REINTENTO DE REVISIÓN: entre la lectura del pedido (donde se
  // validó el NIP) y este commit el documento puede cambiar solo — la geocerca
  // de llegada marca `destination_arrival` en segundo plano, otra acción del
  // repartidor, el simulador, un reenvío del webhook… Sanity responde 409
  // ("Document ... expectedRevisionID ...") y antes esa excepción subía sin
  // control: la API devolvía 500 ("No se pudo confirmar la entrega") con el
  // pedido intacto, aunque no faltara nada. El conflicto es NORMAL: se relee la
  // revisión vigente y se repite el MISMO patch (idempotente).
  const commitResult = await commitWithRevisionRetry({
    initial: targetOrder,
    attempts: REVISION_RETRY_ATTEMPTS,
    refresh: async () => {
      const fresh = await fetchOrderByNumber(String(targetOrder.orderNumber));
      if (!fresh || fresh.repartidorAsignadoRef !== driverId) {
        throw new Error("El pedido ya no está asignado a ti; no se pudo cerrar la entrega.");
      }
      return fresh as unknown as Record<string, unknown>;
    },
    commit: async (orderFields) => {
      const settlementStatus = resolveSettlementStatusOnDelivery({
        paymentProvider: String(orderFields.paymentProvider ?? ""),
        paymentMethod: String(orderFields.paymentMethod ?? ""),
        paymentStatus: String(orderFields.paymentStatus ?? ""),
        cashCollectedBy: String(orderFields.cashCollectedBy ?? ""),
        settlementStatus: String(orderFields.settlementStatus ?? ""),
        orderStatus: "delivered",
      });

      await backendClient
        .patch(String(orderFields._id))
        .ifRevisionId(String(orderFields._rev))
        .set({
          status: "delivered",
          orderStatus: "delivered",
          dispatchStatus: "completed",
          ...(String(orderFields.mandadoContactStatus ?? "") === "active"
            ? { mandadoContactStatus: "closed" }
            : {}),
          deliveredAt: now,
          settlementStatus,
          ...(opts.verifiedByDriver
            ? {
                deliveryPinVerifiedAt: now,
                deliveryPinVerifiedBy: driverId,
                deliveryVerificationStatus: "verified",
              }
            : {}),
          ...(orderFields.fulfillmentTiming === "scheduled"
            ? { scheduleStatus: "completed" }
            : {}),
          updatedAt: now,
        })
        .commit();
    },
    onConflict: (error, attempt) => {
      console.warn("[driver-actions] completeDeliveredOrder: conflicto de revisión, reintentando", {
        orderId: String(targetOrder._id),
        attempt,
        ...extractRevisionInfo(error),
      });
    },
  });

  if (!commitResult.ok) {
    // Se agotaron los intentos: error explícito y atribuible, nunca un 500
    // genérico (el llamador lo traduce a un mensaje humano).
    console.error("[driver-actions] completeDeliveredOrder: revisión en conflicto tras los reintentos", {
      orderId: String(targetOrder._id),
      ...extractRevisionInfo(commitResult.lastConflict),
    });
    throw new Error("El pedido cambió mientras se confirmaba la entrega.");
  }

  after(() => syncBaserowOrderById(String(targetOrder._id)));

  if (opts.verifiedByDriver) {
    await appendOrderEvent(String(targetOrder._id), {
      type: "delivery_pin_verified",
      source: "driver-actions",
      actor: driverId,
    }).catch(() => null);
  }

  await appendOrderEvent(String(targetOrder._id), {
    type: "delivered",
    source: "driver-actions",
    actor: driverId,
  }).catch(() => null);

  // Post-delivery: update driver state and dispatch waiting orders
  const remainingOrders = (await backendClient
    .fetch(ACTIVE_SHIPPED_ORDERS_QUERY, { driverId })
    .catch(() => [])) as Array<{ _id: string }>;

  const filteredRemaining = remainingOrders.filter(
    (order) => String(order._id) !== String(targetOrder._id)
  );
  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });

  // Resolución post-entrega (regla única en driver-availability.ts):
  // - quedan órdenes → busy (multi-orden futuro);
  // - intención "dejar de recibir" → offline AUNQUE la sesión siga vigente;
  // - si no, decide la sesión vigente (available u offline).
  const nextState = nextStateAfterDelivery({
    hasRemainingOrders: filteredRemaining.length > 0,
    aceptaNuevasOfertas: driver?.aceptaNuevasOfertas !== false,
    sessionValid: getDriverNextState(driver ?? {}, nowDate) === "available",
  });

  await backendClient
    .patch(driverId)
    .set({
      disponible: nextState !== "offline",
      estadoDisponibilidad: nextState,
      ultimaActividad: now,
      // Al resolver la intención (regreso a available) se resetea para la
      // próxima sesión; al quedar offline el flag se conserva como registro
      // veraz de lo que el repartidor decidió.
      ...(filteredRemaining.length === 0 && nextState === "available" ? { aceptaNuevasOfertas: true } : {}),
    })
    .commit()
    .catch((error) =>
      console.error("[driver-actions] completeDeliveredOrder driver state error:", error)
    );

  if (nextState === "available") {
    await dispatchWaitingOrdersForDriver(driverId).catch((error) =>
      console.error("[driver-actions] completeDeliveredOrder redispatch error:", error)
    );
  }

  return { nextState };
}

// ── Session functions ──────────────────────────────────────────────

/**
 * Connect a driver session. Reproduces the same behavior as WhatsApp INICIO
 * + duration selection: sets availability fields, clears old offer fields,
 * then dispatches waiting orders (side effect that was missing before).
 *
 * When `durationMinutes` is omitted, an OPEN session is created:
 * no `disponibleHasta` is written (and any stale one is unset). Both
 * /api/driver/state (`!disponibleHasta → connected`) and the cron
 * (only expires drivers with defined(disponibleHasta)) treat this as
 * available indefinitely until manual disconnect.
 */
export async function connectDriverSession(
  driverId: string,
  durationMinutes?: number
): Promise<TransitionResult> {
  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  if (!driver) return { ok: false, error: "Repartidor no encontrado." };

  const now = new Date();
  const hasDuration = Number.isFinite(durationMinutes);
  const availableUntil = hasDuration
    ? new Date(now.getTime() + (durationMinutes as number) * 60 * 1000)
    : null;

  try {
    await backendClient
      .patch(driver._id)
      .ifRevisionId(driver._rev)
      .set({
        disponible: true,
        disponibleDesde: now.toISOString(),
        ...(availableUntil
          ? {
              disponibleHasta: availableUntil.toISOString(),
              duracionDisponibilidadMinutos: durationMinutes,
            }
          : {}),
        estadoDisponibilidad: "available",
        // Sesión nueva = intención de recibir pedidos (resetea cualquier
        // "dejar de recibir" anterior).
        aceptaNuevasOfertas: true,
        ultimaActividad: now.toISOString(),
        esperandoSeleccionDisponibilidad: false,
        extensionPendiente: false,
        pendienteConfirmacion: false,
      })
      .unset([
        "confirmacionEnviadaAt",
        "extensionPreguntadaAt",
        "autoDesconectadoAt",
        "motivoDesconexion",
        "ultimoPedidoOfertado",
        "pedidosOfertados",
        "restauranteOferta",
        "ofertaTipo",
        "ofertaEnviadaAt",
        "ofertaExpiraAt",
        // Open session: clear stale expiry leftovers so the session stays open
        ...(availableUntil ? [] : ["disponibleHasta", "duracionDisponibilidadMinutos"]),
      ])
      .commit();
  } catch (error) {
    if (isRevisionConflict(error)) {
      return { ok: false, error: "Conflicto de concurrencia. Reintenta." };
    }
    console.error("[driver-actions] connectDriverSession error:", error);
    return { ok: false, error: "No se pudo conectar la sesión." };
  }

  // CRITICAL SIDE EFFECT: dispatch waiting orders for the newly connected driver
  await dispatchWaitingOrdersForDriver(driver._id).catch((error) =>
    console.error("[driver-actions] connectDriverSession dispatchWaitingOrders error:", error)
  );

  return { ok: true, newState: "available", dispatchStatus: "connected" };
}

/**
 * Disconnect a driver session. Reproduces the same behavior as WhatsApp FIN:
 * sets unavailable, releases pending offers, redispatches, uses reason "driver_fin".
 */
export async function disconnectDriverSession(
  driverId: string
): Promise<TransitionResult> {
  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  if (!driver) return { ok: false, error: "Repartidor no encontrado." };

  // REGLA FUNDAMENTAL: Desconectar ≠ abandonar una orden.
  // Con una orden activa (shipped no terminal) NO se permite terminar la
  // sesión: el backend es la autoridad, la UI nunca decide por su cuenta.
  const activeOrders = await fetchAssignedOrders(driverId);
  if (activeOrders.length > 0) {
    console.warn("[driver-actions] disconnect bloqueado por orden activa", {
      driverId,
      activeOrders: activeOrders.map((order) => order.orderNumber),
    });
    return {
      ok: false,
      error: "Tienes una orden activa. Termina tu servicio actual para desconectarte.",
    };
  }

  const now = new Date().toISOString();

  // Release pending offers (same as getPendingOfferOrderIds in webhook)
  const pendingOrderIds = await backendClient
    .fetch<{ _id: string }[]>(
      `*[_type == "order" && offeredTo._ref == $driverId && dispatchStatus == "offered" && !defined(repartidorAsignado)]{ _id }`,
      { driverId }
    )
    .then((orders) => orders.map((o) => o._id));

  try {
    await backendClient
      .patch(driver._id)
      .ifRevisionId(driver._rev)
      .set({
        disponible: false,
        estadoDisponibilidad: "offline",
        esperandoSeleccionDisponibilidad: false,
        extensionPendiente: false,
        pendienteConfirmacion: false,
        motivoDesconexion: "manual",
        ultimaActividad: now,
      })
      .unset([
        "confirmacionEnviadaAt",
        "disponibleHasta",
        "disponibleDesde",
        "duracionDisponibilidadMinutos",
        "extensionPreguntadaAt",
        "autoDesconectadoAt",
        "ultimoPedidoOfertado",
        "pedidosOfertados",
        "restauranteOferta",
        "ofertaTipo",
        "ofertaEnviadaAt",
        "ofertaExpiraAt",
      ])
      .commit();
  } catch (error) {
    if (isRevisionConflict(error)) {
      return { ok: false, error: "Conflicto de concurrencia. Reintenta." };
    }
    console.error("[driver-actions] disconnectDriverSession error:", error);
    return { ok: false, error: "No se pudo desconectar la sesión." };
  }

  // Release and redispatch — using "driver_fin" to match WhatsApp semantics exactly
  if (pendingOrderIds.length > 0) {
    const released = await releaseOrdersForDriver(pendingOrderIds, driverId, "driver_fin").catch(() => []);
    if (released.length > 0) {
      await redispatchOrders(released, [driverId]).catch((error) =>
        console.error("[driver-actions] disconnectDriverSession redispatch error:", error)
      );
    }
  }

  return { ok: true, newState: "offline", dispatchStatus: "disconnected" };
}

/**
 * "Dejar de recibir pedidos": apaga la intención de recibir NUEVAS ofertas
 * SIN tocar el servicio activo.
 *
 * - Con orden activa: solo marca aceptaNuevasOfertas=false. La orden
 *   continúa normalmente (pickup → delivery → completed) y al completar
 *   queda OFFLINE aunque la sesión tuviera tiempo restante.
 * - Sin orden activa: dejar de recibir = terminar la sesión ahora
 *   (delega en disconnectDriverSession, que libera ofertas vigentes).
 */
export async function stopReceivingNewOffers(
  driverId: string
): Promise<TransitionResult> {
  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  if (!driver) return { ok: false, error: "Repartidor no encontrado." };

  const activeOrders = await fetchAssignedOrders(driverId);

  if (activeOrders.length > 0) {
    // Servicio activo: solo la intención. NO se tocan disponible,
    // estadoDisponibilidad, disponibleHasta ni la orden.
    const now = new Date().toISOString();
    try {
      await backendClient
        .patch(driver._id)
        .set({
          aceptaNuevasOfertas: false,
          ultimaActividad: now,
        })
        .commit();
    } catch (error) {
      console.error("[driver-actions] stopReceivingNewOffers error:", error);
      return { ok: false, error: "No se pudo actualizar tu disponibilidad." };
    }

    return { ok: true, newState: "in_service", dispatchStatus: "stop_offers_in_service" };
  }

  // Sin servicio activo: la intención equivale a desconectar ya.
  return disconnectDriverSession(driverId);
}

/**
 * "Seguir recibiendo pedidos": reactiva la intención de recibir NUEVAS
 * ofertas DURANTE un servicio activo (desde la Hoja de ruta).
 *
 * - Con orden activa: marca aceptaNuevasOfertas=true. Al completar la
 *   entrega, nextStateAfterDelivery decide por sesión/estado (puede quedar
 *   AVAILABLE si la sesión sigue vigente).
 * - Sin orden activa: no debería ocurrir desde la UI (el switch solo vive en
 *   la Hoja de ruta, que requiere servicio), pero es un no-op seguro.
 */
export async function resumeReceivingNewOffers(
  driverId: string
): Promise<TransitionResult> {
  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  if (!driver) return { ok: false, error: "Repartidor no encontrado." };

  const activeOrders = await fetchAssignedOrders(driverId);
  if (activeOrders.length === 0) {
    return { ok: true, newState: "idle", dispatchStatus: "resume_offers_no_service" };
  }

  const now = new Date().toISOString();
  try {
    await backendClient
      .patch(driver._id)
      .set({
        aceptaNuevasOfertas: true,
        ultimaActividad: now,
      })
      .commit();
  } catch (error) {
    console.error("[driver-actions] resumeReceivingNewOffers error:", error);
    return { ok: false, error: "No se pudo actualizar tu disponibilidad." };
  }

  return { ok: true, newState: "in_service", dispatchStatus: "resume_offers_in_service" };
}

// ── Location ───────────────────────────────────────────────────────

export async function updateDriverLocation(
  driverId: string,
  lat: number,
  lng: number
): Promise<TransitionResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: "Coordenadas inválidas." };
  }

  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  if (!driver) return { ok: false, error: "Repartidor no encontrado." };

  try {
    const now = new Date().toISOString();
    // Se conserva un historial corto junto con la última posición reportada
    // para que el seguimiento pueda usar el dato más reciente disponible.
    // 60 muestras bastan con el reporte cada ~10 s.
    const history = [
      ...(driver.ubicacionesRecientes ?? []),
      { lat, lng, at: now },
    ].slice(-60);

    await backendClient
      .patch(driver._id)
      .set({
        ultimaUbicacion: { lat, lng, reportedAt: now },
        ubicacionesRecientes: history,
      })
      .commit();

    return { ok: true, newState: "updated", dispatchStatus: "ok" };
  } catch (error) {
    console.error("[driver-actions] updateDriverLocation error:", error);
    return { ok: false, error: "No se pudo actualizar la ubicación." };
  }
}

// ── Accept / Reject ────────────────────────────────────────────────

/**
 * Accept an offer. Reproduces WhatsApp ACEPTO behavior:
 * 1. Validates offer exists and is for this driver
 * 2. Uses assignOrderToDriver with skipEvents=true (manual events)
 * 3. Handles idempotent assignments
 * 4. Handles assignment failures with reconciliation
 * 5. Clears competing offers
 * 6. Syncs Baserow
 * 7. Notifies restaurant (non-mandado)
 */
export async function acceptDriverOffer(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  // El servidor es la autoridad final del ciclo de vida: nunca acepta una
  // oferta EXPIRED / CANCELLED / REJECTED, aunque el frontend muestre un
  // contador incorrecto. También es idempotente para el mismo repartidor.
  const decision = decideOfferAcceptance({
    offerStatus: order.offerStatus,
    deliveryOfertaExpiresAt: order.deliveryOfertaExpiresAt,
    offeredToRef: order.offeredToRef,
    driverId,
    repartidorAsignadoRef: order.repartidorAsignadoRef,
    now: new Date(),
  });

  if (!decision.ok) return { ok: false, error: decision.error };
  if (decision.alreadyAssigned) {
    return { ok: true, newState: "assigned", dispatchStatus: "accepted" };
  }

  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  const now = new Date().toISOString();
  const nowDate = new Date();

  // Delegate to the same function WhatsApp uses — skipEvents=true because
  // we register events manually below (matching webhook behavior exactly).
  const { assignOrderToDriver } = await import("@/lib/dispatch/dispatch-core");
  const result = await assignOrderToDriver({
    orderId: order._id,
    driverId,
    mode: "auto",
    actorName: driver?.nombre ?? "Drive",
    notifyDriver: false,
    skipEvents: true,
    // Carrera aceptar vs expirar: si un intento sufre conflicto de revisión y
    // relee datos frescos, revalida que la SIGA siendo la misma oferta vigente
    // (mismo offerId, mismo destinatario, deadline sin cambiar). Si mientras
    // tanto expiró o fue liberada, la asignación se aborta y queda
    // EXPIRED + UNASSIGNED (nunca EXPIRED + ASSIGNED).
    expectedOffer: {
      offerId: order.offerId ?? null,
      offeredToRef: order.offeredToRef ?? null,
      deliveryOfertaExpiresAt: order.deliveryOfertaExpiresAt ?? null,
    },
  });

  if (!result.ok) {
    // Reconcile by real state (same as webhook)
    const freshOrder = await backendClient.fetch(RECONCILE_ORDER_QUERY, { orderId: order._id }) as Record<string, unknown> | null;
    if (freshOrder && String(freshOrder.driverId ?? "") === driverId) {
      // Idempotent: already assigned to this driver
      return { ok: true, newState: "assigned", dispatchStatus: "accepted" };
    }
    return { ok: false, error: result.error };
  }

  // Idempotent assignment — skip side effects (the winner already did them)
  if (result.idempotent) {
    return { ok: true, newState: "assigned", dispatchStatus: "accepted" };
  }

  // ── Side effects (matching webhook exactly) ──

  // 0. Sellar el estado terminal de la oferta (best-effort). También se anota
  // la distancia inicial al comercio: el cliente ve el tramo pintarse cuando
  // el repartidor se acerca, y sin referencia no hay contra qué medir.
  const startDistanceKm = (() => {
    const from = driver?.ultimaUbicacion;
    if (
      !from ||
      typeof from.lat !== "number" ||
      typeof from.lng !== "number" ||
      typeof order.storeLat !== "number" ||
      typeof order.storeLng !== "number"
    ) {
      return null;
    }
    const meters = haversineMeters(
      { lat: from.lat, lng: from.lng },
      { lat: order.storeLat, lng: order.storeLng }
    );
    return Math.round((meters / 1000) * 10) / 10;
  })();

  await backendClient
    .patch(order._id)
    .set({
      offerStatus: "accepted",
      offerAcceptedAt: now,
      ...(startDistanceKm != null ? { driverApproachStartKm: startDistanceKm } : {}),
    })
    .commit()
    .catch(() => null);

  // 1. Baserow sync
  after(() => syncBaserowOrderById(order._id));

  // 2. Manual events (offer_accepted + driver_assigned + scheduled if applicable)
  await appendOrderEvent(order._id, {
    type: "offer_accepted",
    source: "driver-actions",
    actor: driverId,
    payload: { driverId, offerId: order.offerId, acceptedAt: now },
  }).catch(() => null);

  await appendOrderEvent(order._id, {
    type: "driver_assigned",
    source: "driver-actions",
    actor: driverId,
    payload: { driverId },
  }).catch(() => null);

  if (order.fulfillmentTiming === "scheduled") {
    await appendOrderEvent(order._id, {
      type: "scheduled_order_driver_assigned",
      source: "driver-actions",
      actor: driverId,
      payload: { driverId },
    }).catch(() => null);
  }

  // 3. Restaurant notification (only for non-mandado, same as webhook)
  if (String(order.serviceKind ?? "") !== "mandado") {
    void notifyRestaurantDriverEnRoute(
      order._id,
      driver?.nombre ?? "Driver",
      orderNumber
    ).catch(() => null);
  }

  // 4. Clear competing offers for other drivers
  void clearCompetingOffers([order._id], driverId, `#${orderNumber}`, now).catch((error) =>
    console.error("[driver-actions] acceptDriverOffer clearCompetingOffers error:", error)
  );

  return { ok: true, newState: "assigned", dispatchStatus: "accepted" };
}

/**
 * Reject an offer. Reproduces WhatsApp RECHAZAR behavior:
 * 1. Clears pending offer fields on the driver
 * 2. Releases the order
 * 3. Redispatches
 */
export async function rejectDriverOffer(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };
  if (order.offeredToRef !== driverId) {
    return { ok: false, error: "Esta oferta no es para ti." };
  }
  if (order.repartidorAsignadoRef) {
    return { ok: false, error: "El pedido ya fue asignado." };
  }
  if (isTerminalOfferStatus(order.offerStatus)) {
    return { ok: false, error: "La oferta ya no está vigente." };
  }

  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });
  const now = new Date().toISOString();
  const nowDate = new Date();
  const nextState = getDriverNextState(driver ?? {}, nowDate);

  // CRITICAL: Clear pending offer fields FIRST (matches webhook order)
  await clearPendingOfferForDriver(driverId, now, nextState);

  // Release the order back to the queue. releaseOrdersForDriver → setOrdersWaiting
  // registra el evento `offer_rejected` y sella lastOfferStatus="rejected".
  const released = await releaseOrdersForDriver([order._id], driverId, "driver_rejected_offer").catch(() => []);
  if (released.length > 0) {
    await redispatchOrders(released, [driverId]).catch((error) =>
      console.error("[driver-actions] rejectDriverOffer redispatch error:", error)
    );
  }

  return { ok: true, newState: "available", dispatchStatus: "waiting_for_driver" };
}

// ── Cancelación por el repartidor ──────────────────────────────────

/**
 * Cierra el servicio activo del repartidor y resuelve su disponibilidad con
 * la MISMA regla post-servicio que una entrega (driver-availability.ts):
 * quedan órdenes activas → busy; intención "dejar de recibir" → offline; si
 * no, lo decide la sesión vigente. Con `available` se le despachan los
 * pedidos en espera (nunca se queda varado sin ofertas por una cancelación).
 */
async function releaseDriverAfterOrderEnds(
  driverId: string,
  now: string,
  nowDate: Date
): Promise<string> {
  const remainingOrders = (await backendClient
    .fetch(ACTIVE_SHIPPED_ORDERS_QUERY, { driverId })
    .catch(() => [])) as Array<{ _id: string }>;

  const driver = await backendClient.fetch<DriverDoc>(DRIVER_BY_ID_QUERY, { driverId });

  const nextState = nextStateAfterDelivery({
    hasRemainingOrders: remainingOrders.length > 0,
    aceptaNuevasOfertas: driver?.aceptaNuevasOfertas !== false,
    sessionValid: getDriverNextState(driver ?? {}, nowDate) === "available",
  });

  await backendClient
    .patch(driverId)
    .set({
      disponible: nextState !== "offline",
      estadoDisponibilidad: nextState,
      ultimaActividad: now,
      ...(remainingOrders.length === 0 && nextState === "available"
        ? { aceptaNuevasOfertas: true }
        : {}),
    })
    .commit()
    .catch((error) =>
      console.error("[driver-actions] releaseDriverAfterOrderEnds error:", error)
    );

  if (nextState === "available") {
    await dispatchWaitingOrdersForDriver(driverId).catch((error) =>
      console.error("[driver-actions] releaseDriverAfterOrderEnds redispatch error:", error)
    );
  }

  return nextState;
}

/**
 * Cancela el pedido asignado al repartidor y registra el motivo en Sanity.
 *
 * Persiste DOS cosas (trazabilidad completa):
 *  1. `order.cancellation` — apartado de motivos del pedido (código, etiqueta
 *     legible, detalles libres, quién y cuándo), visible en el Studio.
 *  2. `orderEvents` — evento `cancelled` con actor/origen/motivo (bitácora).
 *
 * Al cerrar (status/orderStatus = cancelled) el pedido sale de la cola de
 * dispatch y de la lista del repartidor, y NUNCA puede volver: las consultas
 * de espera exigen `!defined(repartidorAsignado)` y estado no cancelado.
 */
export async function cancelOrderByDriver(
  orderNumber: string,
  driverId: string,
  input: { reason?: unknown; note?: unknown }
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };
  if (order.repartidorAsignadoRef !== driverId) {
    return { ok: false, error: "Este pedido no está asignado a ti." };
  }
  if (
    ["cancelled", "delivered", "completed"].includes(
      String(order.orderStatus ?? "")
    )
  ) {
    return { ok: false, error: "Este pedido ya no puede cancelarse." };
  }
  if (!isOrderCancellationReason(input.reason)) {
    return { ok: false, error: "Selecciona un motivo de cancelación." };
  }

  const reasonCode = String(input.reason);
  const reasonLabel =
    orderCancellationReasonLabel(reasonCode) ?? reasonCode;
  const note =
    typeof input.note === "string"
      ? input.note.trim().slice(0, CANCELLATION_NOTE_MAX_LENGTH)
      : "";
  const now = new Date().toISOString();
  const nowDate = new Date();

  try {
    await backendClient
      .patch(order._id)
      .ifRevisionId(order._rev)
      .set({
        status: "cancelled",
        orderStatus: "cancelled",
        cancelledAt: now,
        updatedAt: now,
        cancellation: {
          reason: reasonCode,
          reasonLabel,
          ...(note ? { note } : {}),
          cancelledBy: "driver",
          driver: { _type: "reference", _ref: driverId },
          cancelledAt: now,
          source: "drive",
        },
      })
      .commit();
  } catch (error) {
    if (isRevisionConflict(error)) {
      return {
        ok: false,
        error: "El pedido cambió mientras lo cancelabas. Intenta de nuevo.",
      };
    }
    console.error("[driver-actions] cancelOrderByDriver error:", error);
    return { ok: false, error: "No se pudo cancelar el pedido." };
  }

  await appendOrderEvent(order._id, {
    type: "cancelled",
    source: "drive",
    actor: driverId,
    reason: reasonLabel,
    payload: { reason: reasonCode, note: note || null, cancelledBy: "driver" },
  }).catch(() => null);

  const nextState = await releaseDriverAfterOrderEnds(driverId, now, nowDate);

  return { ok: true, newState: nextState, dispatchStatus: "cancelled" };
}

// ── Mandado state transitions ──────────────────────────────────────

/**
 * Generic transition helper: validates order ownership, applies patch with
 * ifRevisionId, registers event, and syncs Baserow.
 */
async function transitionOrder(
  orderNumber: string,
  driverId: string,
  patchFn: (patch: ReturnType<typeof backendClient.patch>) => ReturnType<typeof backendClient.patch>,
  eventType: OrderEventType,
  opts?: { syncBaserow?: boolean }
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };
  if (order.repartidorAsignadoRef !== driverId) {
    return { ok: false, error: "Este pedido no está asignado a ti." };
  }

  try {
    await patchFn(
      backendClient.patch(order._id).ifRevisionId(order._rev)
    ).commit();
  } catch (error) {
    if (isRevisionConflict(error)) {
      const fresh = await fetchOrderByNumber(orderNumber);
      const freshState = fresh ? mandadoDriverState(fresh as Parameters<typeof mandadoDriverState>[0]) : null;
      if (freshState) {
        return { ok: true, newState: freshState, dispatchStatus: fresh?.dispatchStatus ?? "" };
      }
      return { ok: false, error: "Conflicto de concurrencia. Reintenta." };
    }
    console.error(`[driver-actions] ${eventType} error:`, error);
    return { ok: false, error: "No se pudo completar la acción." };
  }

  // Register event
  await appendOrderEvent(order._id, {
    type: eventType,
    source: "driver-actions",
    actor: driverId,
  }).catch(() => null);

  // Baserow sync (default true, can be overridden)
  if (opts?.syncBaserow !== false) {
    after(() => syncBaserowOrderById(order._id));
  }

  const fresh = await fetchOrderByNumber(orderNumber);
  const newState = fresh ? mandadoDriverState(fresh as Parameters<typeof mandadoDriverState>[0]) : null;

  return { ok: true, newState: newState ?? "unknown", dispatchStatus: fresh?.dispatchStatus ?? "" };
}

/**
 * Mandado: EN PUERTA en recolección → mandadoPickupAtDoor=true, mandadoEnRuta=false
 * Side effects: Baserow sync, event "picked_up"
 */
export async function markPickupArrival(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  const currentState = mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]);
  if (currentState !== "assigned") {
    return { ok: false, error: `Acción no válida en estado "${currentState}".` };
  }

  return transitionOrder(orderNumber, driverId, (p) =>
    p.set({ mandadoPickupAtDoor: true, mandadoEnRuta: false, updatedAt: new Date().toISOString() }),
    "picked_up"
  );
}

/**
 * "Ya recogí": mandado → mandadoEnRuta=true; restaurante → sello del
 * repartidor (`driverPickupCompletedAt`).
 *
 * Restaurantes: el despacho NO tiene estado de recolección (accepted →
 * at_door), así que se guardan ambos sellos compatibles con evento "picked_up".
 * Sin ellos el pedido seguía mandando al repartidor a la tienda para siempre.
 * Deliberadamente NO se toca orderStatus ni dispatchStatus: el estado que ve
 * el cliente no cambia y la disponibilidad del repartidor no se altera.
 *
 * Side effects: Baserow sync, event "en_route" (mandado) / "picked_up"
 * (restaurante).
 */
export async function markMandadoEnRoute(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  if (String(order.serviceKind ?? "") !== "mandado") {
    // Idempotente: repetir la confirmación no reescribe ninguno de los sellos.
    if (order.driverPickupCompletedAt || order.restaurantPickedUpAt) {
      return { ok: true, newState: "en_route", dispatchStatus: order.dispatchStatus ?? "" };
    }
    const now = new Date().toISOString();
    return transitionOrder(
      orderNumber,
      driverId,
      (p) =>
        p.set({
          driverPickupCompletedAt: now,
          restaurantPickedUpAt: now,
          updatedAt: now,
        }),
      "picked_up"
    );
  }

  const currentState = mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]);
  if (currentState !== "pickup_arrival" && currentState !== "en_route") {
    return { ok: false, error: `Acción no válida en estado "${currentState}".` };
  }
  if (order.mandadoEnRuta === true) {
    return { ok: true, newState: "en_route", dispatchStatus: order.dispatchStatus ?? "" };
  }

  return transitionOrder(orderNumber, driverId, (p) =>
    p.set({ mandadoEnRuta: true, updatedAt: new Date().toISOString() }),
    "en_route"
  );
}

/**
 * Recogí el pedido en un RESTAURANTE → sella `restaurantPickedUpAt`.
 *
 * No existe (ni se crea) un `dispatchStatus: "picked_up"`: `dispatchStatus`
 * sigue `accepted` hasta `at_door` (puerta del CLIENTE) y la app deriva la
 * etapa de ambos sellos compatibles. Tampoco se toca `orderStatus` (en click
 * & collect `picked_up` significa que el cliente recogió).
 *
 * Idempotente: un segundo envío devuelve ok SIN evento, sin Baserow y sin
 * mensajes. La persistencia pasa por transitionOrder (propiedad + CAS con
 * ifRevisionId + evento) igual que el resto de transiciones del repartidor.
 */
export async function markRestaurantPickedUp(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  const decision = decideRestaurantPickup(order, driverId);
  if (!decision.apply) return { ok: false, error: decision.error };
  if (decision.alreadyPickedUp) {
    return {
      ok: true,
      newState: "picked_up",
      dispatchStatus: order?.dispatchStatus ?? "",
    };
  }

  const now = new Date().toISOString();
  return transitionOrder(
    orderNumber,
    driverId,
    (p) =>
      p.set({
        restaurantPickedUpAt: now,
        driverPickupCompletedAt: now,
        updatedAt: now,
      }),
    "picked_up"
  );
}

/**
 * `picked_up` del endpoint del repartidor, ramificado por `serviceKind`:
 *  - mandado   → markMandadoEnRoute (Ya recogí → `mandadoEnRuta`), SIN cambios.
 *  - restaurante → markRestaurantPickedUp (`restaurantPickedUpAt`).
 */
export async function markPickedUp(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };
  return String(order.serviceKind ?? "") === "mandado"
    ? markMandadoEnRoute(orderNumber, driverId)
    : markRestaurantPickedUp(orderNumber, driverId);
}

/**
 * EN PUERTA en destino (mandado en_route / restaurantes) → dispatchStatus="at_door"
 * Side effects: Baserow sync, event "at_door"
 *
 * Returns a GateCheckResult so the caller (WhatsApp/Drive) knows whether to:
 * - complete directly (no pin required / already verified)
 * - request a PIN from the driver
 * - block the delivery (NIP not delivered or expired)
 */
export async function markAtDoor(
  orderNumber: string,
  driverId: string,
  opts: { requireRestaurantPickup?: boolean } = {}
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  // Camino de la APP (Drive): en un restaurante a domicilio la llegada al
  // CLIENTE exige recolección confirmada. El webhook de WhatsApp llama a
  // markAtDoor sin esta opción: ese camino NO cambia.
  const pickupGate = restaurantDestinationArrivalError(
    order,
    opts.requireRestaurantPickup === true
  );
  if (pickupGate) return { ok: false, error: pickupGate };

  const isMandado = String(order.serviceKind ?? "") === "mandado";
  if (isMandado) {
    const currentState = mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]);
    if (currentState !== "en_route") {
      return { ok: false, error: `Acción no válida en estado "${currentState}".` };
    }
  }

  const result = await transitionOrder(orderNumber, driverId, (p) =>
    p.set({ dispatchStatus: "at_door", updatedAt: new Date().toISOString() }),
    "at_door"
  );

  if (!result.ok) return result;

  // Check NIP gate — the caller decides what to do based on the result
  const freshOrder = await fetchOrderByNumber(orderNumber);
  const gateCheck = checkDeliveryPinGate(
    freshOrder as unknown as DeliveryPinOrder
  );

  // Attach gate check result to the transition result
  return { ...result, gateCheck } as TransitionResult & { gateCheck: GateCheckResult };
}

/**
 * Entrega sin NIP (order no requiere NIP o NIP ya verificado).
 * Side effects: settlement, Baserow, driver state, redispatch, events.
 */
export async function markDelivered(
  orderNumber: string,
  driverId: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  const isMandado = String(order.serviceKind ?? "") === "mandado";
  if (isMandado) {
    const currentState = mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]);
    if (currentState !== "destination_arrival") {
      return { ok: false, error: `Acción no válida en estado "${currentState}".` };
    }
  } else {
    if (order.dispatchStatus !== "at_door") {
      return { ok: false, error: `Acción no válida en estado "${order.dispatchStatus}".` };
    }
  }

  // Server-side NIP gate: reject if NIP is required and not yet verified
  const gateCheck = checkDeliveryPinGate(order as unknown as DeliveryPinOrder);
  if (gateCheck.action === "request_pin") {
    return { ok: false, error: "Esta orden requiere validación de NIP. Solicita el código al cliente." };
  }
  if (gateCheck.action === "block") {
    return { ok: false, error: gateCheck.reason === "expired"
      ? "El código de entrega expiró. Contacta a soporte."
      : "El código de entrega no está disponible aún." };
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();

  // Cualquier fallo al CERRAR (p. ej. conflicto de revisión agotado) se
  // devuelve como error humano: la ruta responde 409 con el motivo, nunca un
  // 500 opaco con el pedido intacto.
  try {
    await completeDeliveredOrder(
      order as unknown as Record<string, unknown>,
      driverId,
      nowDate,
      now
    );
  } catch (error) {
    console.error("[driver-actions] markDelivered error:", error);
    return {
      ok: false,
      error: "El pedido cambió justo al confirmar la entrega. Reintenta en un momento.",
    };
  }

  return { ok: true, newState: "delivered", dispatchStatus: "completed" };
}

/**
 * Entrega con NIP validado server-side.
 * Validates the pin, records attempt/success, then completes delivery.
 * Returns specific error if pin is invalid, locked, or expired.
 */
export async function markDeliveredWithPin(
  orderNumber: string,
  driverId: string,
  pin: string
): Promise<TransitionResult> {
  const order = await fetchOrderByNumber(orderNumber);
  if (!order) return { ok: false, error: "El pedido no existe." };

  const isMandado = String(order.serviceKind ?? "") === "mandado";
  if (isMandado) {
    const currentState = mandadoDriverState(order as Parameters<typeof mandadoDriverState>[0]);
    if (currentState !== "destination_arrival") {
      return { ok: false, error: `Acción no válida en estado "${currentState}".` };
    }
  } else {
    if (order.dispatchStatus !== "at_door") {
      return { ok: false, error: `Acción no válida en estado "${order.dispatchStatus}".` };
    }
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();

  // Validate NIP server-side
  const pinResult = validateDeliveryPin(
    order as unknown as DeliveryPinOrder,
    pin,
    nowDate
  );

  if (!pinResult.ok) {
    // Record failed attempt (except for cases that don't need pin or are already done)
    if (pinResult.reason === "wrong_pin") {
      const { patch } = buildFailedPinPatch(
        order as unknown as DeliveryPinOrder,
        nowDate
      );
      await backendClient
        .patch(order._id)
        .ifRevisionId(order._rev)
        .set(patch)
        .commit()
        .catch(() => null);

      await appendOrderEvent(order._id, {
        type: "delivery_pin_failed",
        source: "driver-actions",
        actor: driverId,
        payload: { attempt: patch.deliveryPinAttemptCount, locked: pinResult.locked },
      }).catch(() => null);

      return {
        ok: false,
        error: pinResult.locked
          ? "NIP incorrecto. Bloqueado por 15 minutos."
          : `NIP incorrecto. Te quedan ${pinResult.attemptsRemaining} intentos.`,
      };
    }

    if (pinResult.reason === "locked") {
      return { ok: false, error: "El NIP está bloqueado temporalmente. Intenta en 15 minutos." };
    }
    if (pinResult.reason === "expired") {
      return { ok: false, error: "El NIP expiró. Contacta a soporte." };
    }
    if (pinResult.reason === "blocked") {
      return {
        ok: false,
        error: pinResult.blockReason === "expired"
          ? "El código de entrega expiró. Contacta a soporte."
          : "El código de entrega no está disponible aún.",
      };
    }
    if (pinResult.reason === "no_pin_required") {
      return { ok: false, error: "Esta orden no requiere NIP. Usa markDelivered directamente." };
    }
    if (pinResult.reason === "not_at_door") {
      return { ok: false, error: "El pedido no está en puerta." };
    }
    return { ok: false, error: "No se pudo validar el NIP." };
  }

  // NIP validado → registrar evento y completar entrega
  await appendOrderEvent(order._id, {
    type: "delivery_pin_verified",
    source: "driver-actions",
    actor: driverId,
  }).catch(() => null);

  try {
    await completeDeliveredOrder(
      order as unknown as Record<string, unknown>,
      driverId,
      nowDate,
      now,
      { verifiedByDriver: true }
    );
  } catch (error) {
    console.error("[driver-actions] markDeliveredWithPin error:", error);
    return {
      ok: false,
      error: "El pedido cambió justo al confirmar la entrega. Reintenta en un momento.",
    };
  }

  return { ok: true, newState: "delivered", dispatchStatus: "completed" };
}
