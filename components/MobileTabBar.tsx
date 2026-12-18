"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  ClipboardList,
  House,
  Search,
  ShoppingCart,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import useBasketStore from "@/store/store";
import { useHydration } from "@/hooks/useHydration";

/**
 * Rutas que no muestran la tab bar: flujos de pago, mapas a pantalla completa y
 * paneles con su propia navegación. Se compara por prefijo para cubrir también
 * /checkout-cod, /success-click-collect, /pedido/[id], etc.
 */
const HIDDEN_PREFIXES = [
  "/mandado",
  "/checkout",
  "/success",
  "/select-store",
  "/dashboard",
  "/sign-in",
  "/check-stores",
  "/pedido",
];

const NON_STORE_ROOT_ROUTES = new Set([
  "about",
  "basket",
  "categories",
  "demo",
  "direcciones",
  "faq",
  "legal",
  "mi-perfil",
  "orders",
  "product",
  "search",
  "store",
  "unete-a-elmenu",
  "webhook",
]);

type TabItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: string | null;
};

export function MobileTabBar() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const reduceMotion = useReducedMotion();
  const isHydrated = useHydration();
  const itemCount = useBasketStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0)
  );

  const isMandadoFlow =
    pathname === "/" && searchParams?.get("service") === "mandado";
  const rootSegment = pathname.split("/").filter(Boolean)[0] ?? "";
  const isStorePage =
    pathname.startsWith("/store/") ||
    (Boolean(rootSegment) &&
      !pathname.slice(1).includes("/") &&
      !NON_STORE_ROOT_ROUTES.has(rootSegment));
  const isHidden =
    !pathname ||
    isMandadoFlow ||
    isStorePage ||
    HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  // Reserva espacio al final de la página para que el footer y el contenido no
  // queden tapados por la barra flotante.
  useEffect(() => {
    const visible = !isHidden;
    document.body.classList.toggle("has-mobile-tabbar", visible);
    return () => {
      document.body.classList.remove("has-mobile-tabbar");
    };
  }, [isHidden]);

  if (isHidden) return null;

  const tabs: TabItem[] = [
    {
      href: "/",
      label: "Inicio",
      icon: House,
      active: pathname === "/",
    },
    {
      href: "/search",
      label: "Buscar",
      icon: Search,
      active: pathname.startsWith("/search"),
    },
    {
      href: "/orders",
      label: "Pedidos",
      icon: ClipboardList,
      active: pathname.startsWith("/orders") || pathname.startsWith("/pedido"),
    },
    {
      href: "/basket",
      label: "Carrito",
      icon: ShoppingCart,
      active: pathname.startsWith("/basket"),
      badge:
        isHydrated && itemCount > 0
          ? itemCount > 99
            ? "99+"
            : String(itemCount)
          : null,
    },
    {
      href: "/mi-perfil",
      label: "Perfil",
      icon: UserRound,
      active: pathname.startsWith("/mi-perfil"),
    },
  ];

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 lg:hidden"
    >
      <div className="mx-auto w-full max-w-md rounded-[28px] border border-white/70 bg-white/95 p-1.5 shadow-[0_16px_40px_rgba(9,25,59,0.22)] backdrop-blur-2xl supports-[backdrop-filter]:bg-white/90">
        <ul className="grid grid-cols-5 gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <li key={tab.label}>
                <Link
                  href={tab.href}
                  aria-current={tab.active ? "page" : undefined}
                  className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[22px] px-1 py-1.5 text-[10px] font-bold transition-colors ${
                    tab.active
                      ? "text-white"
                      : "text-gray-500 hover:text-[#09193B]"
                  }`}
                >
                  {tab.active && (
                    <motion.span
                      layoutId="mobile-tab-indicator"
                      className="absolute inset-0 rounded-[22px] bg-[#09193B] shadow-[0_6px_18px_rgba(9,25,59,0.28)]"
                      transition={
                        reduceMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 520, damping: 38 }
                      }
                    />
                  )}
                  <span className="relative z-10 flex flex-col items-center gap-0.5">
                    <span className="relative">
                      <Icon
                        className="h-[18px] w-[18px]"
                        strokeWidth={2.4}
                        aria-hidden="true"
                      />
                      {tab.badge ? (
                        <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#eb1901] px-1 text-[9px] font-black leading-none text-white ring-2 ring-white">
                          {tab.badge}
                        </span>
                      ) : null}
                    </span>
                    <span className="leading-none">{tab.label}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

export default MobileTabBar;
