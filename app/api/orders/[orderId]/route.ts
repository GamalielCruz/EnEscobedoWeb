import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { writeClient } from "@/sanity/lib/client";
import { backendClient } from "@/sanity/lib/backendClient";
import { urlFor } from "@/sanity/lib/image";
import type { SanityImageSource } from "@sanity/image-url/lib/types/types";
import {
  buildStateFields,
  DispatchStatusValue,
  OrderStatusValue,
  PaymentStatusValue,
} from "@/lib/order-state";
import { appendOrderEvent } from "@/lib/order-events";
import { haversineMeters } from "@/lib/dispatch/routing";
import {
  canCustomerCancel,
  customerPhaseHint,
  customerPhaseLabel,
  deriveCustomerPhase,
  prolongedSearchCopy,
  type CustomerTrackingPhase,
} from "@/lib/order-tracking";

export const dynamic = "force-dynamic";

// ── Proyección mínima de solo lectura ────────────────────────────────────
// Nunca exponer datos operativos internos (ofertas, offeredTo, NIP, teléfonos
// del repartidor). Solo lo que la pantalla de tracking necesita mostrar.
// Lectura SIN CDN: un pedido recién creado (p. ej. pago con TARJETA, cuya
// orden nace en /api/checkout/confirm) debe aparecer de inmediato en el
// seguimiento; el CDN puede servirlo con retraso y romper la pantalla de
// espera durante los primeros segundos.
const TRACKING_QUERY = `*[_type == "order" && !(_id in path('drafts.**')) && (_id == $orderNumber || orderNumber == $orderNumber) && clerkUserId == $userId][0]{
  _id,
  orderNumber,
  orderType,
  pickupCode,
  serviceKind,
  status,
  orderStatus,
  paymentStatus,
  paymentMethod,
  dispatchStatus,
  "hasAssignedDriver": defined(repartidorAsignado),
  mandadoPickupAtDoor,
  mandadoEnRuta,
  driverPickupCompletedAt,
  restaurantPickedUpAt,
  preparationStatus,
  readyAt,
  pickedUpAt,
  driverApproachStartKm,
  updatedAt,
  "createdAt": coalesce(orderDate, _createdAt),
  totalPrice,
  currency,
  "storeName": coalesce(affiliateStore->name, pickupStore->name, storeInfo.storeName, "Tu comercio"),
  "storeAddress": coalesce(affiliateStore->address.street, pickupStore->address.street, ""),
  "storeCoordinates": coalesce(affiliateStore->coordinates, pickupStore->coordinates),
  "deliveryLat": coalesce(shippingAddress.latitude, mandadoDestination.lat),
  "deliveryLng": coalesce(shippingAddress.longitude, mandadoDestination.lng),
  "driverLat": repartidorAsignado->ultimaUbicacion.lat,
  "driverLng": repartidorAsignado->ultimaUbicacion.lng,
  "driverReportedAt": repartidorAsignado->ultimaUbicacion.reportedAt,
  "driverSamples": repartidorAsignado->ubicacionesRecientes[]{ lat, lng, at },
  "deliveryLine1": shippingAddress.line1,
  "deliveryCity": shippingAddress.city,
  "deliveryState": shippingAddress.state,
  "deliveryReference": shippingAddress.line2,
  "mandadoOriginLabel": mandadoOrigin.label,
  "mandadoDestinationLabel": mandadoDestination.label,
  "items": products[0...20]{
    quantity,
    "name": product->name,
    "image": product->image
  },
  "driver": select(
    defined(repartidorAsignado) => {
      "nombre": repartidorAsignado->nombre,
      "foto": repartidorAsignado->foto,
      "calificacion": repartidorAsignado->calificacion
    },
    null
  ),
  fulfillmentTiming,
  "customerPhone": phone,
  "customerName": customerName
}`;

type TrackingDoc = {
  _id: string;
  orderNumber?: string;
  orderType?: string;
  pickupCode?: string;
  serviceKind?: string;
  status?: string;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  dispatchStatus?: string;
  hasAssignedDriver?: boolean;
  mandadoPickupAtDoor?: boolean;
  mandadoEnRuta?: boolean;
  driverPickupCompletedAt?: string | null;
  restaurantPickedUpAt?: string | null;
  preparationStatus?: string;
  readyAt?: string;
  pickedUpAt?: string;
  driverApproachStartKm?: number;
  storeCoordinates?: { latitude?: number; longitude?: number } | null;
  deliveryLat?: number;
  deliveryLng?: number;
  driverLat?: number;
  driverLng?: number;
  driverReportedAt?: string;
  driverSamples?: Array<{ lat?: number; lng?: number; at?: string }> | null;
  updatedAt?: string;
  createdAt?: string;
  totalPrice?: number;
  currency?: string;
  storeName?: string;
  storeAddress?: string;
  deliveryLine1?: string;
  deliveryCity?: string;
  deliveryState?: string;
  deliveryReference?: string;
  mandadoOriginLabel?: string;
  mandadoDestinationLabel?: string;
  items?: Array<{ quantity?: number; name?: string | null; image?: unknown }>;
  driver?: { nombre?: string; foto?: unknown; calificacion?: number } | null;
  fulfillmentTiming?: string;
  customerPhone?: string;
  customerName?: string;
};

// Pickup / Click & Collect: no hay repartidor ni mapa, así que el copy por
// fases del reparto no aplica. La fase sigue siendo la misma ("accepted"),
// pero el texto habla de preparación y recogida en tienda.
function pickupCopy(
  order: TrackingDoc,
  phase: CustomerTrackingPhase
): { label: string; hint: string | null } {
  if (phase === "cancelled") return { label: "Pedido cancelado", hint: null };
  if (phase === "delivered") {
    return { label: "Pedido entregado", hint: "¡Gracias por tu compra!" };
  }
  const ready = (order.orderStatus ?? order.status) === "ready_for_pickup";
  return ready
    ? {
        label: "Tu pedido está listo para recoger",
        hint: "Muéstrale tu código al personal de la tienda.",
      }
    : {
        label: "Estamos preparando tu pedido",
        hint: "Te avisamos aquí en cuanto esté listo para recoger.",
      };
}

// ── Ubicación más reciente del repartidor ───────────────────────────────

type DriverSample = { lat: number; lng: number; at: string };

function latestDriverFix(order: TrackingDoc): DriverSample | null {
  const candidates: DriverSample[] = [];

  for (const sample of order.driverSamples ?? []) {
    if (
      typeof sample.lat === "number" &&
      typeof sample.lng === "number" &&
      typeof sample.at === "string" &&
      Number.isFinite(Date.parse(sample.at))
    ) {
      candidates.push({ lat: sample.lat, lng: sample.lng, at: sample.at });
    }
  }
  // La última posición también sirve de respaldo (repartidor sin historial aún).
  if (
    typeof order.driverLat === "number" &&
    typeof order.driverLng === "number" &&
    typeof order.driverReportedAt === "string" &&
    Number.isFinite(Date.parse(order.driverReportedAt))
  ) {
    candidates.push({
      lat: order.driverLat,
      lng: order.driverLng,
      at: order.driverReportedAt,
    });
  }

  let best: DriverSample | null = null;
  for (const candidate of candidates) {
    if (!best || Date.parse(candidate.at) > Date.parse(best.at)) best = candidate;
  }
  return best;
}

// Estado del comercio para colorear el nodo del trayecto. Se deriva de los
// campos de preparación existentes, nunca de estados internos de despacho.
type RestaurantState = "received" | "preparing" | "ready" | "picked_up";

function restaurantStateFor(
  order: TrackingDoc,
  phase: CustomerTrackingPhase
): RestaurantState {
  if (phase === "en_route" || phase === "delivered" || order.pickedUpAt) {
    return "picked_up";
  }
  if (
    order.readyAt ||
    order.orderStatus === "ready_for_pickup" ||
    order.preparationStatus === "completed"
  ) {
    return "ready";
  }
  if (
    order.preparationStatus === "in_preparation" ||
    (order.orderStatus ?? order.status) === "processing"
  ) {
    return "preparing";
  }
  return "received";
}

function buildPayload(order: TrackingDoc, phase: CustomerTrackingPhase, noDrivers: boolean) {
  const isPickup = order.orderType === "pickup";
  const copy = isPickup
    ? pickupCopy(order, phase)
    : { label: customerPhaseLabel(phase), hint: customerPhaseHint(phase) };
  const destination =
    order.mandadoDestinationLabel ??
    [order.deliveryLine1, order.deliveryCity].filter(Boolean).join(", ") ??
    "";
  const originLabel = order.mandadoOriginLabel ?? order.storeName ?? "Tu comercio";

  const activeDriverPhase =
    phase === "accepted" || phase === "pickup_arrival" || phase === "en_route";
  const storePoint =
    typeof order.storeCoordinates?.latitude === "number" &&
    typeof order.storeCoordinates?.longitude === "number"
      ? {
          lat: order.storeCoordinates.latitude,
          lng: order.storeCoordinates.longitude,
        }
      : null;
  const driverFix = activeDriverPhase ? latestDriverFix(order) : null;
  const distanceToStoreKm =
    driverFix && storePoint ? haversineMeters(driverFix, storePoint) / 1000 : null;
  // Base para pintar la aproximación: la distancia al aceptar la oferta. Si el
  // pedido es anterior a esa marca se usa una referencia de 3 km.
  const approachStartKm =
    typeof order.driverApproachStartKm === "number" && order.driverApproachStartKm > 0.1
      ? order.driverApproachStartKm
      : 3;
  const approachProgress =
    distanceToStoreKm == null
      ? null
      : Math.min(1, Math.max(0, 1 - distanceToStoreKm / approachStartKm));
  const deliveryPoint =
    typeof order.deliveryLat === "number" && typeof order.deliveryLng === "number"
      ? { lat: order.deliveryLat, lng: order.deliveryLng }
      : null;
  const routeDestination = phase === "en_route" ? deliveryPoint : storePoint;

  return {
    orderNumber: order.orderNumber ?? "",
    orderId: order._id,
    phase,
    phaseLabel: copy.label,
    phaseHint: copy.hint,
    isPickup,
    pickupCode: isPickup ? order.pickupCode ?? null : null,
    prolonged: prolongedSearchCopy({ phase, noDrivers }),
    canCancel: canCustomerCancel({ phase, orderStatus: order.orderStatus ?? order.status }),
    paymentMethod: order.paymentMethod ?? null,
    paymentStatus: order.paymentStatus ?? null,
    driver:
      (phase === "accepted" || phase === "pickup_arrival" || phase === "en_route") && order.driver
        ? {
            nombre: order.driver.nombre ?? null,
            foto: order.driver.foto ?? null,
            calificacion: typeof order.driver.calificacion === "number" ? order.driver.calificacion : null,
          }
        : null,
    summary: {
      storeName: originLabel,
      storeAddress: order.mandadoOriginLabel ? order.storeName ?? "" : order.storeAddress ?? "",
      destination,
      destinationReference: order.deliveryReference ?? "",
      items: (order.items ?? []).map((item) => ({
        quantity: item.quantity ?? 1,
        name: item.name ?? "Producto",
        image: item.image ? urlFor(item.image as SanityImageSource).width(96).height(96).url() : null,
      })),
      total: order.totalPrice ?? null,
      currency: order.currency ?? "MXN",
    },
    createdAt: order.createdAt ?? null,
    updatedAt: order.updatedAt ?? null,
    restaurantState: restaurantStateFor(order, phase),
    /** Posición más reciente reportada por el repartidor. */
    driverLocation: driverFix,
    routeDestination,
    /** 0-1 de avance hacia el comercio: pinta el tramo repartidor → local. */
    driverApproachProgress: approachProgress,
  };
}

// ── GET: estado de tracking en tiempo casi real ─────────────────────────
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await params;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const order = await backendClient.fetch<TrackingDoc | null>(TRACKING_QUERY, {
    orderNumber: orderId,
    userId,
  });

  if (!order) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  const phase = deriveCustomerPhase({
    serviceKind: order.serviceKind,
    orderType: order.orderType,
    status: order.status,
    orderStatus: order.orderStatus,
    dispatchStatus: order.dispatchStatus,
    hasAssignedDriver: order.hasAssignedDriver,
    mandadoPickupAtDoor: order.mandadoPickupAtDoor,
    mandadoEnRuta: order.mandadoEnRuta,
    driverPickupCompletedAt: order.driverPickupCompletedAt,
    restaurantPickedUpAt: order.restaurantPickedUpAt,
  });

  const payload = buildPayload(order, phase, false);
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" },
  });
}

// ── DELETE: cancelación del cliente ─────────────────────────────────────
// Respeta las reglas de negocio: solo antes de recolección; Stripe cobrado
// pasa a requires_refund (reconciliación existente); COD marca el pedido
// cancelado y notifica por WhatsApp con la plantilla existente.
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await params;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const order = await backendClient.fetch<TrackingDoc | null>(TRACKING_QUERY, {
    orderNumber: orderId,
    userId,
  });

  if (!order) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  const phase = deriveCustomerPhase({
    serviceKind: order.serviceKind,
    orderType: order.orderType,
    status: order.status,
    orderStatus: order.orderStatus,
    dispatchStatus: order.dispatchStatus,
    hasAssignedDriver: order.hasAssignedDriver,
    mandadoPickupAtDoor: order.mandadoPickupAtDoor,
    mandadoEnRuta: order.mandadoEnRuta,
    driverPickupCompletedAt: order.driverPickupCompletedAt,
    restaurantPickedUpAt: order.restaurantPickedUpAt,
  });

  const reason = String((await request.json().catch(() => ({})))?.reason ?? "customer_cancelled").slice(0, 200);

  if (!canCustomerCancel({ phase, orderStatus: order.orderStatus ?? order.status })) {
    return NextResponse.json(
      { error: "El pedido ya no puede cancelarse en esta etapa." },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const orderType = order.orderType === "pickup" ? "pickup" : "delivery";
  const isStripeOrder = order.paymentMethod === "stripe";
  const currentPaymentStatus = (order.paymentStatus ?? "pending") as PaymentStatusValue;
  const paymentStatus: PaymentStatusValue =
    isStripeOrder && currentPaymentStatus === "paid" ? "requires_refund" : currentPaymentStatus;

  const stateFields = buildStateFields({
    orderType,
    orderStatus: "cancelled" as OrderStatusValue,
    paymentStatus,
    dispatchStatus: "not_required" as DispatchStatusValue,
    settlementStatus: isStripeOrder && currentPaymentStatus === "paid" ? "pending" : "cancelled",
    paymentMethod: order.paymentMethod,
  });

  const updateData: Record<string, unknown> = {
    ...stateFields,
    cancelledAt: now,
    updatedAt: now,
  };
  if (order.fulfillmentTiming === "scheduled") updateData.scheduleStatus = "cancelled";

  await writeClient
    .patch(order._id)
    .set(updateData)
    .commit({ autoGenerateArrayKeys: true });

  await appendOrderEvent(order._id, {
    type: "cancelled",
    source: "api/orders/[orderId]",
    actor: userId,
    reason,
  });

  // Notificación WhatsApp de cancelación (best-effort, plantilla existente).
  if (order.customerPhone && order.orderNumber) {
    void (async () => {
      try {
        const { sendOrderCancelled } = await import("@/lib/whatsapp");
        await sendOrderCancelled(
          order.customerPhone!,
          order.customerName || "Cliente",
          order.orderNumber!
        );
      } catch (error) {
        console.error("[orders DELETE] WhatsApp cancel error:", error);
      }
    })();
  }

  // Sincroniza Baserow (best-effort, igual que el resto de mutaciones).
  void (async () => {
    try {
      const { syncBaserowOrderById } = await import("@/lib/baserow");
      await syncBaserowOrderById(order._id);
    } catch (error) {
      console.error("[orders DELETE] Baserow sync error:", error);
    }
  })();

  return NextResponse.json({
    success: true,
    data: {
      orderId: order._id,
      orderNumber: order.orderNumber ?? "",
      orderStatus: "cancelled",
      paymentStatus,
    },
  });
}
