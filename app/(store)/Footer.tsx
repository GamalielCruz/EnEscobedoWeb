"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LEGAL_SUPPORT_EMAIL } from "@/lib/legal-config";

/** Rutas de checkout que no muestran el footer para no alargar el flujo. */
const CHECKOUT_PATHS = ["/basket"];

export default function Footer() {
  const pathname = usePathname() ?? "";

  if (CHECKOUT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return null;
  }

  return <footer className="mt-auto w-full bg-white px-4 pb-6 pt-12 text-black">
    <div className="mx-auto mt-8 flex max-w-7xl flex-col items-center justify-between gap-3 border-t border-[#eb1922] pt-4 text-xs text-gray-700 md:flex-row">
      <span>© {new Date().getFullYear()} ElMenu.site</span>
      <nav aria-label="Enlaces del sitio" className="flex flex-wrap items-center justify-center gap-3">
        <Link href="/unete-a-elmenu" className="font-semibold text-[#c81400] hover:underline">Únete a ElMenu</Link>
        <Link href="/legal" className="hover:underline">Centro legal</Link>
        <Link href="/legal/privacidad" className="hover:underline">Privacidad</Link>
        <Link href="/legal/terminos-clientes" className="hover:underline">Términos</Link>
        <Link href="/legal/cancelaciones-reembolsos" className="hover:underline">Cancelaciones</Link>
        <Link href="/legal/contacto" className="hover:underline">Contacto</Link>
        <a href={`mailto:${LEGAL_SUPPORT_EMAIL}`} className="hover:underline">{LEGAL_SUPPORT_EMAIL}</a>
      </nav>
      <span>Desarrollado por <a href="https://github.com/GamalielCruz" className="font-semibold hover:underline" target="_blank" rel="noopener noreferrer">Garoga Communications</a></span>
    </div>
  </footer>;
}
