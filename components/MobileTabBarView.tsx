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
  className = "fixed inset-x-0 bottom-0 z-50 px-4 pb-[env(safe-area-inset-bottom)] lg:hidden",
  style,
  onSelect,
}: {
  tabs: MobileTabBarItem[];
  className?: string;
  style?: CSSProperties;
  /** Solo para el simulador: evita navegar y permite cambiar la pestaña activa. */
  onSelect?: (tab: MobileTabBarItem) => void;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <nav aria-label="Navegación principal" className={className} style={style}>
      <div className="mx-auto w-full max-w-xs border-2 border-gray-200 bg-white">
        <ul className="grid grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const tabClassName = `relative flex h-14 w-full items-center justify-center transition-colors ${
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
                  className="h-[22px] w-[22px]"
                  strokeWidth={tab.active ? 2.5 : 2}
                  aria-hidden="true"
                />
                {tab.badge ? (
                  <span
                    key={tab.badge}
                    className="cart-count-pop absolute -right-4 -top-2.5 flex h-[20px] min-w-[20px] items-center justify-center bg-transparent px-0.5 text-sm font-black leading-none text-[#EB1902] tabular-nums"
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
