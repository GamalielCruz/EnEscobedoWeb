"use client";

import * as React from "react";
import { Copy, ExternalLink, MapPin, Phone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { statusConfig } from "./dashboard.constants";
import {
  DashboardDescription,
  DashboardPanel,
  DashboardStatusPill,
} from "./dashboard.design";
import type { DashboardOrder } from "./dashboard.types";
import {
  buildAddressLabel,
  formatCurrency,
  formatDate,
  getCustomizationTitle,
  getOrderQuickActions,
} from "./dashboard.utils";

type OrderCardProps = {
  order: DashboardOrder;
  compact?: boolean;
  updating?: boolean;
  onUpdateStatus?: (orderId: string, orderNumber: string, status: string) => void;
  onRefresh?: () => void;
};

function isTechnicalItemNote(note?: string) {
  return /^unitBasePrice=.*lineTotal=/i.test(String(note || "").trim());
}

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    console.error("Error copiando texto:", error);
  }
}

function actionClassName(variant: "primary" | "secondary" | "destructive") {
  const base =
    "h-8 rounded-none px-3 text-[10px] font-black uppercase tracking-wide shadow-none";
  if (variant === "primary") return `${base} bg-[#EB1902] text-white hover:bg-[#c11300]`;
  if (variant === "destructive") {
    return `${base} border-2 border-[#EB1902] bg-white text-[#EB1902] hover:bg-[#EB1902] hover:text-white`;
  }
  return `${base} border-2 border-gray-200 bg-white text-gray-600 hover:border-[#09193B] hover:text-[#09193B]`;
}

export function OrderCard({ order, compact = false, updating = false, onUpdateStatus, onRefresh }: OrderCardProps) {
  const [pin, setPin] = React.useState("");
  const [pinError, setPinError] = React.useState("");
  const [verifyingPin, setVerifyingPin] = React.useState(false);
  const status = statusConfig[order.status] ?? {
    label: order.status,
    color: "border-2 border-gray-200 bg-white text-gray-600",
  };
  const addressLabel = buildAddressLabel(order);
  const quickActions = getOrderQuickActions(order);
  const orderCode = order.pickupCode || order.orderNumber.slice(-8);
  const channelLabel =
    order.deliveryMethod === "home_delivery" ? "Delivery" : "Pickup";
  const requiresDeliveryPin =
    order.fulfillmentProvider === "restaurant_delivery" &&
    order.status === "shipped" &&
    order.deliveryVerificationStatus !== "verified";

  async function verifyDeliveryPin(event: React.FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(pin)) return setPinError("Ingresa los 6 dígitos.");
    setVerifyingPin(true);
    setPinError("");
    try {
      const response = await fetch(`/api/orders/${order._id}/verify-delivery-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo verificar el PIN.");
      setPin("");
      onRefresh?.();
    } catch (error) {
      setPinError(error instanceof Error ? error.message : "No se pudo verificar el PIN.");
    } finally {
      setVerifyingPin(false);
    }
  }

  if (compact) {
    return (
      <DashboardPanel className="px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DashboardStatusPill className={status.color}>{status.label}</DashboardStatusPill>
              <span className="text-[11px] font-mono text-gray-400">#{orderCode}</span>
            </div>
            <p className="mt-2 text-sm font-black text-[#09193B]">{order.customerInfo.name}</p>
            <DashboardDescription className="mt-1 text-[12px]">
              {order.items?.length || 0} productos · {formatCurrency(order.totalAmount)}
            </DashboardDescription>
          </div>
          <div className="text-right">
            <p className="text-[12px] font-medium text-gray-600">{formatDate(order.createdAt)}</p>
            <p className="mt-0.5 text-[11px] text-gray-400">{channelLabel}</p>
          </div>
        </div>
      </DashboardPanel>
    );
  }

  return (
    <DashboardPanel className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <DashboardStatusPill className={status.color}>{status.label}</DashboardStatusPill>
            <span className="font-mono text-[11px] text-gray-400">#{orderCode}</span>
          </div>

          <p className="mt-2 truncate text-[15px] font-black tracking-tight text-[#09193B]">
            {order.customerInfo.name}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-gray-500">
            {order.customerInfo.email ? (
              <span className="truncate">{order.customerInfo.email}</span>
            ) : null}
            {order.customerInfo.phone ? (
              <a
                href={`tel:${order.customerInfo.phone}`}
                className="inline-flex items-center gap-1 hover:text-[#09193B]"
              >
                <Phone className="h-3 w-3" />
                {order.customerInfo.phone}
              </a>
            ) : null}
            <span className="text-gray-300">·</span>
            <span>{channelLabel}</span>
            <span className="text-gray-300">·</span>
            <span>{formatDate(order.createdAt)}</span>
          </div>
        </div>

        <p className="shrink-0 text-lg font-black tracking-tight text-[#09193B]">
          {formatCurrency(order.totalAmount)}
        </p>
      </div>

      <ul className="mt-3 space-y-2 border-t border-gray-100 pt-3">
        {(order.items || []).map((item, index) => (
          <li key={`${item.productId}-${index}`} className="flex items-start justify-between gap-4">
            <div className="min-w-0 text-[13px]">
              <p className="font-semibold text-[#09193B]">
                <span className="font-black">{item.quantity}x</span> {item.productName}
              </p>

              {item.customizations?.length ? (
                <div className="mt-0.5 space-y-0.5 text-[12px] text-gray-500">
                  {item.customizations.map((custom, customIndex) => (
                    <p key={`${custom.title}-${customIndex}`}>
                      {getCustomizationTitle(custom, item)}:{" "}
                      {custom.options?.map((option, optionIndex) => (
                        <span key={`${option.label}-${optionIndex}`}>
                          {option.label}
                          {option.priceDelta ? ` (+${formatCurrency(option.priceDelta)})` : ""}
                          {optionIndex < (custom.options?.length || 0) - 1 ? ", " : ""}
                        </span>
                      ))}
                    </p>
                  ))}
                </div>
              ) : null}

              {item.notes && !isTechnicalItemNote(item.notes) ? (
                <p className="mt-0.5 text-[12px] italic text-amber-700">{item.notes}</p>
              ) : null}

              {item.allergies?.length ? (
                <p className="mt-0.5 text-[12px] font-semibold text-[#EB1902]">
                  Alergias: {item.allergies.join(", ")}
                </p>
              ) : null}
            </div>

            <span className="shrink-0 text-[13px] tabular-nums text-gray-600">
              {formatCurrency(item.price)}
            </span>
          </li>
        ))}
      </ul>

      {addressLabel ? (
        <div className="mt-3 flex items-center gap-2 border-t border-gray-100 pt-2.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" />
          <p className="min-w-0 flex-1 truncate text-[12px] text-gray-500" title={addressLabel}>
            {addressLabel}
          </p>
          <button
            type="button"
            onClick={() => copyToClipboard(addressLabel)}
            className="inline-flex h-7 items-center gap-1 px-1.5 text-[10px] font-black uppercase tracking-wide text-gray-400 transition-colors hover:text-[#09193B]"
          >
            <Copy className="h-3 w-3" />
            Copiar
          </button>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLabel)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1 px-1.5 text-[10px] font-black uppercase tracking-wide text-gray-400 transition-colors hover:text-[#09193B]"
          >
            <ExternalLink className="h-3 w-3" />
            Mapa
          </a>
        </div>
      ) : null}

      {quickActions.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-3">
          {quickActions.map((action) => (
            <Button
              key={action.status}
              type="button"
              variant="outline"
              size="sm"
              className={actionClassName(action.variant ?? "secondary")}
              disabled={updating}
              onClick={() => onUpdateStatus?.(order._id, order.orderNumber, action.status)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}

      {requiresDeliveryPin ? (
        <form
          onSubmit={verifyDeliveryPin}
          className="mt-3 border-2 border-amber-300 bg-amber-50 p-3"
        >
          <label
            htmlFor={`delivery-pin-${order._id}`}
            className="text-[10px] font-black uppercase tracking-wide text-amber-950"
          >
            PIN de entrega
          </label>
          <div className="mt-2 flex gap-2">
            <Input
              id={`delivery-pin-${order._id}`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              aria-describedby={pinError ? `delivery-pin-error-${order._id}` : undefined}
              className="min-w-0 flex-1 rounded-none border-2 border-amber-300 bg-white px-3 py-2 font-mono text-lg tracking-[0.25em] outline-none focus:border-[#EB1902]"
            />
            <Button
              type="submit"
              disabled={verifyingPin || pin.length !== 6}
              className="rounded-none bg-[#EB1902] px-3 text-[10px] font-black uppercase tracking-wide text-white hover:bg-[#c11300]"
            >
              {verifyingPin ? "Validando…" : "Confirmar entrega"}
            </Button>
          </div>
          {pinError ? (
            <p
              id={`delivery-pin-error-${order._id}`}
              role="alert"
              className="mt-2 text-xs font-medium text-red-700"
            >
              {pinError}
            </p>
          ) : null}
          <p className="mt-2 text-[11px] text-amber-900">
            Solicítalo después de entregar físicamente el pedido.
          </p>
        </form>
      ) : null}
    </DashboardPanel>
  );
}
