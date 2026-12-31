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
      // z-[45]: por encima de la portada (z-20), la barra de filtros (z-30) y
      // la franja de información de la tienda (z-40); debajo del header (z-50).
      className="pointer-events-none fixed inset-x-0 top-0 z-[45] mx-auto w-full max-w-7xl transition-[padding-top] duration-300 ease-in-out motion-reduce:transition-none"
      style={{ paddingTop: "var(--app-header-h, 0px)" }}
    >
      <Link
        href="/"
        aria-label="Ir al inicio"
        title="Ir al inicio"
        className={cn(
          "pointer-events-auto flex h-12 w-12 items-center justify-center border-b border-r text-[#09193B] transition-[background-color,border-color] duration-300 ease-in-out motion-reduce:transition-none",
          isStuck
            ? "border-transparent bg-transparent"
            : "border-white/50 bg-white/90 hover:bg-white"
        )}
      >
        <House className="h-5 w-5" aria-hidden="true" />
      </Link>
    </div>
  );
}

export default StoreHomeDock;
