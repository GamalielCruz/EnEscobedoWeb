"use client";

import { AlertCircle, Loader2, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type StripeSession = {
  clientSecret: string;
  orderNumber: string;
  total: number;
};

/**
 * Pago con tarjeta de un mandado — página propia (/mandado/pago).
 *
 * El checkout embebido de Stripe ocupa esta pantalla completa: no comparte
 * superficie con la revisión del mandado ni con los datos de contacto. El
 * clientSecret lo deja el checkout en sessionStorage justo antes de navegar.
 */
export default function MandadoPaymentPage() {
  const router = useRouter();
  const [session, setSession] = useState<StripeSession | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const checkoutRef = useRef<any>(null);

  useEffect(() => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem("mandadoStripeSession") || "null");
      if (parsed?.clientSecret) setSession(parsed);
      else router.replace("/mandado/basket");
    } catch {
      router.replace("/mandado/basket");
    }
    setReady(true);
  }, [router]);

  useEffect(() => {
    if (!session || !containerRef.current) return;
    let active = true;
    const container = containerRef.current;

    (async () => {
      if (!(window as any).Stripe) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://js.stripe.com/v3/";
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("No pudimos cargar el pago seguro."));
          document.head.appendChild(script);
        });
      }
      if (!active) return;
      const stripe = (window as any).Stripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "");
      const checkout = await stripe.initEmbeddedCheckout({ clientSecret: session.clientSecret });
      if (!active) {
        checkout.destroy();
        return;
      }
      checkout.mount(container);
      checkoutRef.current = checkout;
    })().catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "No pudimos cargar el pago seguro.");
    });

    return () => {
      active = false;
      checkoutRef.current?.destroy();
      checkoutRef.current = null;
    };
  }, [session]);

  const cancel = () => {
    sessionStorage.removeItem("mandadoStripeSession");
    // Vuelve al paso de pago del checkout, no al inicio del flujo. La marca
    // de retorno evita que el checkout abra en el último paso sin venir del pago.
    sessionStorage.setItem("mandadoCheckoutStep", "3");
    sessionStorage.setItem("mandadoCheckoutReturn", "payment");
    router.replace("/mandado/basket");
  };

  if (!ready || !session) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#09193B]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-8 pt-4">
      <div className="mx-auto w-full max-w-3xl px-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              <Lock className="h-3 w-3" aria-hidden />
              Pago seguro
            </p>
            <h1 className="mt-1 text-2xl font-black text-[#09193B] md:text-3xl">
              ${session.total.toFixed(2)}
            </h1>
            <p className="mt-1 text-sm text-gray-500">Servicio de mandado</p>
          </div>
          <button
            type="button"
            onClick={cancel}
            className="mt-1 shrink-0 text-xs font-black uppercase tracking-wide text-gray-500 underline underline-offset-4 transition-colors hover:text-[#EB1902]"
          >
            Cancelar
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 border-2 border-[#EB1902] bg-red-50 px-3 py-2.5 text-sm font-semibold text-[#09193B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EB1902]" aria-hidden />
            <span>{error}</span>
          </div>
        ) : (
          <div
            ref={containerRef}
            id="stripe-checkout-container"
            className="min-h-[520px] w-full border-2 border-gray-200 bg-white p-2 sm:p-4"
          />
        )}
      </div>
    </div>
  );
}
