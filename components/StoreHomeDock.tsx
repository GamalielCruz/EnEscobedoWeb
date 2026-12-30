"use client";

import Link from "next/link";
import { House } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Botón de inicio de la tienda. Queda fijo en la esquina superior izquierda
 * del contenido (sobre la portada) y, cuando la barra de filtros se pega
 * arriba, la barra le reserva ese espacio para que se vea como uno solo.
 */
export function StoreHomeDock({ isStuck = false }: { isStuck?: boolean }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-40 mx-auto w-full max-w-7xl transition-[padding-top] duration-300 ease-in-out motion-reduce:transition-none"
      style={{ paddingTop: "var(--app-header-h, 0px)" }}
    >
      <Link
        href="/"
        aria-label="Ir al inicio"
        title="Ir al inicio"
        className={cn(
          "pointer-events-auto flex h-12 w-12 items-center justify-center border-b border-r text-[#09193B] transition-[background-color,border-color,backdrop-filter] duration-300 ease-in-out motion-reduce:transition-none",
          isStuck
            ? "border-transparent bg-transparent backdrop-blur-none"
            : "border-white/50 bg-white/45 backdrop-blur-md hover:bg-white/65"
        )}
      >
        <House className="h-5 w-5" aria-hidden="true" />
      </Link>
    </div>
  );
}

export default StoreHomeDock;
