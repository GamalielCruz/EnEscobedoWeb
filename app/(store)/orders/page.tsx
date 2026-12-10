import { formatCurrency } from "@/lib/formatCurrency";
import Link from "next/link";
import { findMyOrderNumber, getOrdersPage } from "@/sanity/lib/orders/getMyOrders";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Clock, Package, ShoppingBag, Truck } from "lucide-react";

import { OrdersRefresh } from "@/components/OrdersRefresh";
import OrderTrackingScreen from "@/components/OrderTrackingScreen";
import { OrdersStatusNotifications } from "@/components/OrdersStatusNotifications";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { NipStatusCard } from "@/components/NipStatusCard";
import { PendingRatingPrompt } from "@/components/ratings/PendingRatingPrompt";
import { orderRequiresDeliveryPin, revealDeliveryPin } from "@/lib/delivery-pin";
import { buildNipSenderView } from "@/lib/nip-sender-view";

const BRAND_COLOR = "#eb1902";

// Cuántos pedidos se pintan de entrada. «Ver más» suma otra página al
// listado en vez de volcar todo el historial de golpe.
const ORDERS_PAGE_SIZE = 5;
const ORDERS_MAX_LIMIT = 50;

function parseLimit(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < ORDERS_PAGE_SIZE) return ORDERS_PAGE_SIZE;
  return Math.min(parsed, ORDERS_MAX_LIMIT);
}

function parseOrder(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && raw.trim() ? raw.trim() : null;
}

interface ExtendedOrder {
  _id?: string;
  orderNumber?: string;
  orderDate?: string;
  createdAt?: string;
  status?: string;
  totalPrice?: number;
  currency?: string;
  paymentMethod?: string;
  products?: Array<{
    product?: {
      _id?: string;
      name?: string;
      price?: number;
      image?: any;
    };
    quantity?: number;
    notes?: string;
    allergies?: string[];
  }>;
  isClickCollect?: boolean;
  pickupCode?: string;
  storeInfo?: {
    storeName?: string;
    storeAddress?: string;
    storePhone?: string;
  };
  amountDiscount?: number;
  orderType?: string;
  serviceKind?: string;
  mandadoMode?: "pickup" | "purchase";
  mandadoOrigin?: { label?: string };
  mandadoDestination?: { label?: string };
  mandadoOriginReference?: string;
  mandadoDestinationReference?: string;
  mandadoDetails?: string;
  mandadoEntregaSegura?: boolean;
  deliveryPinCiphertext?: string;
  deliveryVerificationMethod?: string;
  deliveryVerificationStatus?: string;
  nipDeliveryStatus?: string;
  deliveryPinExpiresAt?: string;
  deliveryPinRegenCount?: number;
  deliveryPinRegenCooldownUntil?: string;
  nipResendCooldownUntil?: string;
  mandadoNipRecipient?: string;
  mandadoRecipientWhatsAppDeclared?: boolean;
  mandadoRecipientName?: string;
  mandadoRecipientPhone?: string;
}

const getStatusLabel = (status: string | undefined, isClickCollect?: boolean) => {
  const labels: Record<string, string> = {
    pending: "Recibido",
    paid: "Recibido",
    pending_delivery: "Recibido",
    pending_pickup: "Recibido",
    processing: "Preparando",
    shipped: "En Camino",
    ready_for_pickup: isClickCollect ? "Listo para Recoger" : "En Camino",
    completed: "Completado",
    delivered: "Completado",
    picked_up: "Completado",
    cancelled: "Cancelado",
    failed: "Fallido",
    expired: "Expirado",
  };

  return labels[status || ""] || "Recibido";
};

const ActiveOrderCard = ({ order }: { order: ExtendedOrder }) => {
  // Regla única de NIP: se muestra solo si la orden REALMENTE lo requiere
  // (mandados: Entrega segura activa; restaurantes: método pin pendiente).
  // La existencia de un NIP almacenado NO implica requisito.
  // Mandados: el PIN NO se revela aquí; lo decide NipStatusCard según el canal
  // (nunca al remitente cuando el canal es el destinatario).
  // Experiencia del NIP (CASOS 1-8): view model puro, humano, sin estados
  // técnicos de Meta. Aplica a mandados Y restaurantes: en restaurantes el
  // código vive en la web del cliente, así que la tarjeta es la única forma en
  // que lo ve (antes se ocultaba con `isMandado &&` y la entrega con NIP de un
  // pedido de restaurante quedaba imposible de cerrar).
  const nipView = orderRequiresDeliveryPin(order as ExtendedOrder)
    ? buildNipSenderView(order as ExtendedOrder)
    : null;
  let nipPin: string | undefined;
  try {
    nipPin =
      nipView?.showPinToSender && order.deliveryPinCiphertext
        ? revealDeliveryPin(order.deliveryPinCiphertext)
        : undefined;
  } catch {
    // Sin DELIVERY_PIN_SECRET válido no se puede descifrar: la tarjeta se pinta
    // sin el código (el estado y las acciones siguen funcionando).
    nipPin = undefined;
  }

  if (!order.orderNumber) {
    return null;
  }

  return (
    <section className="space-y-3">
      {nipView && order._id && <NipStatusCard orderId={order._id} view={nipView} pin={nipPin} />}

      {/* Seguimiento completo en vivo: número de orden, total, fase,
          repartidor asignado, detalles y acciones. */}
      <OrderTrackingScreen orderNumber={order.orderNumber} embedded />
    </section>
  );
};

const PastOrderCard = ({ order }: { order: ExtendedOrder }) => {
  const isCancelled = order.status === "cancelled" || order.status === "failed" || order.status === "expired";
  const createdAt = order.orderDate ?? order.createdAt;

  return (
    <div className="flex flex-col justify-between gap-4 border-2 border-gray-200 bg-white p-4 transition-colors hover:border-gray-300 sm:flex-row sm:items-center">
      <div className="flex items-start gap-4">
        <div className={`mt-1 h-3 w-3 shrink-0 ${isCancelled ? "bg-[#EB1902]" : "bg-[#09193B]"}`} />
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#09193B]">
            Orden #{order.orderNumber}
            {order.isClickCollect && (
              <span className="border-2 border-gray-200 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-gray-500">
                Click & Collect
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {createdAt ? new Date(createdAt).toLocaleDateString("es-MX") : ""} · {order.serviceKind === "mandado" ? "Mandado" : `${order.products?.length ?? 0} productos`}
          </p>
          <p
            className={`mt-2 inline-block border-2 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${
              isCancelled ? "border-[#EB1902] text-[#EB1902]" : "border-gray-200 text-gray-600"
            }`}
          >
            {getStatusLabel(order.status, order.isClickCollect)}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="text-lg font-black text-[#09193B]">{formatCurrency(order.totalPrice ?? 0, order.currency)}</p>
        <span className="text-[10px] font-black uppercase tracking-wide text-gray-400">Total</span>
      </div>
    </div>
  );
};

async function Orders({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { userId } = await auth();

  if (!userId) {
    redirect("/");
  }

  const params = (await searchParams) ?? {};
  const limit = parseLimit(params.limit);
  const { orders: rows, total } = await getOrdersPage(userId, limit);
  const orders = rows as ExtendedOrder[];
  const activeStatuses = ["pending", "paid", "processing", "pending_delivery", "pending_pickup", "shipped", "ready_for_pickup"];

  const activeOrders = orders.filter((order) => activeStatuses.includes(order.status || ""));
  const pastOrders = orders.filter((order) => !activeStatuses.includes(order.status || ""));

  // Seguimiento en vivo del pedido recién creado (llegada desde el checkout
  // con ?order=). Solo si el pedido es de este usuario: la lista sale de una
  // consulta filtrada por clerkUserId, así que buscar aquí ya es seguro.
  const focusedParam = parseOrder(params.order);
  const focusedOrder = focusedParam
    ? orders.find(
        (order) => order.orderNumber === focusedParam || order._id === focusedParam
      )
    : undefined;
  // Si el pedido no entra en la página visible (activo antiguo) se busca
  // aparte; sigue filtrado por clerkUserId: no hay fuga entre usuarios.
  const focusedNumber = focusedParam
    ? focusedOrder?.orderNumber ?? (await findMyOrderNumber(userId, focusedParam))
    : null;
  // Si el pedido enfocado ya se pinta con su seguimiento dentro de «Pedidos en
  // Curso», no repetimos el mismo panel arriba.
  const focusedInList = focusedNumber
    ? activeOrders.some((order) => order.orderNumber === focusedNumber)
    : false;
  const showFocusedTracking = Boolean(focusedNumber) && !focusedInList;
  const hasMore = total > orders.length;
  const listHref = limit > ORDERS_PAGE_SIZE ? `/orders?limit=${limit}` : "/orders";
  const moreHref = `/orders?limit=${limit + ORDERS_PAGE_SIZE}${
    focusedNumber ? `&order=${encodeURIComponent(focusedNumber)}` : ""
  }`;

  return (
    <div className="min-h-screen bg-gray-50 pb-8 pt-4 sm:pt-6">
      <OrdersRefresh userId={userId} />

      <div className="mx-auto w-full max-w-3xl space-y-7 px-4">
        <OrdersStatusNotifications />

        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
            Tus pedidos
          </p>
          <h1 className="mt-1 text-2xl font-black text-[#09193B] md:text-3xl">Mis pedidos</h1>
          <p className="mt-1 text-sm text-gray-500">Estado y resumen de tus compras</p>
        </div>

        {/* Tarjeta de calificación: pedido entregado hace < 72 h sin evaluar. */}
        <PendingRatingPrompt />

        {/* Seguimiento en vivo del pedido por el que se llegó desde el checkout. */}
        {showFocusedTracking && focusedNumber && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3 border-b-2 border-gray-200 pb-2">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4" style={{ color: BRAND_COLOR }} />
                <h2 className="text-[11px] font-black uppercase tracking-[0.22em] text-[#09193B]">
                  Estado de tu pedido
                </h2>
              </div>
              <Link
                href={listHref}
                scroll={false}
                className="text-[11px] font-black uppercase tracking-wide text-[#EB1902] underline underline-offset-4"
              >
                Ver todos
              </Link>
            </div>
            <OrderTrackingScreen orderNumber={focusedNumber} embedded />
          </section>
        )}

        <section className="space-y-6">
          <div className="flex items-center gap-2 border-b-2 border-gray-200 pb-2">
            <Package className="h-4 w-4" style={{ color: BRAND_COLOR }} />
            <h2 className="text-[11px] font-black uppercase tracking-[0.22em] text-[#09193B]">
              Pedidos en curso
            </h2>
          </div>

          {activeOrders.length === 0 ? (
            <div className="border-2 border-dashed border-gray-300 bg-white py-12 text-center">
              <ShoppingBag className="mx-auto mb-3 h-10 w-10 text-gray-300" />
              <p className="text-sm font-bold text-gray-500">No tienes pedidos en curso.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {activeOrders.map((order) => (
                <ActiveOrderCard key={order._id} order={order} />
              ))}
            </div>
          )}
        </section>

        {pastOrders.length > 0 && (
          <section className="space-y-4 pt-4">
            <div className="flex items-center gap-2 border-b-2 border-gray-200 pb-2">
              <Clock className="h-4 w-4 text-gray-500" />
              <h2 className="text-[11px] font-black uppercase tracking-[0.22em] text-gray-500">
                Historial
              </h2>
            </div>
            <div className="space-y-3">
              {pastOrders.map((order) => (
                <PastOrderCard key={order._id} order={order} />
              ))}
            </div>
          </section>
        )}

        {/* Paginación del listado: primero unos cuantos, el resto a demanda. */}
        {hasMore && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <Link
              href={moreHref}
              scroll={false}
              className="border-2 border-[#09193B] px-5 py-2.5 text-[11px] font-black uppercase tracking-wide text-[#09193B] transition-colors hover:bg-[#09193B] hover:text-white"
            >
              Ver más órdenes
            </Link>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Mostrando {orders.length} de {total}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default Orders;
