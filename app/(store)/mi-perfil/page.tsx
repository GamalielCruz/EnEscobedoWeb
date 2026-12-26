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
    <main className="min-h-screen bg-white">
      <div className="mx-auto w-full max-w-3xl px-5 pb-[calc(5rem_+_env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-8 sm:pt-10">
        <header className="pb-7">
          <h1 className="text-3xl font-bold tracking-tight text-[#09193B]">Mi perfil</h1>
          <p className="mt-2 text-sm text-gray-500">Administra tus datos y preferencias de entrega.</p>
        </header>

        <div className="border-t border-gray-200">
          <section aria-labelledby="perfil-reputacion" className="grid gap-3 border-b border-gray-200 py-6 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-8 sm:py-8">
            <div>
              <h2 id="perfil-reputacion" className="text-sm font-semibold text-[#09193B]">
                Reputación
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">Tu promedio en pedidos.</p>
            </div>
            <div className="min-w-0">
              <CustomerProfile />
            </div>
          </section>

          <section aria-labelledby="perfil-whatsapp" className="grid gap-3 border-b border-gray-200 py-6 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-8 sm:py-8">
            <div>
              <h2 id="perfil-whatsapp" className="text-sm font-semibold text-[#09193B]">
                WhatsApp
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">Avisos sobre tus pedidos.</p>
            </div>
            <div className="min-w-0">
              <WhatsAppPhoneCard />
            </div>
          </section>

          <section aria-labelledby="perfil-direcciones" className="grid gap-3 border-b border-gray-200 py-6 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-8 sm:py-8">
            <div>
              <h2 id="perfil-direcciones" className="text-sm font-semibold text-[#09193B]">
                Direcciones
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">Lugares guardados para entrega.</p>
            </div>
            <div className="min-w-0">
              <AddressManager userId={userId} hideListTitle variant="flat" />
            </div>
          </section>

        </div>
      </div>
    </main>
  );
}
