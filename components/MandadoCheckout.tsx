"use client";

import { useAuth, useUser, useClerk } from "@clerk/nextjs";
import { Banknote, CreditCard, Loader2, PackageCheck, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useHydration } from "@/hooks/useHydration";
import type { MandadoDraft } from "@/lib/mandado";
import MandadoDriverAvailability from "./MandadoDriverAvailability";

type PaymentMethod = "card" | "cash";
type CheckoutStep = 1 | 2 | 3;

const STEP_STORAGE_KEY = "mandadoCheckoutStep";
const STRIPE_SESSION_KEY = "mandadoStripeSession";
// Marca que el cliente vuelve del pago con tarjeta. Sin esta marca el
// checkout empieza SIEMPRE en el paso 1, aunque quede un paso guardado de
// una compra anterior en la misma sesión.
const RETURN_FROM_PAYMENT_KEY = "mandadoCheckoutReturn";

/** Campo de WhatsApp con prefijo +52 en bloque navy: mismo componente visual
 *  que el checkout de restaurantes (/basket). */
function MandadoPhoneField({
  value,
  placeholder,
  onChange,
  id,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  id?: string;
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
        className="min-w-0 flex-1 bg-transparent px-3 py-3 text-sm font-bold tracking-wide text-[#09193B] placeholder:font-medium placeholder:text-gray-400 focus:outline-none"
      />
    </div>
  );
}

/** Alerta de error del checkout: mismo lenguaje que /basket. */
function CheckoutError({ children }: { children: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-2 border-[#EB1902] bg-red-50 px-3 py-2.5 text-sm font-semibold text-[#09193B]"
    >
      <span className="mt-0.5 text-[#EB1902]" aria-hidden>
        ●
      </span>
      <span>{children}</span>
    </div>
  );
}

/** Etiqueta mínima en mayúsculas que ordena cada bloque sin sumar lectura. */
function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
      {children}
    </p>
  );
}

/** Punto de la ruta: raíl vertical con nodo, etiqueta en mayúsculas y valor. */
function RouteStop({
  label,
  value,
  note,
  last = false,
}: {
  label: string;
  value: string;
  note?: string;
  last?: boolean;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={`mt-[5px] h-2.5 w-2.5 shrink-0 ${last ? "bg-[#09193B]" : "bg-[#EB1902]"}`}
          aria-hidden
        />
        {!last && <span className="mt-1 w-0.5 flex-1 bg-gray-200" aria-hidden />}
      </div>
      <div className="min-w-0 pb-3">
        <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">
          {label}
        </p>
        <p className="mt-0.5 break-words text-sm font-bold text-[#09193B]">{value}</p>
        {note && <p className="mt-0.5 break-words text-xs text-gray-600">{note}</p>}
      </div>
    </div>
  );
}

/** Opción de canal del código de entrega: una línea, sin párrafos. */
function NipOption({
  title,
  hint,
  active,
  disabled,
  onClick,
}: {
  title: string;
  hint: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`flex w-full items-center gap-3 border-2 px-3 py-2.5 text-left transition-colors disabled:opacity-45 ${
        active ? "border-[#09193B] bg-[#09193B]/5" : "border-gray-200 bg-white"
      }`}
    >
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center border-2 ${
          active ? "border-[#EB1902]" : "border-gray-300"
        }`}
        aria-hidden
      >
        {active && <span className="h-2 w-2 bg-[#EB1902]" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-[#09193B]">{title}</span>
        <span className="block text-xs text-gray-500">{hint}</span>
      </span>
    </button>
  );
}

export default function MandadoCheckout({ draft }: { draft: MandadoDraft | null }) {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  // El JS de Clerk carga asíncrono: se renderiza su UI solo tras el montaje
  // para evitar hydration mismatches intermitentes (SignInButton/UserButton).
  const isHydrated = useHydration();
  // Solo se muestra un paso a la vez: el cliente lee el bloque que toca, no
  // toda la pantalla de golpe.
  const [step, setStep] = useState<CheckoutStep>(1);
  const [phone, setPhone] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [nipTarget, setNipTarget] = useState<"recipient" | "sender">("recipient");
  const [loading, setLoading] = useState(false);
  const [pendingMethod, setPendingMethod] = useState<PaymentMethod | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setPhone(String(user?.publicMetadata?.phone || localStorage.getItem("customerPhone") || ""));
  }, [user?.publicMetadata?.phone]);

  // Si el cliente vuelve del pago con tarjeta, aterriza en el paso de pago.
  // En cualquier otro caso se empieza por el paso 1: el paso guardado de una
  // compra anterior no debe saltar los primeros pasos.
  useEffect(() => {
    if (!sessionStorage.getItem(RETURN_FROM_PAYMENT_KEY)) {
      setStep(1);
      return;
    }
    sessionStorage.removeItem(RETURN_FROM_PAYMENT_KEY);
    const saved = Number(sessionStorage.getItem(STEP_STORAGE_KEY));
    if (saved === 2 || saved === 3) setStep(saved);
  }, []);

  // Preferencias elegidas en el flujo de creación del mandado
  useEffect(() => {
    setRecipientName(String(draft?.recipientName || ""));
    setRecipientPhone(String(draft?.recipientPhone || "").replace(/\D/g, "").slice(0, 10));
    setNipTarget(draft?.nipRecipient === "sender" ? "sender" : "recipient");
  }, [draft?.recipientName, draft?.recipientPhone, draft?.nipRecipient]);

  useEffect(() => {
    sessionStorage.setItem(STEP_STORAGE_KEY, String(step));
  }, [step]);

  if (!draft) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 pb-8 pt-4 sm:pt-6">
        <div className="mx-auto flex min-h-[60vh] max-w-3xl items-center justify-center">
          <div className="w-full max-w-lg border-2 border-gray-200 bg-white p-8 text-center">
            <PackageCheck className="mx-auto h-12 w-12 text-gray-300" />
            <h1 className="mt-4 text-xl font-black text-[#09193B]">No encontramos tu mandado</h1>
            <p className="mt-2 text-sm text-gray-500">Vuelve a elegir los puntos de inicio y entrega.</p>
            <button onClick={() => router.push("/?service=mandado")} className="mt-6 bg-[#eb1902] px-5 py-3 font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]">
              Crear un mandado
            </button>
          </div>
        </div>
      </div>
    );
  }

  const digits = phone.replace(/\D/g, "").slice(-10);
  const recipientDigits = recipientPhone.replace(/\D/g, "").slice(0, 10);
  const pinEnabled = Boolean(draft.pinEnabled);
  const recipientIdentified = recipientName.trim().length > 0 && recipientDigits.length === 10;
  const nipChannel: "recipient" | "sender" | null = !pinEnabled
    ? null
    : nipTarget === "recipient" && recipientIdentified
      ? "recipient"
      : "sender";
  const contactReady = digits.length === 10 && (nipChannel !== null || !pinEnabled);
  const priceParts = draft.price.toFixed(2).split(".");

  const leaveCheckout = () => {
    sessionStorage.removeItem("mandadoCheckoutDraft");
    sessionStorage.removeItem(STEP_STORAGE_KEY);
    router.push("/?service=mandado");
  };

  const savePhone = () => {
    localStorage.setItem("customerPhone", digits);
    return fetch("/api/user/save-phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: digits, whatsappConsent: true }) }).catch(() => null);
  };

  const submit = async (paymentMethod: PaymentMethod) => {
    if (!contactReady || !user || loading) return;
    setLoading(true);
    setPendingMethod(paymentMethod);
    setError("");
    const orderNumber = crypto.randomUUID();
    try {
      const response = await fetch(paymentMethod === "card" ? "/api/mandado/checkout-session" : "/api/mandado/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draft,
          orderNumber,
          customerName: user.fullName || user.firstName || "Cliente",
          customerEmail: user.emailAddresses[0]?.emailAddress || "",
          phone: `52${digits}`,
          recipientPhone: recipientDigits,
          recipientName: recipientName.trim(),
          // El cliente elige el canal del código; al destinatario se declara
          // que usa WhatsApp (si no, la opción «A mí» es la disponible).
          recipientWhatsAppDeclared: nipChannel === "recipient",
          senderNipFallbackAccepted: nipChannel === "sender" && pinEnabled,
          nipRecipient: nipChannel ?? "recipient",
          businessName: draft.businessName || "",
          originReference: draft.originReference || "",
          destinationReference: draft.destinationReference || "",
          destinationPerson: draft.destinationPerson || "",
          // Al continuar se aceptan de forma implícita los documentos legales.
          legalAccepted: true,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No pudimos procesar tu mandado.");
      await savePhone();
      if (paymentMethod === "card") {
        // El pago con tarjeta vive en su propia página (/mandado/pago).
        sessionStorage.setItem(
          STRIPE_SESSION_KEY,
          JSON.stringify({ clientSecret: result.clientSecret, orderNumber: result.orderNumber, total: draft.price })
        );
        router.push("/mandado/pago");
      } else {
        sessionStorage.removeItem("mandadoCheckoutDraft");
        sessionStorage.removeItem(STEP_STORAGE_KEY);
        // UX estilo Uber: aterrizar en Mis Pedidos con el seguimiento del
        // mandado (búsqueda de repartidor incluida).
        window.location.href = `/orders?order=${encodeURIComponent(result.orderNumber)}`;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos procesar tu mandado.");
    } finally {
      setLoading(false);
      setPendingMethod(null);
    }
  };

  const stepBadgeClass = (value: CheckoutStep) =>
    `flex h-10 w-10 items-center justify-center text-sm font-black transition-colors ${
      step === value
        ? "bg-[#EB1902] text-white"
        : value < step
          ? "bg-[#09193B] text-white"
          : "border-2 border-gray-200 bg-white text-gray-400"
    }`;

  return (
    <div className="min-h-screen bg-gray-50 pb-32 pt-4 sm:pt-6 lg:pb-8">
      <div className="mx-auto w-full max-w-3xl px-4">
        {/* Encabezado + pasos: mismo patrón que el checkout de restaurantes. */}
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              Checkout
            </p>
            <h1 className="mt-1 text-2xl font-black text-[#09193B] md:text-3xl">Revisa y paga</h1>
            <p className="mt-1 truncate text-sm text-gray-500">
              1 servicio · ${draft.price.toFixed(2)}
            </p>
          </div>
          <div className="mt-1 flex shrink-0 items-center gap-2">
            {([1, 2, 3] as CheckoutStep[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => value < step && setStep(value)}
                disabled={value >= step}
                aria-current={step === value ? "step" : undefined}
                aria-label={`Paso ${value}`}
                className={stepBadgeClass(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {/* ── Paso 1: mandado ────────────────────────────────────────── */}
          {step === 1 ? (
            <>
              <div className="border-2 border-gray-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <Label>Ruta</Label>
                  <button
                    type="button"
                    onClick={leaveCheckout}
                    className="flex shrink-0 items-center gap-1 text-xs font-black uppercase tracking-wide text-[#EB1902]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Editar
                  </button>
                </div>
                <div className="mt-3">
                  <RouteStop label="Recolección" value={draft.origin.label} note={draft.originReference || undefined} />
                  <RouteStop label="Entrega" value={draft.destination.label} note={draft.destinationReference || undefined} last />
                </div>
                <div className="border-t-2 border-gray-100 pt-3">
                  <Label>Enviarás</Label>
                  <p className="mt-0.5 line-clamp-2 break-words text-sm font-bold text-[#09193B]">
                    {draft.details}
                  </p>
                </div>
                <p className="mt-3 border-t-2 border-gray-100 pt-3 text-xs text-gray-500">
                  {draft.mode === "purchase" ? "Comprar y entregar" : "Recoger y entregar"}
                  {draft.mode === "purchase" && " · los productos se pagan aparte"}
                </p>
              </div>

              <MandadoDriverAvailability />
            </>
          ) : (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex w-full items-center justify-between gap-3 border-2 border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:border-gray-300"
            >
              <span className="min-w-0">
                <Label>Mandado</Label>
                <span className="mt-0.5 block truncate text-sm font-bold text-[#09193B]">
                  {draft.origin.label} → {draft.destination.label}
                </span>
              </span>
              <Pencil className="h-4 w-4 shrink-0 text-[#EB1902]" aria-hidden />
            </button>
          )}

          {/* ── Paso 2: contacto ───────────────────────────────────────── */}
          {step === 2 ? (
            <div className="border-2 border-gray-200 bg-white p-4">
              <Label>Tu WhatsApp</Label>
              <div className="mt-2">
                <MandadoPhoneField
                  id="mandado-sender-phone"
                  value={phone}
                  placeholder="4421234567"
                  onChange={setPhone}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-gray-500">Aquí llegan las actualizaciones.</p>

              <div className="mt-4 border-t-2 border-gray-100 pt-4">
                <Label>Datos de quien recibe{pinEnabled && nipTarget === "recipient" ? "" : " (opcional)"}</Label>
                <div className="mt-2 space-y-2">
                  <input
                    value={recipientName}
                    onChange={(event) => setRecipientName(event.target.value.slice(0, 60))}
                    placeholder="Nombre de quien recibe"
                    className="w-full border-2 border-gray-200 px-3 py-3 text-sm font-bold text-[#09193B] outline-none placeholder:font-medium placeholder:text-gray-400 focus:border-[#09193B]"
                  />
                  <MandadoPhoneField
                    value={recipientPhone}
                    placeholder="4421234567"
                    onChange={setRecipientPhone}
                  />
                </div>
              </div>

              {pinEnabled && (
                <div className="mt-4 border-t-2 border-gray-100 pt-4">
                  <Label>Código de entrega</Label>
                  <p className="mt-1 text-[11px] text-gray-500">El repartidor lo pedirá al entregar.</p>
                  <div className="mt-2 space-y-2">
                    <NipOption
                      title="A quien recibe"
                      hint={recipientIdentified ? "Le llega a su WhatsApp." : "Escribe su nombre y WhatsApp."}
                      active={nipTarget === "recipient" && recipientIdentified}
                      disabled={!recipientIdentified}
                      onClick={() => setNipTarget("recipient")}
                    />
                    <NipOption
                      title="A mí"
                      hint="Te llega a tu WhatsApp."
                      active={nipTarget === "sender" || !recipientIdentified}
                      onClick={() => setNipTarget("sender")}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : step === 3 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="flex w-full items-center justify-between gap-3 border-2 border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:border-gray-300"
            >
              <span className="min-w-0">
                <Label>Contacto</Label>
                <span className="mt-0.5 block truncate text-sm font-bold text-[#09193B]">
                  {digits ? `+52 ${digits}` : "Completa tus datos"}
                  {recipientName.trim() && ` · ${recipientName.trim()}`}
                </span>
              </span>
              <Pencil className="h-4 w-4 shrink-0 text-[#EB1902]" aria-hidden />
            </button>
          ) : null}

          {/* ── Paso 3: pago ───────────────────────────────────────────── */}
          {step === 3 && (
            <>
              <div className="border-2 border-gray-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[#09193B]">
                  <span>Servicio de mandado</span>
                  <span>${draft.price.toFixed(2)}</span>
                </div>
                {draft.mode === "purchase" && (
                  <p className="mt-1 text-xs text-gray-500">Los productos se pagan aparte.</p>
                )}
                <div className="mt-3 flex items-baseline justify-between border-t-2 border-gray-200 pt-3">
                  <span className="text-sm font-semibold text-gray-700">Total</span>
                  <span className="text-2xl font-bold text-[#09193B]">
                    ${priceParts[0]}
                    <span className="text-sm">.{priceParts[1]}</span>
                  </span>
                </div>
              </div>

              {error && <CheckoutError>{error}</CheckoutError>}

              <p className="pt-1 text-center text-[10px] leading-4 text-gray-400">
                Al pagar aceptas los{" "}
                <Link className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]" href="/legal/terminos-clientes" target="_blank">
                  Términos
                </Link>
                , el{" "}
                <Link className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]" href="/legal/privacidad" target="_blank">
                  Aviso de Privacidad
                </Link>{" "}
                y la{" "}
                <Link className="font-medium text-gray-600 underline underline-offset-2 transition-colors hover:text-[#EB1902]" href="/legal/cancelaciones-reembolsos" target="_blank">
                  Política de Cancelaciones
                </Link>
                .
              </p>
            </>
          )}
        </div>
      </div>

      {/* Barra inferior fija: un avance por paso, igual que el checkout de restaurantes. */}
      <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 border-t-2 border-gray-200 bg-white px-4 pb-3 pt-3 lg:static lg:mt-3 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto grid max-w-3xl grid-cols-1 gap-2.5">
          {!isSignedIn ? (
            isHydrated ? (
              <button
                onClick={() =>
                  clerk.openSignIn({
                    forceRedirectUrl:
                      typeof window !== "undefined" ? window.location.href : "/mandado/basket",
                  })
                }
                className="w-full bg-[#EB1902] px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
              >
                Inicia sesión para continuar
              </button>
            ) : null
          ) : step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="w-full bg-[#EB1902] px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
            >
              Continuar
            </button>
          ) : step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(3)}
              disabled={!contactReady}
              className="w-full bg-[#EB1902] px-4 py-3.5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
            >
              Continuar al pago
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void submit("card")}
                disabled={!contactReady || loading}
                className="flex items-center justify-center gap-2.5 bg-[#09193B] px-4 py-3.5 text-white transition-colors hover:bg-[#0d2352] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
              >
                {loading && pendingMethod === "card" ? (
                  <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin" />
                ) : (
                  <CreditCard className="h-[18px] w-[18px] shrink-0" />
                )}
                <span className="text-sm font-black uppercase tracking-wide">
                  {loading && pendingMethod === "card" ? "Procesando…" : "Tarjeta"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void submit("cash")}
                disabled={!contactReady || loading}
                className="flex items-center justify-center gap-2.5 bg-[#EB1902] px-4 py-3.5 text-white transition-colors hover:bg-[#c11300] disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
              >
                {loading && pendingMethod === "cash" ? (
                  <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin" />
                ) : (
                  <Banknote className="h-[18px] w-[18px] shrink-0" />
                )}
                <span className="text-sm font-black uppercase tracking-wide">
                  {loading && pendingMethod === "cash" ? "Procesando…" : "Efectivo"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
