'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { LoadingOrbs } from "@/components/Loader";
import useBasketStore from "@/store/store";

/**
 * /success — pantalla de espera del pago con tarjeta.
 *
 * Stripe regresa aquí con session_id y orderNumber. Confirmamos la orden con
 * /api/checkout/confirm (que también arranca el despacho) y, en cuanto existe,
 * pasamos a Mis Pedidos con el seguimiento en vivo. Esta página no muestra el
 * comprobante: solo espera.
 */
export default function SuccessPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const orderNumber = searchParams?.get("orderNumber") ?? "";
  const sessionId = searchParams?.get("session_id") ?? "";
  const clearBasket = useBasketStore((state) => state.clearBasket);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);

  useEffect(() => {
    if (orderNumber) clearBasket();
  }, [orderNumber, clearBasket]);

  // Sin orden no hay nada que confirmar ni que esperar.
  useEffect(() => {
    if (!orderNumber) {
      router.replace("/orders");
    }
  }, [orderNumber, router]);

  // Sin session_id (visita directa o flujo sin tarjeta) la orden ya existe.
  useEffect(() => {
    if (!orderNumber || sessionId) return;
    router.replace(`/orders?order=${encodeURIComponent(orderNumber)}`);
  }, [orderNumber, sessionId, router]);

  useEffect(() => {
    if (!sessionId || !orderNumber) return;

    let cancelled = false;

    const confirmOrder = async () => {
      try {
        const response = await fetch("/api/checkout/confirm", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ sessionId, orderNumber }),
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data?.error || "No se pudo confirmar la orden");
        }

        // La orden ya existe en Sanity (confirm es síncrono y además arranca
        // el despacho): ahora sí es seguro abrir su seguimiento.
        if (!cancelled) {
          router.replace(`/orders?order=${encodeURIComponent(orderNumber)}`);
        }
      } catch (error) {
        if (!cancelled) {
          setConfirmationError(
            error instanceof Error
              ? error.message
              : "No se pudo confirmar la orden"
          );
        }
      }
    };

    void confirmOrder();

    return () => {
      cancelled = true;
    };
  }, [sessionId, orderNumber, router]);

  if (confirmationError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-sm border-2 border-gray-200 bg-white p-6 text-center">
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
            Pago recibido
          </p>
          <h1 className="mt-2 text-lg font-black text-[#09193B]">
            No pudimos sincronizar tu pedido
          </h1>
          <p className="mt-2 text-sm leading-5 text-gray-500">{confirmationError}</p>
          <Link
            href="/orders"
            className="mt-5 inline-block border-2 border-[#09193B] px-5 py-2.5 text-[11px] font-black uppercase tracking-wide text-[#09193B] transition-colors hover:bg-[#09193B] hover:text-white"
          >
            Ver mis pedidos
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <LoadingOrbs label="Confirmando tu pedido…" />
    </div>
  );
}
