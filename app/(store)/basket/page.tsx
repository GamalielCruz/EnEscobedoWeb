"use client";

import type { Metadata } from "@/actions/createCheckoutSession";
import Loader from "@/components/Loader";
import { getCartProductImageUrl } from "@/lib/cart-product-image";
import Image from "next/image";
import Link from "next/link";
import useBasketStore from "@/store/store";
import { SignInButton, useAuth, useUser } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { useHydration } from "@/hooks/useHydration";
import { Store, CreditCard, Banknote, MapPin, X, Loader2, RefreshCw, Pencil, AlertCircle, Phone } from "lucide-react";
import ModernDeliveryFlow from '@/components/ModernDeliveryFlow';
import { getStoreOperationalState, getStoreServiceTiming } from "@/lib/storeOperationalState";
import {
  customerAddressStorageKey,
  normalizeCustomerAddress,
  parseCustomerAddress,
} from "@/lib/customer-address";
import type { FulfillmentSelection } from "@/lib/fulfillment-schedule";
import { calculateOrderTotal, PLATFORM_SERVICE_FEE_MXN } from "@/lib/platform-service-fee";
import { AddressSelector } from "@/components/AddressSelector";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CustomerAddress as StoredCustomerAddress } from "@/lib/customer-address";
import ProductSidebar from "@/components/ProductSidebar";
import type { Product } from "@/sanity.types";

/** Motocicleta: lucide no incluye un icono de moto en esta versión. Se usa el
 *  trazado de `motorbike` de Tabler (MIT), que comparte el mismo estilo de
 *  trazo de 24×24, 2 px y `currentColor` que el resto de iconos. */
function MotoIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="5" cy="16" r="3" />
      <circle cx="19" cy="16" r="3" />
      <path d="M7.5 14h5l4-4H6m1.5 4l4-4" />
      <path d="M13 6h2l1.5 3l2 4" />
    </svg>
  );
}

/** Encabezado de los campos de teléfono: icono en bloque navy y título
 *  tipográfico, en vez del emoji suelto. */
function PhoneHeading({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-[#09193B] text-white">
        <Phone className="h-4 w-4" aria-hidden />
      </span>
      <p className="text-sm font-black text-[#09193B]">{children}</p>
    </div>
  );
}

/** Campo de WhatsApp: prefijo +52 en bloque navy y número tipográfico, con el
 *  mismo lenguaje recto que el resto del checkout. */
function PhoneField({
  id,
  value,
  placeholder,
  onChange,
  onClear,
  disabled,
}: {
  id?: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-stretch border-2 border-gray-200 bg-white transition-colors focus-within:border-[#09193B]">
      <span className="flex select-none items-center border-r-2 border-gray-200 bg-gray-50 px-3 text-sm font-black text-[#09193B]">
        +52
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={10}
        placeholder={placeholder}
        value={value}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D/g, "").slice(0, 10))
        }
        disabled={disabled}
        className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm font-bold tracking-wide text-[#09193B] placeholder:font-medium placeholder:text-gray-400 focus:outline-none disabled:opacity-50"
      />
      {onClear && value.replace(/\D/g, "").length > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="px-3 text-gray-400 transition-colors hover:text-gray-600"
          aria-label="Limpiar"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Alerta de error del checkout: mismo lenguaje que las tarjetas del flujo
 *  (borde recto, icono en rojo de marca, texto navy). */
function CheckoutError({ children }: { children: string }) {
  return (
    <div
      role="alert"
      className="mt-2 flex items-start gap-2 border-2 border-[#EB1902] bg-red-50 px-3 py-2.5 text-sm font-semibold text-[#09193B]"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EB1902]" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

interface SavedStoreInfo {
  storeId: string;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  estimatedDelivery: string;
  customerAddress?: unknown;
}

type StoreServiceTypes = {
  delivery?: boolean;
  pickup?: boolean;
  isOpen?: boolean;
  manualOperationalStatus?: "open" | "closed" | "auto";
  highDemandMode?: boolean;
  operatingHours?: Record<string, string>;
  commercial?: { serviceFee?: number; onlinePaymentsEnabled?: boolean; premiumBadgeEnabled?: boolean };
  deliveryAvailability?: {
    available: boolean;
    provider: "restaurant" | "elmenu";
    connectedDrivers: number | null;
  };
};

type CheckoutDraft = {
  version: 1;
  updatedAt: number;
  serviceType: "delivery" | "pickup" | null;
  deliveryNotes: string;
  fulfillmentSelection: FulfillmentSelection | null;
};

const CHECKOUT_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const checkoutDraftStorageKey = (userId: string, storeId: string) =>
  `checkoutDraft:v1:${userId}:${storeId}`;

const cleanDisplayText = (value: unknown, fallback = "") => {
  return String(value || fallback)
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .trim();
};

const getServiceTiming = (storeData: any) => {
  const source = storeData?.store ?? storeData;
  const timing = getStoreServiceTiming(source, 10);

  return {
    onDemand: timing.highDemandMode,
    label: timing.label.replace(/ min$/, " minutos").replace("-", "-"),
  };
};

const getStoreOperationalStateLegacy = (storeData: any): ReturnType<typeof getStoreOperationalState> => {
  return getStoreOperationalState(storeData?.store ?? storeData);
};

const fetchStoreServiceTypes = async (storeId: string) => {
  try {
    const response = await fetch(`/api/store-service-types?storeId=${storeId}`, { cache: "no-store" });
    const data = await response.json();
    return data || null;
  } catch (error) {
    console.error("Error loading store service types:", error);
    return null;
  }
};

/** Normaliza la respuesta de /api/store-service-types al estado que usa la UI.
 *  Vive fuera del componente para que la carga inicial y el botón de
 *  "revisar repartidores" apliquen exactamente el mismo mapeo. */
const toStoreServiceTypes = (storeConfig: any): StoreServiceTypes | null =>
  storeConfig?.serviceTypes
    ? {
        ...storeConfig.serviceTypes,
        deliveryAvailability: storeConfig.deliveryAvailability,
        isOpen: storeConfig.isOpen,
        manualOperationalStatus: storeConfig.manualOperationalStatus,
        highDemandMode: storeConfig.highDemandMode,
        operatingHours: storeConfig.operatingHours,
        commercial: storeConfig.commercial,
      }
    : null;

const isVisibleBasketProduct = (product: any) => {
  const approvalStatus = product?.approvalStatus;
  return approvalStatus !== "pending" && approvalStatus !== "rejected" && product?.isVisible !== false;
};

const getBasketProductStoreId = (product: any): string =>
  product?.affiliateStore?._ref || product?.affiliateStore?._id || "";

const hasProductCustomization = (product: any) =>
  Array.isArray(product?.optionGroups) && product.optionGroups.length > 0;

function BasketPage() {
  const basketItems = useBasketStore((state) => state.items);
  const groupedItems = useMemo(() => basketItems.filter((item) => isVisibleBasketProduct(item.product)), [basketItems]);
  const clearBasket = useBasketStore((state) => state.clearBasket);
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const router = useRouter();
  // El JS de Clerk carga asíncrono: se renderiza su UI solo tras el montaje
  // para evitar hydration mismatches intermitentes (SignInButton/UserButton).
  const isHydrated = useHydration();

  const [isClient, setIsClient] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [method, setMethod] = useState<"card" | "cash" | null>("card");
  const [hasStoreSaved, setHasStoreSaved] = useState(false);
  const [savedStoreInfo, setSavedStoreInfo] = useState<SavedStoreInfo | null>(null);
  const [selectedStore, setSelectedStore] = useState<any | null>(null);
  const [customerAddress, setCustomerAddress] = useState<any | null>(null);
  const [serviceType, setServiceType] = useState<'delivery' | 'pickup' | null>(null);
  const [shippingCost, setShippingCost] = useState<number | null>(null);
  const [showCodPhoneForm, setShowCodPhoneForm] = useState(false);
  const [cashOnDeliveryPhone, setCashOnDeliveryPhone] = useState("");
  const [codError, setCodError] = useState("");
  const [isPickupStoreLoading, setIsPickupStoreLoading] = useState(false);
  const [showPickupPhoneForm, setShowPickupPhoneForm] = useState(false);
  const [pickupPhone, setPickupPhone] = useState("");
  const [pickupError, setPickupError] = useState("");
  const [codPhoneError, setCodPhoneError] = useState("");
  const [pickupPhoneError, setPickupPhoneError] = useState("");
  const [cardError, setCardError] = useState("");
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [showCardPhoneForm, setShowCardPhoneForm] = useState(false);
  const [cardPhone, setCardPhone] = useState("");
  const [cardWhatsappConsent, setCardWhatsappConsent] = useState(false);
  const [cardPhoneError, setCardPhoneError] = useState("");
  const [editingPhone, setEditingPhone] = useState(false);
  const [deliveryNotes, setDeliveryNotes] = useState("");
  // 1 = carrito/servicio, 2 = entrega o retiro, 3 = pago. Solo el paso
  // actual se expande; los completados quedan en una línea editable.
  const [step, setStep] = useState<1 | 2 | 3>(1);
  // Paso completado que el cliente abre desde su cuadro del encabezado.
  const [stepPreview, setStepPreview] = useState<1 | 2 | 3 | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const [pickupStoreError, setPickupStoreError] = useState<string | null>(null);
  const [pickupReloadToken, setPickupReloadToken] = useState(0);
  // Solo se reserva espacio inferior para la barra fija cuando el carrito
  // llega a su zona; así un carrito corto no genera scroll de más.
  const [needsCartBarSpace, setNeedsCartBarSpace] = useState(false);

  useEffect(() => {
    document.body.classList.add("has-basket-checkout");
    return () => document.body.classList.remove("has-basket-checkout");
  }, []);

  const [fulfillmentSelection, setFulfillmentSelection] = useState<FulfillmentSelection | null>(null);
  const [storeServiceTypes, setStoreServiceTypes] = useState<StoreServiceTypes | null>(null);
  const [refreshingAvailability, setRefreshingAvailability] = useState(false);
  const [hydratedDraftKey, setHydratedDraftKey] = useState<string | null>(null);
  const [addressDialogOpen, setAddressDialogOpen] = useState(false);
  const [changingAddress, setChangingAddress] = useState(false);
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const checkoutRef = useRef<any>(null);
  const stripeContainerRef = useRef<HTMLDivElement>(null);
  const cartListRef = useRef<HTMLDivElement>(null);

  // Derive persisted phone & consent from Clerk publicMetadata (cross-device)
  const clerkPhone = (user?.publicMetadata?.phone as string) ?? "";
  const clerkConsent = (user?.publicMetadata?.whatsappConsent as boolean) ?? false;
  const hasPhoneAndConsent = clerkPhone.length === 10 && clerkConsent;

  // Helper: save phone + consent to Clerk publicMetadata AND localStorage
  const savePhoneToClerk = async (phone: string, consent: boolean) => {
    const digits = phone.replace(/\D/g, "").slice(-10);
    // Optimistic localStorage fallback
    localStorage.setItem("customerPhone", digits);
    try {
      await fetch("/api/user/save-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits, whatsappConsent: consent }),
      });
    } catch (e) {
      console.warn("[savePhoneToClerk] Could not persist to Clerk:", e);
    }
  };

  // Cargar Stripe y montar Checkout embebido en la misma página
  useEffect(() => {
    if (!clientSecret) return;

    let active = true;

    const loadStripeCheckout = async () => {
      // 1. Asegurar que el script de Stripe esté cargado
      if (!(window as any).Stripe) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://js.stripe.com/v3/";
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("Error al cargar Stripe.js"));
          document.head.appendChild(script);
        });
      }

      if (!active) return;

      try {
        const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
        if (!publishableKey) {
          console.error("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY no está configurada");
          return;
        }
        
        const stripe = (window as any).Stripe(publishableKey);
        
        // Desmontar si ya existía uno previo
        if (checkoutRef.current) {
          checkoutRef.current.destroy();
          checkoutRef.current = null;
        }

        const checkout = await stripe.initEmbeddedCheckout({
          clientSecret,
        });

        if (!active) {
          checkout.destroy();
          return;
        }

        // Wait for container to be in the DOM and use it
        let element = stripeContainerRef.current;
        if (!element) {
          element = document.getElementById("stripe-checkout-container") as HTMLDivElement;
        }

        if (!element) {
          console.error("No se encontró el contenedor (#stripe-checkout-container) para montar el Checkout de Stripe");
          return;
        }

        checkout.mount(element);
        checkoutRef.current = checkout;
      } catch (err) {
        console.error("Error al inicializar Checkout embebido:", err);
      }
    };

    loadStripeCheckout();

    return () => {
      active = false;
      if (checkoutRef.current) {
        checkoutRef.current.destroy();
        checkoutRef.current = null;
      }
    };
  }, [clientSecret]);

  useEffect(() => {
    // Mandados vive en su propia "app" (ruta /mandado/basket con su layout y
    // header propios). Los enlaces antiguos /basket?service=mandado se
    // redirigen para no romperse.
    const mandadoRequested = new URLSearchParams(window.location.search).get("service") === "mandado";
    if (mandadoRequested) {
      router.replace("/mandado/basket");
      return;
    }
    setIsClient(true);

    // Verificar si hay una tienda guardada. Solo se usa como referencia para
    // los datos de la sucursal: la dirección de entrega NO se hereda entre
    // pedidos, porque cada carrito nuevo debe elegir a dónde se envía.
    const checkStoreSaved = () => {
      const savedStore = localStorage.getItem('clickCollectStore');
      if (savedStore) {
        try {
          const storeData = JSON.parse(savedStore);
          setHasStoreSaved(true);
          setSavedStoreInfo(storeData);
        } catch {
          localStorage.removeItem('clickCollectStore');
        }
      } else {
        setHasStoreSaved(false);
        setSavedStoreInfo(null);
      }
    };
    
    checkStoreSaved();
    
    // Precargar teléfono guardado: Clerk tiene prioridad, localStorage como fallback
    const savedPhone = localStorage.getItem("customerPhone");
    const initialPhone = savedPhone || "";
    if (initialPhone) {
      setCardPhone(initialPhone);
      setCashOnDeliveryPhone(initialPhone);
      setPickupPhone(initialPhone);
    }

    // Escuchar cuando se seleccione una tienda
    const handleStoreSelected = () => {
      checkStoreSaved();
    };
    const handleAddressChanged = (event: Event) => {
      const address = normalizeCustomerAddress((event as CustomEvent).detail);
      if (address) setCustomerAddress(address);
    };
    
    window.addEventListener('storeSelected', handleStoreSelected);
    window.addEventListener('customerAddressChanged', handleAddressChanged);
    
    return () => {
      window.removeEventListener('storeSelected', handleStoreSelected);
      window.removeEventListener('customerAddressChanged', handleAddressChanged);
    };
  }, [user?.id]);

  // Obtener el ID de la tienda de los productos en el carrito (si aplica)

  const cartStoreId = (groupedItems[0]?.product?.affiliateStore as any)?._ref || (groupedItems[0]?.product?.affiliateStore as any)?._id;
  const closeCustomizationSidebar = useCallback(() => setCustomizingProduct(null), []);
  const openProductInStore = (product: Product) => {
    const slug = product.slug?.current;
    if (!slug) return;
    const storeId = getBasketProductStoreId(product) || cartStoreId;
    if (storeId) {
      router.push(`/store/${encodeURIComponent(storeId)}?product=${encodeURIComponent(slug)}`);
      return;
    }
    router.push(`/product/${encodeURIComponent(slug)}`);
  };
  const platformServiceFee = storeServiceTypes?.commercial?.serviceFee ?? PLATFORM_SERVICE_FEE_MXN;
  const onlinePaymentsEnabled = storeServiceTypes?.commercial?.onlinePaymentsEnabled !== false;
  useEffect(() => {
    // La entrega arranca en blanco en cada pedido: ni dirección, ni sucursal,
    // ni costo heredados del checkout anterior. El paso 2 ofrece la libreta de
    // direcciones para elegir una (o confirmar una nueva).
    const saved = localStorage.getItem('clickCollectStore');
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved);
      if (parsed.storeId && cartStoreId && parsed.storeId !== cartStoreId) return;
      setHasStoreSaved(true);
      setSavedStoreInfo(parsed);
    } catch (e) {
      // ignore
    }
  }, [cartStoreId]);

  useEffect(() => {
    if (!cartStoreId) {
      setStoreServiceTypes(null);
      return;
    }

    let active = true;
    fetchStoreServiceTypes(cartStoreId).then((storeConfig) => {
      if (active) setStoreServiceTypes(toStoreServiceTypes(storeConfig));
    });
    return () => {
      active = false;
    };
  }, [cartStoreId]);

  // Vuelve a consultar la disponibilidad de repartidores: el usuario puede
  // revisar si ya hay alguno sin recargar la página.
  const refreshStoreAvailability = useCallback(async () => {
    if (!cartStoreId || refreshingAvailability) return;
    setRefreshingAvailability(true);
    try {
      const storeConfig = await fetchStoreServiceTypes(cartStoreId);
      setStoreServiceTypes(toStoreServiceTypes(storeConfig));
    } finally {
      setRefreshingAvailability(false);
    }
  }, [cartStoreId, refreshingAvailability]);

  useEffect(() => {
    if (!storeServiceTypes) return;
    const deliverySupported =
      storeServiceTypes.delivery === true &&
      storeServiceTypes.deliveryAvailability?.available !== false;
    const pickupSupported = storeServiceTypes.pickup === true;

    if (serviceType === "delivery" && !deliverySupported) {
      setServiceType(pickupSupported ? "pickup" : null);
    } else if (serviceType === "pickup" && !pickupSupported) {
      setServiceType(deliverySupported ? "delivery" : null);
    } else if (!serviceType && deliverySupported !== pickupSupported) {
      setServiceType(deliverySupported ? "delivery" : "pickup");
    }
  }, [serviceType, storeServiceTypes]);

  const checkoutDraftKey =
    user?.id && cartStoreId ? checkoutDraftStorageKey(user.id, cartStoreId) : null;

  useEffect(() => {
    if (!checkoutDraftKey) return;
    setHydratedDraftKey(null);
    setServiceType(null);
    setDeliveryNotes("");
    setFulfillmentSelection(null);

    try {
      const saved = localStorage.getItem(checkoutDraftKey);
      if (saved) {
        const draft = JSON.parse(saved) as Partial<CheckoutDraft>;
        const isCurrent =
          draft.version === 1 &&
          typeof draft.updatedAt === "number" &&
          Date.now() - draft.updatedAt <= CHECKOUT_DRAFT_TTL_MS;
        if (!isCurrent) {
          localStorage.removeItem(checkoutDraftKey);
        } else {
          if (draft.serviceType === "delivery" || draft.serviceType === "pickup") {
            setServiceType(draft.serviceType);
          }
          if (typeof draft.deliveryNotes === "string") {
            setDeliveryNotes(draft.deliveryNotes.slice(0, 500));
          }

          const selection = draft.fulfillmentSelection;
          if (selection?.timing === "asap") {
            setFulfillmentSelection({ timing: "asap" });
          } else if (
            selection?.timing === "scheduled" &&
            typeof selection.scheduledSlot?.startAt === "string" &&
            typeof selection.scheduledSlot?.endAt === "string"
          ) {
            setFulfillmentSelection(selection as FulfillmentSelection);
          }
        }
      }
    } catch {
      localStorage.removeItem(checkoutDraftKey);
    } finally {
      setHydratedDraftKey(checkoutDraftKey);
    }
  }, [checkoutDraftKey]);

  useEffect(() => {
    if (!checkoutDraftKey || hydratedDraftKey !== checkoutDraftKey) return;
    const draft: CheckoutDraft = {
      version: 1,
      updatedAt: Date.now(),
      serviceType,
      deliveryNotes,
      fulfillmentSelection,
    };
    try {
      localStorage.setItem(checkoutDraftKey, JSON.stringify(draft));
    } catch {
      // El checkout sigue funcionando aunque el navegador bloquee almacenamiento local.
    }
  }, [checkoutDraftKey, deliveryNotes, fulfillmentSelection, hydratedDraftKey, serviceType]);

  const clearCheckoutDraft = () => {
    try {
      if (checkoutDraftKey) localStorage.removeItem(checkoutDraftKey);
    } catch {}
  };

  useEffect(() => {
    if (serviceType !== 'pickup') return;

    if (!cartStoreId) {
      setSelectedStore(null);
      return;
    }

    let isCancelled = false;

    const hydratePickupStore = async () => {
      setIsPickupStoreLoading(true);
      setPickupStoreError(null);

      try {
        const response = await fetch(`/api/nearest-store?filterStoreId=${cartStoreId}`);
        const result = await response.json();
        const store = result?.data?.stores?.[0];

        if (!store || isCancelled) throw new Error("No se pudo cargar la sucursal");

        const storeConfig = await fetchStoreServiceTypes(cartStoreId);
        const normalizedStore = {
          ...store,
          serviceTypes: storeConfig?.serviceTypes || store.serviceTypes,
          isOpen: storeConfig?.isOpen ?? store.isOpen ?? true,
          manualOperationalStatus:
            storeConfig?.manualOperationalStatus ?? store.manualOperationalStatus ?? "auto",
          highDemandMode:
            storeConfig?.highDemandMode ?? store.highDemandMode ?? store.serviceTypes?.onDemand ?? false,
        };

        const storeAddress = [normalizedStore.address?.street, normalizedStore.address?.city, normalizedStore.address?.state]
          .filter(Boolean)
          .join(', ');
        const pickupTiming = getServiceTiming(normalizedStore);

        const pickupSelection = {
          store: normalizedStore,
          summary: {
            storeName: cleanDisplayText(normalizedStore.name, 'Sucursal asignada'),
            address: cleanDisplayText(storeAddress, 'Direccion no disponible'),
            phone: cleanDisplayText(normalizedStore.contact?.phone, 'Telefono no disponible'),
            estimatedDelivery: pickupTiming.label,
          },
          storeId: normalizedStore._id,
          storeName: cleanDisplayText(normalizedStore.name, 'Sucursal asignada'),
          storeAddress: cleanDisplayText(storeAddress),
          storePhone: cleanDisplayText(normalizedStore.contact?.phone),
          estimatedDelivery: pickupTiming.label,
          serviceTypes: normalizedStore.serviceTypes,
          isOpen: normalizedStore.isOpen,
          manualOperationalStatus: normalizedStore.manualOperationalStatus,
          highDemandMode: normalizedStore.highDemandMode,
        };

        setSelectedStore(pickupSelection);
        setShippingCost(0);

        localStorage.setItem('clickCollectStore', JSON.stringify({
          deliveryMethod: 'pickup',
          storeId: pickupSelection.storeId,
          storeName: pickupSelection.storeName,
          storeAddress: pickupSelection.storeAddress,
          storePhone: pickupSelection.storePhone,
          estimatedDelivery: pickupSelection.estimatedDelivery,
          serviceTypes: pickupSelection.serviceTypes,
          isOpen: pickupSelection.isOpen,
          manualOperationalStatus: pickupSelection.manualOperationalStatus,
          highDemandMode: pickupSelection.highDemandMode,
          shippingCost: 0,
        }));
      } catch (error) {
        console.error('Error loading pickup store details:', error);

        const fallbackStore = groupedItems[0]?.product?.affiliateStore as any;
        if (!fallbackStore || isCancelled) {
          if (!isCancelled) {
            setPickupStoreError("No pudimos cargar tu sucursal de retiro. Intenta de nuevo.");
          }
          return;
        }
        const storeConfig = await fetchStoreServiceTypes(cartStoreId);
        const normalizedFallbackStore = {
          ...fallbackStore,
          serviceTypes: storeConfig?.serviceTypes || fallbackStore.serviceTypes,
          isOpen: storeConfig?.isOpen ?? fallbackStore.isOpen ?? true,
          manualOperationalStatus:
            storeConfig?.manualOperationalStatus ?? fallbackStore.manualOperationalStatus ?? "auto",
          highDemandMode:
            storeConfig?.highDemandMode ?? fallbackStore.highDemandMode ?? fallbackStore.serviceTypes?.onDemand ?? false,
        };
        const fallbackTiming = getServiceTiming(normalizedFallbackStore);

        setSelectedStore({
          store: normalizedFallbackStore,
          summary: {
            storeName: cleanDisplayText(normalizedFallbackStore.name, 'Sucursal asignada'),
            address: cleanDisplayText(savedStoreInfo?.storeAddress, 'Direccion disponible al confirmar'),
            phone: cleanDisplayText(savedStoreInfo?.storePhone, 'Telefono no disponible'),
            estimatedDelivery: fallbackTiming.label,
          },
          storeId: normalizedFallbackStore._id || cartStoreId,
          storeName: cleanDisplayText(normalizedFallbackStore.name, 'Sucursal asignada'),
          storeAddress: cleanDisplayText(savedStoreInfo?.storeAddress),
          storePhone: cleanDisplayText(savedStoreInfo?.storePhone),
          estimatedDelivery: fallbackTiming.label,
          serviceTypes: normalizedFallbackStore.serviceTypes,
          isOpen: normalizedFallbackStore.isOpen,
          manualOperationalStatus: normalizedFallbackStore.manualOperationalStatus,
          highDemandMode: normalizedFallbackStore.highDemandMode,
        });
        setShippingCost(0);
        setPickupStoreError(null);
      } finally {
        if (!isCancelled) {
          setIsPickupStoreLoading(false);
        }
      }
    };

    hydratePickupStore();

    return () => {
      isCancelled = true;
    };
  }, [serviceType, cartStoreId, groupedItems, savedStoreInfo, pickupReloadToken]);

  // La programación de horarios está oculta por ahora: todo pedido va "lo antes
  // posible". Se fuerza al elegir servicio/tienda, de modo que también se
  // descarta un horario que viniera en el borrador guardado.
  useEffect(() => {
    if (!serviceType || !selectedStore) return;
    setFulfillmentSelection((current) =>
      current?.timing === "asap" ? current : { timing: "asap" }
    );
  }, [serviceType, selectedStore]);

  // La barra de servicio es fija en móvil. Solo necesita un colchón inferior
  // cuando el final de la lista queda dentro de su zona; si el carrito cabe
  // en pantalla, no se agrega espacio ni aparece scroll innecesario.
  useEffect(() => {
    if (!isClient || step !== 1) return;

    const update = () => {
      const list = cartListRef.current;
      if (!list) return;
      const target = (list.lastElementChild as HTMLElement | null) ?? list;
      const listBottom = target.getBoundingClientRect().bottom + window.scrollY;
      setNeedsCartBarSpace(listBottom > window.innerHeight - 260);
    };

    update();
    window.addEventListener("resize", update);
    const timer = window.setTimeout(update, 200);

    return () => {
      window.removeEventListener("resize", update);
      window.clearTimeout(timer);
    };
  }, [isClient, step, groupedItems]);

  // La vista del paso abierto se cierra sola a los 4 s o al tocar fuera de los pasos.
  useEffect(() => {
    if (stepPreview === null) return;

    const timeout = window.setTimeout(() => setStepPreview(null), 4000);
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (stepsRef.current && !stepsRef.current.contains(event.target as Node)) {
        setStepPreview(null);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);

    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("pointerdown", closeOnOutsidePress);
    };
  }, [stepPreview]);

  if (!isClient) {
    return <Loader />;
  }

  if (groupedItems.length === 0) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 pb-8 pt-4 sm:pt-6">
        <div className="container mx-auto flex min-h-[60vh] max-w-7xl items-center justify-center">
          <div className="w-full max-w-lg border-2 border-gray-200 bg-white p-8 text-center">
            <Store className="mx-auto h-12 w-12 text-gray-300" />
            <h1 className="mt-4 text-xl font-black text-[#09193B]">Tu carrito está vacío</h1>
            <p className="mt-2 text-sm text-gray-500">Agrega productos para comenzar tu compra</p>
            <button
              onClick={() => router.push('/')}
              className="mt-6 bg-[#eb1902] px-5 py-3 font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
            >
              Ir a comprar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCardPhoneStart = () => {
    setCardPhoneError("");
    setShowCardPhoneForm(true);
    setEditingPhone(false);
  };

  const handleCheckout = async (overridePhone?: string) => {
    if (!isSignedIn) return;

    if (!fulfillmentSelection) {
      setCardPhoneError("Elige lo antes posible o un horario programado.");
      return;
    }

    // Determine the phone to use: override > form input > saved Clerk phone
    const phoneToUse = overridePhone ?? (hasPhoneAndConsent && !editingPhone ? clerkPhone : cardPhone);
    const digitsOnly = phoneToUse.replace(/\D/g, "");

    if (digitsOnly.length < 10) {
      // El aviso vive junto al campo: asegúrate de que esté visible.
      setShowCardPhoneForm(true);
      setCardPhoneError("Ingresa un número de teléfono válido de 10 dígitos");
      return;
    }

    // If editing, require explicit consent checkbox
    if (editingPhone && !cardWhatsappConsent) {
      setCardPhoneError("Debes aceptar recibir notificaciones por WhatsApp para continuar");
      return;
    }

    setIsLoading(true);
    setCardError("");

    try {
      const subtotal = useBasketStore.getState().getTotalPrice();
      const totalAmount = calculateOrderTotal({ productsSubtotal: subtotal, shippingFee: serviceType === 'delivery' ? (shippingCost ?? 0) : 0, platformServiceFee });
      if (totalAmount < 10) {
        setCardError("El monto total mínimo para pagar con tarjeta es de $10.00 MXN. Por favor agrega más productos o selecciona un método de pago en efectivo.");
        setIsLoading(false);
        return;
      }

      // Build base metadata
      const metadata: Metadata = {
        orderNumber: crypto.randomUUID(),
        customerName: user?.fullName ?? "Unknown",
        customerEmail: user?.emailAddresses[0].emailAddress ?? "Unknown",
        clerkUserId: user!.id,
        phone: `52${digitsOnly.slice(-10)}`,
        whatsappConsent: "true",
        deliveryNotes: deliveryNotes.trim() || undefined,
        legalAccepted: true,
        fulfillmentTiming: fulfillmentSelection.timing,
        scheduledSlot:
          fulfillmentSelection.timing === "scheduled"
            ? fulfillmentSelection.scheduledSlot
            : undefined,
      };

      // Add delivery/pickup info if available
      if (serviceType === 'delivery' && selectedStore) {
        metadata.deliveryMethod = 'home_delivery';
        metadata.pickupStoreId = selectedStore.store?._id || selectedStore._id || selectedStore.storeId;
        metadata.pickupStoreName = selectedStore.store?.name || selectedStore.name || selectedStore.storeName;
        metadata.shippingCost = shippingCost ?? undefined;
        if (customerAddress) {
          metadata.shippingAddress = {
            line1: customerAddress.street || customerAddress.line1 || "",
            line2: customerAddress.line2 || "",
            city: customerAddress.city || "",
            state: customerAddress.state || "",
            postal_code: customerAddress.postalCode || customerAddress.postal_code || "",
            country: customerAddress.country || "MX",
            latitude: customerAddress.latitude,
            longitude: customerAddress.longitude,
          };
          metadata.customerAddress = typeof customerAddress === 'string'
            ? customerAddress
            : `${customerAddress.street || ''}, ${customerAddress.postalCode || ''} ${customerAddress.city || ''}, ${customerAddress.state || ''}`;
        }
      } else if (serviceType === 'pickup' && selectedStore) {
        metadata.deliveryMethod = 'click_collect';
        metadata.pickupStoreId = selectedStore.store?._id || selectedStore._id || selectedStore.storeId;
        metadata.pickupStoreName = selectedStore.store?.name || selectedStore.name || selectedStore.storeName;
        metadata.shippingCost = 0;
      }

      const response = await fetch("/api/checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: groupedItems, metadata }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        console.error("Error en /api/checkout-session", data);
        if (data?.code === "DELIVERY_SLOT_UNAVAILABLE") {
          setFulfillmentSelection(null);
        }
        const backendError = data?.details?.message || data?.error || "Error al crear la sesión de checkout";
        throw new Error(backendError);
      }

      if (data?.clientSecret) {
        // Persist phone + consent to Clerk (cross-device) & localStorage (offline fallback)
        await savePhoneToClerk(digitsOnly, true);
        setEditingPhone(false);
        setShowCardPhoneForm(false);
        setClientSecret(data.clientSecret);
      } else {
        throw new Error("No se recibió clientSecret de checkout");
      }
    } catch (error: any) {
      console.error("Error al crear la sesión de checkout", error);
      setCardError(error?.message || "Error al crear la sesión de checkout. Inténtalo de nuevo.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCashOnDeliveryStart = (forceEdit = false) => {
    setCodError("");
    setCodPhoneError("");
    setCashOnDeliveryPhone((prev) => prev || clerkPhone || user?.primaryPhoneNumber?.phoneNumber || "");
    setShowCodPhoneForm(forceEdit || !hasPhoneAndConsent);
  };

  const handleCashOnDeliverySubmit = async () => {
    if (!isSignedIn || !user) {
      setCodError("Debes iniciar sesión para continuar");
      return;
    }

    if (groupedItems.length === 0) {
      setCodError("Tu carrito está vacío");
      return;
    }

    if (serviceType !== 'delivery') {
      setCodError("Este flujo solo aplica para entrega a domicilio");
      return;
    }

    if (!selectedStore) {
      setCodError("Selecciona una tienda antes de confirmar");
      return;
    }

    if (!fulfillmentSelection) {
      setCodError("Elige lo antes posible o un horario programado.");
      return;
    }

    if (!customerAddress) {
      setCodError("Selecciona tu dirección antes de confirmar");
      return;
    }

    if (shippingCost === null) {
      setCodError("Falta calcular el costo de envío");
      return;
    }

    const resolvedCodPhone = showCodPhoneForm ? cashOnDeliveryPhone.trim() : (clerkPhone || cashOnDeliveryPhone).trim();

    if (!resolvedCodPhone) {
      setCodPhoneError("Ingresa tu número de teléfono");
      return;
    }

    setIsLoading(true);
    setCodError("");

    try {
      const timestamp = new Date().getTime();
      const randomStr = Math.random().toString(36).substring(2, 7).toUpperCase();
      const orderNumber = `COD-${timestamp}-${randomStr}`;

      const payloadItems = groupedItems.map((item) => ({
        product: {
          _id: item.product._id,
          name: item.product.name,
          price: item.product.price,
          optionGroups: item.product.optionGroups,
        },
        quantity: item.quantity,
        customizations: item.customizations ?? {},
        notes: item.notes,
        allergies: item.allergies,
        customPrice: item.customPrice ?? item.product.price,
      }));

      const selectedStoreId = selectedStore.store?._id || selectedStore._id || selectedStore.storeId;
      const selectedStoreName = selectedStore.store?.name || selectedStore.name || selectedStore.storeName || savedStoreInfo?.storeName || "Tienda afiliada";
      const selectedStoreAddress = selectedStore.store?.address?.street || selectedStore.address || selectedStore.storeAddress || savedStoreInfo?.storeAddress || "";
      const selectedStorePhone = selectedStore.summary?.phone || selectedStore.storePhone || savedStoreInfo?.storePhone || "";
      const estimatedDelivery = selectedStore.summary?.estimatedDelivery || selectedStore.estimatedDelivery || savedStoreInfo?.estimatedDelivery || "";

      const normalizedAddress = {
        line1: customerAddress.street || customerAddress.line1 || "",
        line2: customerAddress.line2 || "",
        city: customerAddress.city || "",
        state: customerAddress.state || "",
        postal_code: customerAddress.postalCode || customerAddress.postal_code || "",
        country: customerAddress.country || "MX",
        latitude: customerAddress.latitude,
        longitude: customerAddress.longitude,
      };

      const response = await fetch("/api/create-cod-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: payloadItems,
          metadata: {
            orderNumber,
            customerName: user.fullName || user.firstName || "Cliente",
            customerEmail: user.emailAddresses[0]?.emailAddress || "",
            clerkUserId: user.id,
            phone: resolvedCodPhone,
            shippingAddress: normalizedAddress,
            deliveryNotes: deliveryNotes.trim() || undefined,
            legalAccepted: true,
            fulfillmentTiming: fulfillmentSelection.timing,
            scheduledSlot:
              fulfillmentSelection.timing === "scheduled"
                ? fulfillmentSelection.scheduledSlot
                : undefined,
            storeInfo: {
              storeId: selectedStoreId,
              storeName: selectedStoreName,
              storeAddress: selectedStoreAddress,
              storePhone: selectedStorePhone,
              deliveryMethod: "delivery",
              estimatedDelivery,
            },
          },
          shippingCost,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (result.code === "DELIVERY_SLOT_UNAVAILABLE") {
          setFulfillmentSelection(null);
        }
        throw new Error(result.error || "No se pudo procesar la orden.");
      }

      // Persist phone to Clerk for cross-device use
      await savePhoneToClerk(resolvedCodPhone, true);
      clearCheckoutDraft();
      clearBasket();
      window.location.href = `/success-cod?orderNumber=${orderNumber}`;
    } catch (error: any) {
      console.error("Error creating inline COD order:", error);
      setCodError(error.message || "No se pudo procesar la orden.");
    } finally {
      setIsLoading(false);
    }
  };

  const handlePickupStart = (forceEdit = false) => {
    setPickupError("");
    setPickupPhoneError("");
    setPickupPhone((prev) => prev || clerkPhone || user?.primaryPhoneNumber?.phoneNumber || "");
    setShowPickupPhoneForm(forceEdit || !hasPhoneAndConsent);
  };

  const handlePickupPayment = async () => {
    if (!isSignedIn || !user) {
      setPickupError("Debes iniciar sesión para continuar");
      return;
    }

    if (groupedItems.length === 0) {
      setPickupError("Tu carrito está vacío");
      return;
    }

    if (serviceType !== 'pickup') {
      setPickupError("Este flujo solo aplica para retiro en local");
      return;
    }

    if (!selectedStore) {
      setPickupError("Selecciona una tienda antes de confirmar");
      return;
    }

    if (!fulfillmentSelection) {
      setPickupError("Elige lo antes posible o un horario programado.");
      return;
    }

    const resolvedPickupPhone = hasPhoneAndConsent && !showPickupPhoneForm ? clerkPhone : pickupPhone.trim();
    if (!resolvedPickupPhone) {
      setPickupPhoneError("Ingresa tu número de teléfono");
      return;
    }

    setIsLoading(true);
    setPickupError("");

    try {
      const timestamp = new Date().getTime();
      const randomStr = Math.random().toString(36).substring(2, 7).toUpperCase();
      const orderNumber = `PICKUP-${timestamp}-${randomStr}`;

      const payloadItems = groupedItems.map((item) => ({
        product: {
          _id: item.product._id,
          name: item.product.name,
          price: item.product.price,
          optionGroups: item.product.optionGroups,
        },
        quantity: item.quantity,
        customizations: item.customizations ?? {},
        notes: item.notes,
        allergies: item.allergies,
        customPrice: item.customPrice ?? item.product.price,
      }));

      const selectedStoreId = selectedStore.store?._id || selectedStore._id || selectedStore.storeId;
      const selectedStoreName = selectedStore.store?.name || selectedStore.name || selectedStore.storeName || savedStoreInfo?.storeName || "Tienda afiliada";
      const selectedStoreAddress = selectedStore.store?.address?.street || selectedStore.address || selectedStore.storeAddress || savedStoreInfo?.storeAddress || "";
      const selectedStorePhone = selectedStore.summary?.phone || selectedStore.storePhone || savedStoreInfo?.storePhone || "";
      const estimatedDelivery = selectedStore.summary?.estimatedDelivery || selectedStore.estimatedDelivery || savedStoreInfo?.estimatedDelivery || "";

      const response = await fetch("/api/create-click-collect-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber,
          customerName: user.fullName || user.firstName || "Cliente",
          customerEmail: user.emailAddresses[0]?.emailAddress || "",
          clerkUserId: user.id,
          phone: resolvedPickupPhone,
          storeId: selectedStoreId,
          storeName: selectedStoreName,
          storeAddress: selectedStoreAddress,
          storePhone: selectedStorePhone,
          estimatedDelivery,
          items: payloadItems,
          total: calculateOrderTotal({ productsSubtotal: useBasketStore.getState().getTotalPrice(), platformServiceFee }),
          paymentMethod: "cash_on_pickup",
          legalAccepted: true,
          fulfillmentTiming: fulfillmentSelection.timing,
          scheduledSlot:
            fulfillmentSelection.timing === "scheduled"
              ? fulfillmentSelection.scheduledSlot
              : undefined,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (result.code === "DELIVERY_SLOT_UNAVAILABLE") {
          setFulfillmentSelection(null);
        }
        throw new Error(result.error || "No se pudo procesar la orden.");
      }

      // Persist phone to Clerk for cross-device use
      await savePhoneToClerk(resolvedPickupPhone, true);
      clearCheckoutDraft();
      clearBasket();
      window.location.href = `/success-click-collect?orderNumber=${orderNumber}`;
    } catch (error: any) {
      console.error("Error creating pickup order:", error);
      setPickupError(error.message || "No se pudo procesar la orden.");
    } finally {
      setIsLoading(false);
    }
  };

  const selectedStoreTiming = selectedStore ? getServiceTiming(selectedStore) : null;
  const selectedStoreSource = selectedStore?.store ?? selectedStore;
  const selectedStoreState = selectedStore ? getStoreOperationalStateLegacy({
    ...selectedStoreSource,
    isOpen: storeServiceTypes?.isOpen ?? selectedStoreSource.isOpen,
    manualOperationalStatus:
      storeServiceTypes?.manualOperationalStatus ?? selectedStoreSource.manualOperationalStatus,
    highDemandMode: storeServiceTypes?.highDemandMode ?? selectedStoreSource.highDemandMode,
    operatingHours: storeServiceTypes?.operatingHours ?? selectedStoreSource.operatingHours,
  }) : null;
  const isSelectedStoreClosed = Boolean(selectedStore && selectedStoreState && !selectedStoreState.effectiveIsOpen);
  const deliveryConfigured = storeServiceTypes?.delivery === true;
  const deliverySupported =
    deliveryConfigured &&
    storeServiceTypes.deliveryAvailability?.available !== false;
  const pickupSupported = storeServiceTypes?.pickup === true;

  // ── Cambiar dirección de entrega desde la tarjeta “Entrega en” ──
  // Usa la libreta compartida (AddressSelector) y recalcula cobertura y tarifa
  // con las mismas APIs que el resto del flujo (/api/delivery-pricing/quote y
  // /api/nearest-store). La tienda se actualiza cuando corresponde.
  const applySelectedAddress = async (selected: StoredCustomerAddress) => {
    setAddressDialogOpen(false);
    setChangingAddress(true);
    setCardError("");
    setCodError("");
    setPickupError("");
    try {
      const hasCoords =
        typeof selected.latitude === "number" &&
        typeof selected.longitude === "number";
      const point = hasCoords
        ? { latitude: selected.latitude, longitude: selected.longitude }
        : null;
      const address = {
        street: selected.street || selected.formattedAddress,
        city: selected.city || "",
        state: selected.state || "",
        country: selected.country || "México",
        postalCode: selected.postalCode || "",
        latitude: point?.latitude,
        longitude: point?.longitude,
      };

      setCustomerAddress(address);
      if (user?.id) {
        try {
          localStorage.setItem(customerAddressStorageKey(user.id), JSON.stringify(selected));
        } catch {}
      }
      window.dispatchEvent(new CustomEvent("customerAddressChanged", { detail: selected }));

      if (!point) {
        // Sin coordenadas: el usuario confirma el punto exacto en el mapa
        // (mismo camino que una dirección nueva).
        setSelectedStore(null);
        setShippingCost(null);
        setClientSecret(null);
        setFulfillmentSelection(null);
        return;
      }

      const [quoteResponse, storesResponse] = await Promise.all([
        fetch("/api/delivery-pricing/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: point.latitude,
            longitude: point.longitude,
            storeId: cartStoreId,
            orderDate: new Date().toISOString(),
          }),
        }),
        fetch("/api/nearest-store", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: point.latitude,
            longitude: point.longitude,
            filterStoreId: cartStoreId,
          }),
        }),
      ]);

      const quoteData = await quoteResponse.json();
      const storeData = await storesResponse.json();
      const quote = quoteData?.quote;
      const store = storeData?.data?.stores?.[0];

      if (!quote?.allowed || quote.finalPrice == null) {
        setShippingCost(null);
        setSelectedStore(null);
        setClientSecret(null);
        setFulfillmentSelection(null);
        setCardError(
          quote?.reason || "Esta ubicación está fuera de nuestras zonas de entrega."
        );
        return;
      }

      setShippingCost(quote.finalPrice);
      if (store) {
        setSelectedStore(store);
        const timing = getServiceTiming(store);
        try {
          localStorage.setItem(
            "clickCollectStore",
            JSON.stringify({
              deliveryMethod: "delivery",
              storeId: store._id || store.storeId,
              storeName: store.name,
              storeAddress: `${store.address?.street}, ${store.address?.city}`,
              storePhone: store.contact?.phone || store.phone || "",
              estimatedDelivery: timing.label,
              customerAddress: address,
              shippingCost: quote.finalPrice,
              distanceKm: store.distanceKm ?? undefined,
              serviceTypes: store.serviceTypes,
              isOpen: store.isOpen ?? true,
              manualOperationalStatus: store.manualOperationalStatus ?? "auto",
              highDemandMode:
                store.highDemandMode ?? store.serviceTypes?.onDemand ?? false,
            })
          );
        } catch {}
        window.dispatchEvent(new Event("storeSelected"));
      }
      setClientSecret(null);
      setFulfillmentSelection(null);
    } catch {
      setCardError("No pudimos actualizar la dirección. Intenta de nuevo.");
    } finally {
      setChangingAddress(false);
    }
  };

  const totalQuantity = groupedItems.reduce((total, item) => total + item.quantity, 0);
  const productsSubtotal = groupedItems.reduce(
    (total, item) => total + (item.customPrice ?? item.product.price ?? 0) * item.quantity,
    0
  );
  const orderTotal = calculateOrderTotal({
    productsSubtotal,
    shippingFee: serviceType === "delivery" ? (shippingCost ?? 0) : 0,
    platformServiceFee,
  });
  const hasDeliveryDetails = Boolean(customerAddress && selectedStore && shippingCost !== null);
  const deliveryStepReady = serviceType === "delivery" && hasDeliveryDetails && !changingAddress;
  const pickupStepReady = serviceType === "pickup" && Boolean(selectedStore) && !isPickupStoreLoading;
  const stepReady = serviceType === "delivery" ? deliveryStepReady : pickupStepReady;
  // Nunca mostrar el paso 3 sin sus datos: si se pierden (p. ej. al cambiar de
  // dirección), se regresa al paso 2 en lugar de dejar un pago incompleto.
  const currentStep = !serviceType ? 1 : step === 3 && !stepReady ? 2 : step;
  const addressLine = customerAddress
    ? [
        customerAddress.street || customerAddress.formattedAddress,
        customerAddress.city,
        customerAddress.state,
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  const pickupStoreName = selectedStore
    ? cleanDisplayText(
        selectedStore.summary?.storeName || selectedStore.storeName || selectedStore.name,
        "Sucursal asignada"
      )
    : "";
  const pickupStoreAddress = selectedStore
    ? cleanDisplayText(
        selectedStore.summary?.address || selectedStore.storeAddress,
        "Dirección no disponible"
      )
    : "";
  const serviceConfigLoaded = storeServiceTypes !== null;

  const clearCheckoutErrors = () => {
    setCardError("");
    setCodError("");
    setPickupError("");
    setCardPhoneError("");
    setCodPhoneError("");
    setPickupPhoneError("");
  };

  // Elegir servicio desde el carrito. Si el servicio no cambia, conserva el
  // estado del checkout (dirección, sucursal, costo) para poder editar el
  // carrito y volver sin perder lo avanzado.
  const selectService = (next: "delivery" | "pickup") => {
    if (next === "delivery" && serviceConfigLoaded && !deliveryConfigured) {
      void refreshStoreAvailability();
      return;
    }
    if (next === "delivery" && deliveryConfigured && !deliverySupported) {
      void refreshStoreAvailability();
      return;
    }
    if (next === "pickup" && serviceConfigLoaded && !pickupSupported) return;

    if (next !== serviceType) {
      clearCheckoutErrors();
      setServiceType(next);
      setSelectedStore(null);
      setShippingCost(next === "pickup" ? 0 : null);
      setClientSecret(null);
      setFulfillmentSelection(null);
      setMethod(null);
      setShowCardPhoneForm(false);
      setShowCodPhoneForm(false);
      setShowPickupPhoneForm(false);
      setEditingPhone(false);
      setCustomerAddress(
        next === "pickup" && user?.id
          ? parseCustomerAddress(localStorage.getItem(customerAddressStorageKey(user.id)))
          : null
      );
    }
    setStepPreview(null);
    setStep(2);
  };

  const retryPickupStore = () => {
    setPickupStoreError(null);
    setPickupReloadToken((token) => token + 1);
  };

  // Al salir del paso de pago se descarta la sesión embebida de Stripe: el
  // contenedor se desmonta y, al volver a pagar, se monta una sesión nueva
  // (sin tocar el cobro en sí).
  const goToStep = (next: 1 | 2 | 3) => {
    if (next !== 3 && clientSecret) setClientSecret(null);
    setStepPreview(null);
    setStep(next);
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-8 pt-4 sm:pt-6">
      <div className="mx-auto w-full max-w-3xl px-4">
        {/* Encabezado + paso actual. Con el Checkout de Stripe montado sobra:
            Stripe ya muestra su propio resumen. */}
        {!clientSecret && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              Checkout
            </p>
            <h1 className="mt-1 text-2xl font-black text-[#09193B] md:text-3xl">
              {currentStep === 1 ? "Tu carrito" : currentStep === 2 ? "Entrega o retiro" : "Pago"}
            </h1>
          </div>
          <div
            ref={stepsRef}
            className="mt-1 flex min-w-0 flex-1 items-center justify-end gap-2.5"
          >
            {([1, 2, 3] as const).map((item) => {
              const isActive = currentStep === item;
              const isDone = currentStep > item;
              const isOpen = stepPreview === item;
              const toggle = () => {
                if (!isDone) return;
                setStepPreview((previous) => (previous === item ? null : item));
              };
              return (
                <div key={item} className="flex min-w-0 items-center">
                  {isOpen ? (
                    <div className="flex h-10 shrink-0 overflow-hidden">
                      <button
                        type="button"
                        onClick={toggle}
                        aria-expanded="true"
                        aria-label={`Ocultar paso ${item}`}
                        className="relative flex w-10 items-center justify-center bg-[#09193B]"
                      >
                        <span className="absolute inset-0 bg-black/45" />
                        <span className="relative text-sm font-black text-white">{item}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStepPreview(null);
                          goToStep(item);
                        }}
                        aria-label={`Editar paso ${item}`}
                        className="relative flex w-9 items-center justify-center border-l border-white/25 bg-[#EB1902] transition hover:bg-[#c11300]"
                      >
                        <span className="absolute inset-0 bg-black/25" />
                        <Pencil className="relative h-4 w-4 text-white" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={toggle}
                      disabled={!isDone}
                      aria-expanded="false"
                      aria-label={isDone ? `Ver paso ${item}` : `Paso ${item}`}
                      className={`h-10 w-10 shrink-0 text-sm font-black transition ${
                        isActive
                          ? "bg-[#EB1902] text-white"
                          : isDone
                            ? "bg-[#09193B] text-white hover:bg-[#132a5e]"
                            : "cursor-default bg-gray-200 text-gray-400"
                      }`}
                    >
                      {item}
                    </button>
                  )}

                  {/* Artículos o dirección a la derecha del número del paso */}
                  <div
                    className={`grid transition-[grid-template-columns] duration-300 ease-out ${
                      isOpen ? "grid-cols-[1fr]" : "grid-cols-[0fr]"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div
                        className={`flex items-center gap-1.5 pl-2.5 transition-opacity duration-200 ${
                          isOpen ? "opacity-100" : "opacity-0"
                        }`}
                      >
                        {item === 1 ? (
                          groupedItems.map((article, index) => {
                            const image = getCartProductImageUrl(article.product, {
                              width: 72,
                              height: 72,
                            });
                            return (
                              <div
                                key={`${article.product._id}-${index}`}
                                className="relative h-9 w-9 shrink-0 overflow-hidden bg-gray-100"
                                title={article.product.name ?? "Artículo"}
                              >
                                {image && (
                                  <Image
                                    src={image.src}
                                    alt={article.product.name ?? "Artículo"}
                                    width={36}
                                    height={36}
                                    unoptimized={image.unoptimized}
                                    className="h-full w-full object-cover"
                                  />
                                )}
                                <span className="absolute inset-0 bg-black/45" />
                                <span className="absolute inset-0 flex items-center justify-center text-[11px] font-black text-white">
                                  {article.quantity}
                                </span>
                              </div>
                            );
                          })
                        ) : (
                          <span className="max-w-[26vw] truncate text-[11px] font-bold text-[#09193B]">
                            {serviceType === "delivery"
                              ? addressLine || "Dirección"
                              : pickupStoreName || "Sucursal"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        )}

        {/* ── PASO 1 · CARRITO ─────────────────────────────────────────── */}
        {currentStep === 1 && (
          <>
            <div
              ref={cartListRef}
              className={`space-y-3 lg:pb-0 ${needsCartBarSpace ? "pb-60" : "pb-0"}`}
            >
              {groupedItems.map((item, index) => {
                const image = getCartProductImageUrl(item.product, {
                  width: 192,
                  height: 192,
                });
                return (
                <div
                  key={`${item.product._id}-${index}`}
                  className="border-2 border-gray-200 bg-white p-4 transition-colors hover:border-gray-300"
                >
                  <div className="flex gap-4">
                    <div
                      className="h-20 w-20 flex-shrink-0 cursor-pointer overflow-hidden md:h-24 md:w-24"
                      onClick={() => openProductInStore(item.product)}
                    >
                      {image && (
                        <Image
                          src={image.src}
                          alt={item.product.name ?? "Product image"}
                          width={96}
                          height={96}
                          unoptimized={image.unoptimized}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h2
                        className="line-clamp-2 cursor-pointer text-base font-semibold text-gray-900 transition-colors hover:text-[#EB1902] md:text-lg"
                        onClick={() => openProductInStore(item.product)}
                      >
                        {item.product.name}
                      </h2>
                      <p className="mt-1 text-lg font-bold text-gray-900 md:text-xl">
                        ${((item.product.price ?? 0) * item.quantity).toFixed(2)}
                      </p>
                      <p className="text-sm text-gray-500">
                        ${(item.product.price ?? 0).toFixed(2)} c/u
                      </p>
                    </div>

                    <div className="flex flex-col items-end justify-between">
                      <button
                        onClick={() => useBasketStore.getState().removeItem(item.product._id)}
                        className="p-1 text-gray-400 transition-colors hover:text-red-600"
                        aria-label="Eliminar producto"
                      >
                        <X className="h-5 w-5" />
                      </button>

                      <div className="flex items-center border-2 border-gray-200 bg-gray-50">
                        <button
                          onClick={() => {
                            if (item.quantity > 1) {
                              useBasketStore.getState().removeItem(item.product._id);
                            }
                          }}
                          className="px-3 py-2 font-semibold text-gray-700 hover:text-gray-900"
                        >
                          -
                        </button>
                        <span className="min-w-[2rem] px-4 py-2 text-center font-semibold text-gray-900">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => {
                            if (hasProductCustomization(item.product)) {
                              setCustomizingProduct(item.product);
                              return;
                            }
                            useBasketStore.getState().addItem({ product: item.product, quantity: 1 });
                          }}
                          className="px-3 py-2 font-semibold text-gray-700 hover:text-gray-900"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                );
              })}

              {serviceConfigLoaded && !deliveryConfigured && !pickupSupported && (
                <p className="border-2 border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                  Esta tienda no tiene modalidades de servicio activas en este momento.
                </p>
              )}
            </div>

            {/* CTAs de servicio: barra fija inferior, ligeramente elevada del
                borde para no quedar pegada al home indicator. */}
            <div className="basket-checkout-bar fixed inset-x-0 bottom-3 z-40 border-t-2 border-gray-200 bg-white px-4 pb-3 pt-3 lg:static lg:mt-4 lg:border-0 lg:bg-transparent lg:p-0">
              <div className="mx-auto max-w-3xl">
                {isSignedIn ? (
                  <>
                  <div className="grid grid-cols-1 gap-2.5">
                    <button
                      type="button"
                      disabled={serviceConfigLoaded && !deliveryConfigured}
                      aria-busy={refreshingAvailability || undefined}
                      onClick={() => selectService("delivery")}
                      className={`flex items-center justify-center gap-2.5 px-4 py-3.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        deliveryConfigured && !deliverySupported
                          ? "bg-gray-200 text-gray-500 hover:bg-gray-300"
                          : "bg-[#09193B] text-white hover:bg-[#0d2352]"
                      }`}
                    >
                      <MotoIcon className="h-[18px] w-[18px] shrink-0" />
                      <span className="flex flex-col items-start leading-tight">
                        <span className="text-sm font-black uppercase tracking-wide">
                          A domicilio
                        </span>
                        {deliveryConfigured && !deliverySupported && (
                          <span className="flex items-center gap-1 text-[10px] font-semibold normal-case tracking-normal text-gray-600">
                            <RefreshCw
                              className={`h-3 w-3 shrink-0 ${refreshingAvailability ? "animate-spin" : ""}`}
                            />
                            {refreshingAvailability ? "Buscando…" : "Sin repartidores"}
                          </span>
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={serviceConfigLoaded && !pickupSupported}
                      onClick={() => selectService("pickup")}
                      className="flex items-center justify-center gap-2.5 bg-[#EB1902] px-4 py-3.5 text-white transition-colors hover:bg-[#c11300] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Store className="h-[18px] w-[18px] shrink-0" />
                      <span className="text-sm font-black uppercase tracking-wide">
                        Retiro en local
                      </span>
                    </button>
                  </div>
                  </>
                ) : isHydrated ? (
                  <SignInButton mode="modal">
                    <button className="w-full bg-[#EB1902] px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]">
                      Inicia sesión para continuar
                    </button>
                  </SignInButton>
                ) : null}
              </div>
            </div>
          </>
        )}

        {/* ── PASO 2 · ENTREGA O RETIRO ────────────────────────────────── */}
        {currentStep === 2 && serviceType && (
          <div className="space-y-3 pb-24 lg:pb-0">
            {/* Resumen compacto y editable del carrito */}
            <div className="flex items-center justify-between gap-3 border-2 border-[#09193B] bg-white px-4 py-3">
              <p className="min-w-0 truncate text-sm font-bold text-[#09193B]">
                {totalQuantity} {totalQuantity === 1 ? "producto" : "productos"} · $
                {productsSubtotal.toFixed(2)}
              </p>
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="shrink-0 text-xs font-black uppercase tracking-wide text-[#EB1902] underline underline-offset-4"
              >
                Editar carrito
              </button>
            </div>

            {serviceType === "delivery" ? (
              hasDeliveryDetails ? (
                <div className="border-2 border-gray-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#EB1902]" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                          Entrega en
                        </p>
                        <p className="break-words text-sm font-bold text-[#09193B]">
                          {addressLine || "Dirección"}
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          Envío {shippingCost === 0 ? "gratis" : `$${(shippingCost ?? 0).toFixed(2)} MXN`}
                          {selectedStoreTiming?.label ? ` · ${selectedStoreTiming.label}` : ""}
                        </p>
                        {selectedStoreState?.highDemandMode && (
                          <p className="mt-1 text-xs font-medium text-amber-700">
                            Alta demanda activa: tu pedido puede tardar un poco más.
                          </p>
                        )}
                        {isSelectedStoreClosed && (
                          <p className="mt-1 text-xs font-semibold text-red-700">
                            Tienda cerrada: esta sucursal no está aceptando pedidos nuevos.
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddressDialogOpen(true)}
                      disabled={changingAddress}
                      className="shrink-0 border-2 border-gray-200 px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#09193B] transition hover:bg-gray-50 disabled:opacity-50"
                    >
                      {changingAddress ? "Actualizando…" : "Cambiar"}
                    </button>
                  </div>
                </div>
              ) : (
                <ModernDeliveryFlow
                    userId={user!.id}
                    onComplete={(data) => {
                      setAddressDialogOpen(false);

                      setCustomerAddress(data.customerAddress);
                      setSelectedStore(data.selectedStore);
                      setShippingCost(data.shippingCost);
                      setClientSecret(null);

                      const timing = getServiceTiming(data.selectedStore);
                      const payload = {
                        deliveryMethod: "delivery",
                        storeId: data.selectedStore._id,
                        storeName: data.selectedStore.name,
                        storeAddress: `${data.selectedStore.address.street}, ${data.selectedStore.address.city}`,
                        storePhone: data.selectedStore.phone || "",
                        estimatedDelivery: timing.label,
                        customerAddress: data.customerAddress,
                        shippingCost: data.shippingCost,
                        distanceKm: data.distanceKm,
                        serviceTypes: data.selectedStore.serviceTypes,
                        isOpen: data.selectedStore.isOpen ?? true,
                        manualOperationalStatus: data.selectedStore.manualOperationalStatus ?? "auto",
                        highDemandMode:
                          data.selectedStore.highDemandMode ??
                          data.selectedStore.serviceTypes?.onDemand ??
                          false,
                      };

                      localStorage.setItem("clickCollectStore", JSON.stringify(payload));
                      window.dispatchEvent(new Event("storeSelected"));
                    }}
                    filterStoreId={cartStoreId}
                  />
              )
            ) : (
              <div className="border-2 border-gray-200 bg-white p-4">
                {isPickupStoreLoading && !selectedStore ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
                    <Loader2 className="h-7 w-7 animate-spin text-[#EB1902]" />
                    <p className="text-sm font-medium text-gray-700">
                      Cargando sucursal de retiro...
                    </p>
                  </div>
                ) : selectedStore ? (
                  <div className="flex items-start gap-3">
                    <Store className="mt-0.5 h-5 w-5 shrink-0 text-[#EB1902]" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                        Retiro en
                      </p>
                      <p className="text-sm font-bold text-[#09193B]">{pickupStoreName}</p>
                      <p className="mt-1 break-words text-sm text-gray-600">{pickupStoreAddress}</p>
                      {(() => {
                        const phone = cleanDisplayText(
                          selectedStore.summary?.phone || selectedStore.storePhone
                        );
                        return phone ? (
                          <p className="mt-1 text-sm text-gray-600">Teléfono: {phone}</p>
                        ) : null;
                      })()}
                      <p className="mt-1 text-xs text-gray-600">
                        Estará listo aproximadamente en {selectedStoreTiming?.label || "unos minutos"}.
                      </p>
                      {selectedStoreState?.highDemandMode && (
                        <p className="mt-1 text-xs font-medium text-amber-700">
                          Alta demanda activa: puede tardar un poco más.
                        </p>
                      )}
                      {isSelectedStoreClosed && (
                        <p className="mt-1 text-xs font-semibold text-red-700">
                          Tienda cerrada: esta sucursal no está disponible para retiro ahora.
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 text-center">
                    <p className="text-sm font-semibold text-gray-800">
                      {pickupStoreError || "No pudimos cargar tu sucursal de retiro."}
                    </p>
                    <button
                      type="button"
                      onClick={retryPickupStore}
                      className="inline-flex items-center justify-center gap-2 border-2 border-[#09193B] px-4 py-2 text-xs font-black uppercase tracking-wide text-[#09193B] transition hover:bg-gray-50"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Reintentar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Solo aparece cuando ya tenemos ubicación/sucursal confirmada. */}
            {stepReady && (
              <button
                type="button"
                onClick={() => {
                  setStepPreview(null);
                  setStep(3);
                }}
                className="w-full bg-[#EB1902] px-4 py-4 font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
              >
                Continuar al pago
              </button>
            )}
          </div>
        )}

        {/* ── PASO 3 · PAGO ────────────────────────────────────────────── */}
        {currentStep === 3 && stepReady && serviceType && (
          <div className="space-y-3 pb-24 lg:pb-0">
            {/* Sin marco exterior: teléfono, notas y resumen ya son tarjetas
                propias. Un contenedor alrededor solo duplicaba bordes. */}
            <div>
              {clientSecret ? (
                <div className="space-y-3">
                  <div
                    ref={stripeContainerRef}
                    id="stripe-checkout-container"
                    className="min-h-[400px] w-full bg-white"
                  ></div>

                  <button
                    onClick={() => {
                      setClientSecret(null);
                      setShowCardPhoneForm(false);
                    }}
                    className="w-full pt-2 text-center text-sm font-semibold text-[#EB1902] underline hover:text-rose-800"
                  >
                    Cancelar y volver a métodos de pago
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {method === "card" && (
                    <div>
                      {hasPhoneAndConsent && !editingPhone ? (
                        <div className="flex items-center justify-between border-2 border-emerald-200 bg-emerald-50 px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 items-center justify-center bg-emerald-100">
                              <Phone className="h-4 w-4 text-emerald-700" aria-hidden />
                            </div>
                            <div>
                              <p className="text-xs font-medium text-emerald-700">
                                WhatsApp confirmado
                              </p>
                              <p className="text-sm font-bold tracking-wide text-emerald-900">
                                +52 {clerkPhone.slice(0, 3)} {clerkPhone.slice(3, 6)}{" "}
                                {clerkPhone.slice(6)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhone(true);
                              setCardPhone(clerkPhone);
                              setCardWhatsappConsent(false);
                              setCardPhoneError("");
                            }}
                            className="text-xs font-semibold text-emerald-600 underline underline-offset-2 transition-colors hover:text-emerald-800"
                          >
                            Cambiar
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3 border-2 border-gray-200 bg-white p-4">
                          <PhoneHeading>
                            {editingPhone
                              ? "Actualiza tu número de WhatsApp"
                              : "Teléfono de WhatsApp"}
                          </PhoneHeading>

                          <PhoneField
                            value={cardPhone}
                            placeholder="1234567890"
                            onChange={(value) => {
                              setCardPhone(value);
                              if (cardPhoneError) setCardPhoneError("");
                            }}
                            onClear={() => {
                              setCardPhone("");
                              setCardPhoneError("");
                            }}
                            disabled={isLoading}
                          />
                          {cardPhoneError && (
                            <CheckoutError>{cardPhoneError}</CheckoutError>
                          )}

                          <label className="group flex cursor-pointer items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={cardWhatsappConsent}
                              onChange={(e) => {
                                setCardWhatsappConsent(e.target.checked);
                                if (cardPhoneError) setCardPhoneError("");
                              }}
                              className="mt-0.5 h-4 w-4 cursor-pointer accent-[#EB1902]"
                            />
                            <span className="text-xs leading-relaxed text-gray-600 transition-colors group-hover:text-gray-800">
                              Acepto recibir notificaciones de mi pedido por WhatsApp al número
                              indicado
                            </span>
                          </label>

                          {editingPhone && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPhone(false);
                                setCardPhoneError("");
                              }}
                              disabled={isLoading}
                              className="mt-1 w-full rounded-lg border border-gray-200 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50"
                            >
                              Cancelar edición
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {method === "cash" && (
                    <div>
                      {serviceType === "delivery" ? (
                        <>
                          {hasPhoneAndConsent && !showCodPhoneForm ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-gray-200 bg-white px-4 py-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Phone className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                                <div className="min-w-0">
                                  <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                                    WhatsApp
                                  </p>
                                  <p className="text-sm font-bold tracking-wide text-[#09193B]">
                                    +52 {clerkPhone.slice(0, 3)} {clerkPhone.slice(3, 6)}{" "}
                                    {clerkPhone.slice(6)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCodError("");
                                  setCodPhoneError("");
                                  setCashOnDeliveryPhone(clerkPhone);
                                  setShowCodPhoneForm(true);
                                }}
                                className="shrink-0 text-xs font-black uppercase tracking-wide text-[#09193B] underline underline-offset-4 transition-colors hover:text-[#EB1902]"
                              >
                                Cambiar
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-3 border-2 border-gray-200 bg-white p-4">
                              <PhoneHeading>Teléfono de WhatsApp</PhoneHeading>
                              <PhoneField
                                value={cashOnDeliveryPhone}
                                placeholder="4421234567"
                                onChange={(value) => {
                                  setCashOnDeliveryPhone(value);
                                  if (codPhoneError) setCodPhoneError("");
                                }}
                                disabled={isLoading}
                              />
                              {codPhoneError && (
                                <CheckoutError>{codPhoneError}</CheckoutError>
                              )}
                              {showCodPhoneForm && hasPhoneAndConsent && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowCodPhoneForm(false);
                                    setCodError("");
                                  }}
                                  disabled={isLoading}
                                  className="mt-1 w-full rounded-lg border border-gray-200 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50"
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {hasPhoneAndConsent && !showPickupPhoneForm ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-gray-200 bg-white px-4 py-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Phone className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                                <div className="min-w-0">
                                  <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
                                    WhatsApp
                                  </p>
                                  <p className="text-sm font-bold tracking-wide text-[#09193B]">
                                    +52 {clerkPhone.slice(0, 3)} {clerkPhone.slice(3, 6)}{" "}
                                    {clerkPhone.slice(6)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setPickupError("");
                                  setPickupPhoneError("");
                                  setPickupPhone(clerkPhone);
                                  setShowPickupPhoneForm(true);
                                }}
                                className="shrink-0 text-xs font-black uppercase tracking-wide text-[#09193B] underline underline-offset-4 transition-colors hover:text-[#EB1902]"
                              >
                                Cambiar
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-3 border-2 border-gray-200 bg-white p-4">
                              <PhoneHeading>Teléfono de WhatsApp</PhoneHeading>
                              <PhoneField
                                value={pickupPhone}
                                placeholder="4421234567"
                                onChange={(value) => {
                                  setPickupPhone(value);
                                  if (pickupPhoneError) setPickupPhoneError("");
                                }}
                                disabled={isLoading}
                              />
                              {pickupPhoneError && (
                                <CheckoutError>{pickupPhoneError}</CheckoutError>
                              )}
                              {showPickupPhoneForm && hasPhoneAndConsent && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowPickupPhoneForm(false);
                                    setPickupError("");
                                  }}
                                  disabled={isLoading}
                                  className="mt-1 w-full rounded-lg border border-gray-200 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50"
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {serviceType === "delivery" && method && (
                    <label className="mt-2 block border-2 border-gray-200 bg-white p-4">
                      <span className="block text-sm font-semibold text-gray-900">
                        Instrucciones para la entrega (opcional)
                      </span>
                      <span className="mt-1 block text-xs text-gray-500">
                        Privada, condominio, edificio, acceso, referencias o indicaciones para
                        encontrarte.
                      </span>
                      <textarea
                        value={deliveryNotes}
                        onChange={(event) =>
                          setDeliveryNotes(event.target.value.slice(0, 500))
                        }
                        maxLength={500}
                        rows={3}
                        placeholder="Ej. Privada Los Olivos, casa 12. Marcar al llegar; caseta por la entrada norte."
                        className="mt-3 w-full resize-none border-2 border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#09193B]"
                      />
                    </label>
                  )}

                  {/* Desglose único: subtotal, envío (si aplica), tarifa y total */}
                  <div className="mt-2 space-y-1 border-2 border-gray-200 bg-white p-4 text-sm font-semibold">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <span>
                        Subtotal ({totalQuantity}{" "}
                        {totalQuantity === 1 ? "producto" : "productos"})
                      </span>
                      <span>${productsSubtotal.toFixed(2)}</span>
                    </div>
                    {serviceType === "delivery" && (
                      <div className="flex flex-wrap items-center justify-between gap-x-2">
                        <span>Envío</span>
                        <span>
                          {shippingCost === 0
                            ? "Gratis"
                            : `$${(shippingCost ?? 0).toFixed(2)} MXN`}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <span>Tarifa de servicio</span>
                      <span>${platformServiceFee.toFixed(2)} MXN</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 border-t-2 border-gray-200 pt-3">
                      <span className="text-sm font-semibold text-gray-700">Total:</span>
                      <span className="text-2xl font-bold text-[#09193B]">
                        ${orderTotal.toFixed(2).split(".")[0]}
                        <span className="text-sm">.{orderTotal.toFixed(2).split(".")[1]}</span>
                      </span>
                    </div>
                  </div>

                  {method === "card" && cardError && (
                    <CheckoutError>{cardError}</CheckoutError>
                  )}
                  {method === "cash" && serviceType === "delivery" && codError && (
                    <CheckoutError>{codError}</CheckoutError>
                  )}
                  {method === "cash" && serviceType === "pickup" && pickupError && (
                    <CheckoutError>{pickupError}</CheckoutError>
                  )}

                  {method && (
                    <p className="mt-2 text-center text-[10px] leading-4 text-gray-400">
                      Al continuar aceptas los{" "}
                      <Link
                        className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]"
                        href="/legal/terminos-clientes"
                        target="_blank"
                      >
                        Términos y Condiciones
                      </Link>
                      , el{" "}
                      <Link
                        className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]"
                        href="/legal/privacidad"
                        target="_blank"
                      >
                        Aviso de Privacidad
                      </Link>{" "}
                      y la{" "}
                      <Link
                        className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]"
                        href="/legal/cancelaciones-reembolsos"
                        target="_blank"
                      >
                        Política de Cancelaciones
                      </Link>
                      .
                    </p>
                  )}

                </div>
              )}
            </div>

            {/* CTA de pago suspendida: mismos botones que el paso 1. Tocar el
                método cobra directamente. */}
            {!clientSecret && (
              <div className="basket-checkout-bar fixed inset-x-0 bottom-3 z-40 border-t-2 border-gray-200 bg-white px-4 pb-3 pt-3 lg:static lg:mt-2 lg:border-0 lg:bg-transparent lg:p-0">
                <div className="mx-auto grid max-w-3xl grid-cols-1 gap-2.5">
                  {isSelectedStoreClosed ? (
                    <button
                      type="button"
                      disabled
                      className="cursor-not-allowed bg-gray-200 px-4 py-3.5 text-sm font-black uppercase tracking-wide text-gray-500"
                    >
                      Tienda cerrada
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMethod("card");
                          clearCheckoutErrors();
                          if (hasPhoneAndConsent && !editingPhone) {
                            void handleCheckout(clerkPhone);
                          } else {
                            void handleCheckout();
                          }
                        }}
                        disabled={isLoading || !onlinePaymentsEnabled}
                        className="flex items-center justify-center gap-2.5 bg-[#09193B] px-4 py-3.5 text-white transition-colors hover:bg-[#0d2352] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
                      >
                        {isLoading ? (
                          <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin" />
                        ) : (
                          <CreditCard className="h-[18px] w-[18px] shrink-0" />
                        )}
                        <span className="text-sm font-black uppercase tracking-wide">
                          {isLoading
                            ? "Procesando…"
                            : onlinePaymentsEnabled
                              ? "Tarjeta"
                              : "Pago en línea no disponible"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMethod("cash");
                          clearCheckoutErrors();
                          if (serviceType === "delivery") {
                            handleCashOnDeliveryStart();
                            void handleCashOnDeliverySubmit();
                          } else {
                            handlePickupStart();
                            void handlePickupPayment();
                          }
                        }}
                        disabled={isLoading}
                        className="flex items-center justify-center gap-2.5 bg-[#EB1902] px-4 py-3.5 text-white transition-colors hover:bg-[#c11300] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
                      >
                        {isLoading ? (
                          <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin" />
                        ) : (
                          <Banknote className="h-[18px] w-[18px] shrink-0" />
                        )}
                        <span className="text-sm font-black uppercase tracking-wide">
                          {isLoading ? "Procesando…" : "Efectivo"}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {customizingProduct && (
        <ProductSidebar
          product={customizingProduct}
          storeId={getBasketProductStoreId(customizingProduct) || cartStoreId || ""}
          isOpen
          onClose={closeCustomizationSidebar}
        />
      )}

      {/* Selector de dirección (libreta compartida) — única vía de cambio */}
      {user && (
        <Dialog open={addressDialogOpen} onOpenChange={setAddressDialogOpen}>
          <DialogContent className="w-[calc(100vw-1.5rem)] max-w-xl overflow-hidden p-0">
            <DialogHeader className="border-b px-5 py-4">
              <DialogTitle>Selecciona una dirección</DialogTitle>
            </DialogHeader>
            <div className="max-h-[calc(85vh-6rem)] overflow-y-auto px-4 pb-5 pt-4 sm:px-5">
              <AddressSelector
                userId={user.id}
                onSelect={(address) => void applySelectedAddress(address)}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default BasketPage;
