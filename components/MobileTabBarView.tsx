"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

export type MobileTabBarItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: string | null;
  customContent?: ReactNode;
};

/**
 * Superficie visual de la tab bar móvil, sin lógica de rutas ni de carrito.
 * Sigue el lenguaje de /basket y /orders: recto, sin sombras, borde de 2 px,
 * texto en mayúsculas con peso black y acento rojo de marca (#EB1902).
 * La usa MobileTabBar en la app y el simulador para probar el diseño con una
 * barra de Safari que se colapsa al hacer scroll.
 */
export function MobileTabBarView({
  tabs,
  className = "mobile-tabbar-safe-bottom fixed inset-x-0 bottom-0 z-50 bg-transparent px-4 lg:hidden",
  style,
  onSelect,
  compact = false,
  transparent = false,
}: {
  tabs: MobileTabBarItem[];
  className?: string;
  style?: CSSProperties;
  /** Solo para el simulador: evita navegar y permite cambiar la pestaña activa. */
  onSelect?: (tab: MobileTabBarItem) => void;
  /** Versión más baja y angosta, para cuando el usuario baja por la página. */
  compact?: boolean;
  /** Deja ver el contenido de la página a través de la barra. */
  transparent?: boolean;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <nav aria-label="Navegación principal" className={className} style={style}>
      <div
        className={`mx-auto w-full border-2 transition-[max-width] duration-200 ease-out motion-reduce:transition-none ${
          transparent
            ? "border-gray-200/80 bg-white/80 backdrop-blur-sm"
            : "border-gray-200 bg-white"
        } ${compact ? "max-w-[14rem]" : "max-w-xs"}`}
      >
        <ul className="grid grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const tabClassName = `relative flex w-full items-center justify-center transition-[height,color] duration-200 ease-out motion-reduce:transition-none ${
            compact ? "h-9" : "h-14"
          } ${
            tab.active ? "text-[#EB1902]" : "text-gray-500 hover:text-[#09193B]"
          }`;
          const indicator = tab.active ? (
            <motion.span
              layoutId="mobile-tab-indicator"
              className="absolute inset-x-0 top-0 h-[3px] bg-[#EB1902]"
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 520, damping: 38 }
              }
            />
          ) : null;
          const content = tab.customContent ? (
            <>
              {indicator}
              <span className="relative">{tab.customContent}</span>
            </>
          ) : (
            <>
              {indicator}
              <span className="relative">
                <Icon
                  className={`transition-[width,height] duration-200 ease-out motion-reduce:transition-none ${
                    compact ? "h-4 w-4" : "h-[22px] w-[22px]"
                  }`}
                  strokeWidth={tab.active ? 2.5 : 2}
                  aria-hidden="true"
                />
                {tab.badge ? (
                  <span
                    key={tab.badge}
                    className={`cart-count-pop absolute flex items-center justify-center bg-transparent font-black leading-none text-[#EB1902] tabular-nums ${
                      compact
                        ? "-right-3 -top-2 h-4 min-w-4 px-0.5 text-xs"
                        : "-right-4 -top-2.5 h-[20px] min-w-[20px] px-0.5 text-sm"
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </span>
            </>
          );
          return (
            <li key={tab.label}>
              {tab.customContent ? (
                <div
                  aria-current={tab.active ? "page" : undefined}
                  className={tabClassName}
                >
                  {content}
                </div>
              ) : onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(tab)}
                  aria-label={tab.label}
                  aria-current={tab.active ? "page" : undefined}
                  className={tabClassName}
                >
                  {content}
                </button>
              ) : (
                <Link
                  href={tab.href}
                  aria-label={tab.label}
                  aria-current={tab.active ? "page" : undefined}
                  className={tabClassName}
                >
                  {content}
                </Link>
              )}
            </li>
          );
        })}
        </ul>
      </div>
    </nav>
  );
}

export default MobileTabBarView;
