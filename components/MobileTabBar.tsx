"use client";

import { useEffect } from "react";
import { ClerkLoaded, UserButton, useUser } from "@clerk/nextjs";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ClipboardList,
  House,
  Search,
  ShoppingCart,
  UserRound,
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

  return <MobileTabBarView tabs={tabs} />;
}

export default MobileTabBar;
