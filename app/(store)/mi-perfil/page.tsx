import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AddressManager } from "@/components/AddressManager";
import { CustomerProfile } from "@/components/ratings/CustomerProfile";
import { WhatsAppPhoneCard } from "@/components/profile/WhatsAppPhoneCard";

export const dynamic = "force-dynamic";

/**
 * /mi-perfil — perfil del cliente.
 *
 * Identidad desde Clerk (el cliente no vive en Sanity); la reputación se
 * calcula con las evaluaciones de 3★ que los repartidores le dejaron.
 *
 * Mismo lenguaje que el dashboard: fondo gris, una sola columna, títulos en
 * navy, micro-etiquetas en mayúsculas y reglas de 2px en lugar de tarjetas.
 */
export default async function MiPerfilPage() {
  const { userId } = await auth();
  if (!userId) {
    redirect(`/sign-in?redirect_url=${encodeURIComponent("/mi-perfil")}`);
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto w-full max-w-2xl px-4 pb-[calc(4rem_+_env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-8">
        <header>
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
            Cuenta
          </p>
          <h1 className="mt-1.5 text-2xl font-black tracking-tight text-[#09193B]">Mi perfil</h1>
        </header>

        <div className="mt-8 space-y-8">
          {/* Reputación anónima: promedio de una ventana móvil de evaluaciones. */}
          <section aria-labelledby="perfil-reputacion">
            <h2
              id="perfil-reputacion"
              className="border-b-2 border-gray-200 pb-2 text-[11px] font-black uppercase tracking-[0.18em] text-gray-500"
            >
              Reputación
            </h2>
            <div className="mt-4">
              <CustomerProfile />
            </div>
          </section>

          {/* Mismo número y mismo endpoint que usa el checkout. */}
          <section aria-labelledby="perfil-whatsapp">
            <h2
              id="perfil-whatsapp"
              className="border-b-2 border-gray-200 pb-2 text-[11px] font-black uppercase tracking-[0.18em] text-gray-500"
            >
              WhatsApp
            </h2>
            <div className="mt-3">
              <WhatsAppPhoneCard />
            </div>
          </section>

          {/* Misma libreta de direcciones que /direcciones y el diálogo del
              Header: un solo gestor, sin una copia para el perfil. */}
          <section aria-labelledby="perfil-direcciones">
            <h2
              id="perfil-direcciones"
              className="border-b-2 border-gray-200 pb-2 text-[11px] font-black uppercase tracking-[0.18em] text-gray-500"
            >
              Direcciones
            </h2>
            <div className="mt-3">
              <AddressManager userId={userId} hideListTitle />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
