"use client";

import { useEffect, useState } from "react";
import { ClerkLoaded, UserButton, useUser } from "@clerk/nextjs";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ClipboardList,
  House,
  Menu,
  Search,
  ShoppingCart,
  UserRound,
  X,
} from "lucide-react";
import useBasketStore from "@/store/store";
import { useHydration } from "@/hooks/useHydration";
import { MobileTabBarView, type MobileTabBarItem } from "@/components/MobileTabBarView";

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

type TabItem = MobileTabBarItem;

export function MobileTabBar() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const { isLoaded, user } = useUser();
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
  const isBasketPage = pathname.startsWith("/basket");

  const [isCompact, setIsCompact] = useState(false);
  const [isBasketMenuOpen, setIsBasketMenuOpen] = useState(false);

  // Reserva espacio al final de la página para que el footer y el contenido no
  // queden tapados por la barra flotante. En el carrito no se reserva: ahí la
  // navegación vive en un botón flotante para no competir con la barra de pago.
  useEffect(() => {
    const visible = !isHidden && !isBasketPage;
    document.body.classList.toggle("has-mobile-tabbar", visible);
    return () => {
      document.body.classList.remove("has-mobile-tabbar");
    };
  }, [isHidden, isBasketPage]);

  // Encoge la barra al bajar y la devuelve a su tamaño al subir o al llegar
  // cerca del inicio. Se actualiza en cada evento para que el cambio ocurra
  // mientras el dedo se desliza hacia abajo.
  useEffect(() => {
    if (isHidden || isBasketPage) return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      if (y <= 24) {
        setIsCompact(false);
      } else if (y - lastY > 2) {
        setIsCompact(true);
      } else if (lastY - y > 2) {
        setIsCompact(false);
      }
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isHidden, isBasketPage, pathname]);

  useEffect(() => {
    setIsCompact(false);
    setIsBasketMenuOpen(false);
  }, [pathname]);

  if (isHidden) return null;

  const profileMenu = isHydrated && isLoaded && user ? (
    <ClerkLoaded>
      <UserButton
        appearance={{
          elements: {
            avatarBox: "h-7 w-7",
            userButtonTrigger: "h-10 w-10",
          },
        }}
      >
        <UserButton.MenuItems>
          <UserButton.Link
            label="Mi perfil"
            labelIcon={<UserRound className="h-4 w-4" />}
            href="/mi-perfil"
          />
        </UserButton.MenuItems>
      </UserButton>
    </ClerkLoaded>
  ) : null;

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
      customContent: profileMenu,
    },
  ];

  if (isBasketPage) {
    return (
      <>
        {isBasketMenuOpen && (
          <button
            type="button"
            aria-label="Cerrar navegación"
            className="fixed inset-0 z-40 bg-transparent lg:hidden"
            onClick={() => setIsBasketMenuOpen(false)}
          />
        )}
        <button
          type="button"
          aria-label={isBasketMenuOpen ? "Cerrar navegación" : "Abrir navegación"}
          aria-expanded={isBasketMenuOpen}
          onClick={() => setIsBasketMenuOpen((open) => !open)}
          className="fixed right-4 z-50 flex h-11 w-11 items-center justify-center rounded-full border-2 border-gray-200 bg-white text-[#09193B] transition-colors hover:text-[#EB1902] lg:hidden"
          style={{ bottom: "calc(10rem + env(safe-area-inset-bottom))" }}
        >
          {isBasketMenuOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
        {isBasketMenuOpen && (
          <div
            className="fixed inset-x-0 z-50 px-4 lg:hidden"
            style={{ bottom: "calc(13.25rem + env(safe-area-inset-bottom))" }}
            onClick={() => setIsBasketMenuOpen(false)}
          >
            <MobileTabBarView tabs={tabs} className="w-full" transparent />
          </div>
        )}
      </>
    );
  }

  return (
    <MobileTabBarView
      tabs={tabs}
      compact={isCompact}
      transparent
      className="mobile-tabbar-safe-bottom mobile-tabbar-safari-offset fixed inset-x-0 bottom-0 z-50 bg-transparent px-4 lg:hidden"
    />
  );
}

export default MobileTabBar;
