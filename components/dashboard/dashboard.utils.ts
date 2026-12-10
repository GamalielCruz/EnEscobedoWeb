"use client";

import type { OrderItem } from "@/hooks/useOrderNotifications";

import { finalStatuses } from "./dashboard.constants";
import { getStoreOperationalState } from "@/lib/storeOperationalState";
import type {
  DashboardOrder,
  OrderQuickAction,
  Product,
  ProductFormState,
  StoreConfig,
  StoreSettingsDraft,
} from "./dashboard.types";

export function getLocalDayBounds() {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return {
    startAt: start.toISOString(),
    endAt: end.toISOString(),
  };
}

export function formatDate(value?: string) {
  if (!value) return "Sin fecha";
  return new Date(value).toLocaleString("es-MX", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(value);
}

export function buildAddressLabel(order: DashboardOrder) {
  const address = order.deliveryAddress;
  if (!address) return "";

  return [
    address.line1,
    address.line2,
    [address.postal_code, address.city].filter(Boolean).join(" "),
    address.state,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

export function extractPlainTextFromBlocks(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value
    .flatMap((block: { children?: Array<{ text?: string }> }) => block.children ?? [])
    .map((child: { text?: string }) => child?.text ?? "")
    .join(" ")
    .trim();
}

export function createEmptyProductForm(): ProductFormState {
  return {
    name: "",
    price: "",
    description: "",
    stock: "",
    image: null,
    categories: [],
    optionGroups: [],
    allowSpecialInstructions: true,
    acceptsAllergyRequests: false,
  };
}

export function productToFormState(product: Product): ProductFormState {
  return {
    name: product?.name || "",
    price: String(product?.price ?? ""),
    description: extractPlainTextFromBlocks(product?.description),
    stock: product?.stock != null ? String(product.stock) : "",
    image: product.image && "asset" in product.image ? product.image as ProductFormState["image"] : null,
    categories: Array.isArray(product?.categories)
      ? product.categories.map((category: { _id: string }) => category._id)
      : [],
    optionGroups: Array.isArray(product?.optionGroups) ? product.optionGroups : [],
    allowSpecialInstructions: product.allowSpecialInstructions !== false,
    acceptsAllergyRequests: product.acceptsAllergyRequests === true,
  };
}

export function getCustomizationTitle(custom: NonNullable<OrderItem["customizations"]>[number], item: OrderItem) {
  if (custom.title && !/^group-\d+$/.test(custom.title)) {
    return custom.title;
  }

  const match = custom.title?.match(/^group-(\d+)$/);
  const index = match ? Number(match[1]) : -1;
  const fallbackTitle = index >= 0 ? item.productOptionGroups?.[index]?.title : undefined;

  return fallbackTitle || custom.title || "Opcion";
}

export function getOrderQuickActions(order: DashboardOrder): OrderQuickAction[] {
  if (finalStatuses.includes(order.status)) {
    return [];
  }

  const actions: OrderQuickAction[] = [];
  const isDelivery = order.deliveryMethod === "home_delivery";
  // Pedidos aceptados pero sin preparación iniciada (incluye prepagados, cuyo
  // estado legacy es "paid" o "pending_delivery", no "pending").
  const notStarted = ["pending", "pending_delivery", "pending_pickup", "paid"].includes(
    order.status
  );
  const preparationStarted =
    order.preparationStatus === "in_preparation" || order.preparationStatus === "completed";

  if (order.status === "ready_for_pickup") {
    actions.push({ label: "Marcar como recogido", status: "picked_up", variant: "primary" });
  } else if (order.status === "processing") {
    if (isDelivery) {
      actions.push({ label: "En camino", status: "shipped", variant: "primary" });
    } else {
      actions.push({ label: "Orden lista", status: "ready_for_pickup", variant: "primary" });
    }
  } else if (order.status === "shipped" && !preparationStarted) {
    // El despacho ya asignó repartidor y el pedido figura "En camino" antes de
    // que el comercio marcara la preparación: se permite marcarla sin mover el
    // estado del pedido (eso sacaría la orden del app del repartidor).
    actions.push({ label: "Preparando", status: "preparing", variant: "secondary" });
  } else if (notStarted) {
    actions.push({
      label: "Preparando",
      status: "processing",
      variant: isDelivery ? "primary" : "secondary",
    });
    if (!isDelivery) {
      actions.push({ label: "Orden lista", status: "ready_for_pickup", variant: "primary" });
    }
  }

  // Ya se marcó "Preparando": el siguiente paso del comercio es avisar que
  // está listo, sin mover el estado del pedido (el repartidor conserva la orden).
  if (isDelivery && preparationStarted && order.preparationStatus !== "completed") {
    actions.unshift({
      label: "Pedido listo",
      status: "ready",
      variant: order.status === "processing" ? "secondary" : "primary",
    });
  }

  actions.push({ label: "Cancelar", status: "cancelled", variant: "destructive" });

  return actions;
}

export function buildStoreSettingsDraft(storeConfig: StoreConfig | null): StoreSettingsDraft {
  return {
    name: storeConfig?.name || "",
    isOpen: getStoreOperationalState(storeConfig).effectiveIsOpen,
    manualOperationalStatus: storeConfig?.manualOperationalStatus ?? "auto",
    highDemandMode:
      storeConfig?.highDemandMode ?? storeConfig?.serviceTypes?.onDemand ?? false,
    contact: {
      phone: storeConfig?.contact?.phone || "",
      email: storeConfig?.contact?.email || "",
      manager: storeConfig?.contact?.manager || "",
    },
    address: {
      street: storeConfig?.address?.street || "",
      city: storeConfig?.address?.city || "",
      state: storeConfig?.address?.state || "",
      postalCode: storeConfig?.address?.postalCode || "",
      country: storeConfig?.address?.country || "",
    },
    coordinates: {
      latitude: storeConfig?.coordinates?.latitude != null ? String(storeConfig.coordinates.latitude) : "",
      longitude: storeConfig?.coordinates?.longitude != null ? String(storeConfig.coordinates.longitude) : "",
    },
    operatingHours: {
      monday: storeConfig?.operatingHours?.monday || "",
      tuesday: storeConfig?.operatingHours?.tuesday || "",
      wednesday: storeConfig?.operatingHours?.wednesday || "",
      thursday: storeConfig?.operatingHours?.thursday || "",
      friday: storeConfig?.operatingHours?.friday || "",
      saturday: storeConfig?.operatingHours?.saturday || "",
      sunday: storeConfig?.operatingHours?.sunday || "",
    },
    serviceTypes: {
      delivery: storeConfig?.serviceTypes?.delivery ?? true,
      pickup: storeConfig?.serviceTypes?.pickup ?? true,
      deliveryRadius: Number(storeConfig?.serviceTypes?.deliveryRadius ?? 10),
      minimumOrderDelivery: Number(storeConfig?.serviceTypes?.minimumOrderDelivery ?? 100),
      onDemand: storeConfig?.serviceTypes?.onDemand ?? false,
      onDemandExtraMinutes: Number(storeConfig?.serviceTypes?.onDemandExtraMinutes ?? 15),
    },
    scheduledOrdersEnabled: storeConfig?.scheduledOrdersEnabled !== false,
    minimumPreparationMinutes: Number(storeConfig?.minimumPreparationMinutes ?? storeConfig?.deliveryTimeMin ?? 30),
    scheduledOrderIntervalMinutes: Number(storeConfig?.scheduledOrderIntervalMinutes ?? 30),
    maximumScheduledDays: Number(storeConfig?.maximumScheduledDays ?? 7),
    lastDeliveryOrderMinutesBeforeClose: Number(storeConfig?.lastDeliveryOrderMinutesBeforeClose ?? 30),
    lastPickupOrderMinutesBeforeClose: Number(storeConfig?.lastPickupOrderMinutesBeforeClose ?? 15),
  };
}

export function buildStoreChangesPayload(original: StoreConfig | null, draft: StoreSettingsDraft) {
  const baseline = buildStoreSettingsDraft(original);
  const changes: Record<string, unknown> = {};

  if (baseline.name !== draft.name.trim()) changes.name = draft.name.trim();
  if (baseline.manualOperationalStatus !== draft.manualOperationalStatus) changes.manualOperationalStatus = draft.manualOperationalStatus;
  if (baseline.isOpen !== draft.isOpen) changes.isOpen = draft.isOpen;
  if (baseline.highDemandMode !== draft.highDemandMode) changes.highDemandMode = draft.highDemandMode;

  if (JSON.stringify(baseline.contact) !== JSON.stringify(draft.contact)) {
    changes.contact = draft.contact;
  }
  if (JSON.stringify(baseline.address) !== JSON.stringify(draft.address)) {
    changes.address = draft.address;
  }
  if (JSON.stringify(baseline.coordinates) !== JSON.stringify(draft.coordinates)) {
    const latitude = Number(draft.coordinates.latitude);
    const longitude = Number(draft.coordinates.longitude);
    if (draft.coordinates.latitude.trim() !== "" && draft.coordinates.longitude.trim() !== "" &&
      Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
      Number.isFinite(longitude) && longitude >= -180 && longitude <= 180) {
      changes.coordinates = { latitude, longitude };
    }
  }
  if (JSON.stringify(baseline.operatingHours) !== JSON.stringify(draft.operatingHours)) {
    changes.operatingHours = draft.operatingHours;
  }

  const normalizedServiceTypes = {
    ...draft.serviceTypes,
    onDemand: draft.highDemandMode,
  };
  const baselineServiceTypes = {
    ...baseline.serviceTypes,
    onDemand: baseline.highDemandMode,
  };
  if (JSON.stringify(baselineServiceTypes) !== JSON.stringify(normalizedServiceTypes)) {
    changes.serviceTypes = normalizedServiceTypes;
  }
  for (const key of [
    "scheduledOrdersEnabled",
    "minimumPreparationMinutes",
    "scheduledOrderIntervalMinutes",
    "maximumScheduledDays",
    "lastDeliveryOrderMinutesBeforeClose",
    "lastPickupOrderMinutesBeforeClose",
  ] as const) {
    if (baseline[key] !== draft[key]) changes[key] = draft[key];
  }

  return changes;
}

export function getStoreStatusSummary(storeConfig: StoreConfig | null) {
  const { effectiveIsOpen, highDemandMode, canAcceptOrders } = getStoreOperationalState(storeConfig);

  if (!effectiveIsOpen) return "Tienda cerrada";
  if (!canAcceptOrders) return "No acepta pedidos";
  if (highDemandMode) return "Alta demanda";
  return "Operando";
}
