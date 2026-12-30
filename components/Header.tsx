"use client";

import {
  ClerkLoaded,
  SignInButton,
  UserButton,
  useUser,
} from "@clerk/nextjs";
import Link from "next/link";
import Form from "next/form";
import { SearchIcon, LayoutDashboard, UserRound } from "lucide-react";
import { PackageIcon, TrolleyIcon } from "@sanity/icons";
import useBasketStore from "@/store/store";
import Image from "next/image";
import { useHydration } from "@/hooks/useHydration";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AddressPicker } from "@/components/AddressPicker";

type OwnedStore = { _id: string; name: string; storeId?: string };

// The header stays visible near the top of the page. Past that point it hides
// while scrolling down and shows again while scrolling up.
const HEADER_REVEAL_Y = 100;
// Minimum movement in one direction before toggling, so small reversals
// (finger tremor, momentum, iOS rubber-banding) do not flicker the header.
const HEADER_DIRECTION_THRESHOLD = 8;

function getClampedScrollY() {
  const raw = window.scrollY;
  if (raw <= 0) return 0;
  // Ignore iOS rubber-band overscroll past the end of the document.
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 && raw > max ? max : raw;
}

export function Header() {
  const { user, isLoaded } = useUser();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isHydrated = useHydration();
  const [ownedStores, setOwnedStores] = useState<OwnedStore[]>([]);
  const [isVisible, setIsVisible] = useState(true);
  const visibleRef = useRef(true);
  const lastScrollYRef = useRef(0);
  const scrollDeltaRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemCount = useBasketStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0)
  );

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    setOwnedStores([]);

    if (!user?.id) {
      return;
    }

    let cancelled = false;

    fetch("/api/my-stores")
      .then((res) => res.json())
      .then((data) => {
        const stores = data.stores ?? [];
        if (!cancelled) setOwnedStores(stores);
      })
      .catch(() => {
        if (!cancelled) setOwnedStores([]);
      });

    return () => {
      cancelled = true;
    };
  }, [isLoaded, user?.id]);

  useEffect(() => {
    // En la tienda el encabezado queda fijo: la portada, la franja y la
    // barra de filtros se contraen debajo de él como un solo bloque. Se
    // revisa una vez por ruta, no en cada evento de scroll.
    const isStorePage = Boolean(document.querySelector("[data-store-hero-panel]"));
    if (isStorePage) {
      visibleRef.current = true;
      setIsVisible(true);
      lastScrollYRef.current = 0;
      scrollDeltaRef.current = 0;
      return;
    }

    const applyVisibility = (next: boolean) => {
      if (visibleRef.current === next) return;
      visibleRef.current = next;
      setIsVisible(next);
    };

    lastScrollYRef.current = getClampedScrollY();
    scrollDeltaRef.current = 0;
    if (lastScrollYRef.current <= HEADER_REVEAL_Y) applyVisibility(true);

    const update = () => {
      rafRef.current = null;

      // El panel de producto bloquea el body con position: fixed, lo que
      // reinicia window.scrollY a 0. Ignora esos eventos para conservar el
      // estado que corresponde a la posición real al cerrarlo.
      if (document.body.style.position === "fixed") return;

      const currentScrollY = getClampedScrollY();
      const delta = currentScrollY - lastScrollYRef.current;
      lastScrollYRef.current = currentScrollY;

      if (delta === 0) return;

      if (currentScrollY <= HEADER_REVEAL_Y) {
        scrollDeltaRef.current = 0;
        applyVisibility(true);
        return;
      }

      // Acumula el movimiento en una dirección y lo reinicia al invertirse,
      // para que solo el scroll deliberado lo oculte o lo muestre.
      if (delta > 0) {
        scrollDeltaRef.current =
          scrollDeltaRef.current > 0 ? scrollDeltaRef.current + delta : delta;
        if (scrollDeltaRef.current >= HEADER_DIRECTION_THRESHOLD) {
          scrollDeltaRef.current = 0;
          applyVisibility(false);
        }
      } else {
        scrollDeltaRef.current =
          scrollDeltaRef.current < 0 ? scrollDeltaRef.current + delta : delta;
        if (scrollDeltaRef.current <= -HEADER_DIRECTION_THRESHOLD) {
          scrollDeltaRef.current = 0;
          applyVisibility(true);
        }
      }
    };

    // Un solo listener pasivo mientras vive el componente; el trabajo se
    // agrupa a una actualización por cuadro y el estado solo cambia cuando el
    // encabezado realmente debe ocultarse o mostrarse.
    const handleScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [pathname]);

  // Al cambiar de ruta la nueva página debe empezar con el header visible.
  useEffect(() => {
    visibleRef.current = true;
    setIsVisible(true);
    lastScrollYRef.current = 0;
    scrollDeltaRef.current = 0;
  }, [pathname]);

  // El encabezado publica su alto real (incluida la safe area) para que lo que
  // se pega debajo sepa dónde empezar y no quede tapado al reaparecer.
  useEffect(() => {
    const element = headerRef.current;
    if (!element) return;
    const publish = () => {
      const height = isVisible ? element.offsetHeight : 0;
      document.documentElement.style.setProperty("--app-header-h", `${height}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isVisible]);

  const shouldShowManagerIcon =
    isHydrated &&
    isLoaded &&
    Boolean(user) &&
    ownedStores.length > 0;

  // Ocultar header en modo mandados: ese flujo usa su propia superficie.
  const isMandadoMode = pathname === "/" && searchParams?.get("service") === "mandado";
  const showMobileLocation =
    pathname === "/" && isHydrated && isLoaded && Boolean(user);

  if (isMandadoMode) {
    return null;
  }

  // La búsqueda se resuelve explícitamente con el router. Así el icono busca
  // igual con click o toque aunque el navegador no envíe el formulario al
  // pulsar el botón (pasa en algunos móviles); Enter usa el mismo camino.
  const runSearch = () => {
    const term = searchInputRef.current?.value.trim() ?? "";
    router.push(term ? `/search?query=${encodeURIComponent(term)}` : "/search");
  };

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 z-50 w-full border-b border-gray-100 bg-white px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] transition-transform duration-300 ease-in-out motion-reduce:transition-none ${
        showMobileLocation ? "block" : "hidden lg:block"
      } ${isVisible ? "translate-y-0" : "-translate-y-full"}`}
    >
      <div className="mx-auto w-full max-w-7xl">
        <div className="hidden min-h-11 w-full items-center gap-2 sm:gap-3 lg:flex">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-2"
            aria-label="ElMenu"
          >
            <span className="relative flex h-10 w-10 items-center justify-center">
              <Image
                src="/logomenu.svg"
                alt="ElMenu Logo"
                width={40}
                height={40}
                className="h-8 w-8"
                priority
              />
            </span>
            <span className="hidden items-center justify-center xl:flex">
              <Image
                src="/logo.png"
                alt="ElMenu Logo"
                width={150}
                height={60}
                className="h-auto w-[140px]"
                priority
              />
            </span>
          </Link>

          <div className="min-w-0 flex-1 lg:flex lg:justify-center">
            <Form
              action="/search"
              className="w-full lg:max-w-md xl:max-w-xl"
              onSubmit={(event) => {
                event.preventDefault();
                runSearch();
              }}
            >
              <div className="relative w-full">
                <input
                  ref={searchInputRef}
                  type="text"
                  name="query"
                  placeholder="Buscar productos"
                  aria-label="Buscar productos"
                  className="h-10 w-full min-w-0 rounded-full border border-gray-200 bg-gray-50 pl-4 pr-10 text-sm font-medium text-[#09193B] placeholder:text-gray-500 transition focus:border-[#eb1901] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#eb1901]/15 sm:h-11"
                />
                <button
                  type="submit"
                  aria-label="Buscar"
                  onClick={(event) => {
                    event.preventDefault();
                    runSearch();
                  }}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-full text-[#eb1901]"
                >
                  <SearchIcon className="h-5 w-5" />
                </button>
              </div>
            </Form>
          </div>

          {/* Acciones de escritorio. En móvil viven en la tab bar inferior. */}
          <nav
            aria-label="Acciones principales"
            className="hidden shrink-0 items-center gap-2 lg:flex"
          >
            <Link
              href="/basket"
              className="relative flex h-10 items-center gap-2 rounded-full bg-[#09193B] px-4 text-sm font-bold text-white transition hover:bg-[#132a5c]"
              aria-label="Ver carrito"
            >
              <TrolleyIcon className="h-5 w-5" />
              <span>Carrito</span>
              {isHydrated && itemCount !== 0 && (
                <span
                  key={itemCount}
                  className="cart-count-pop absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#eb1901] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
                >
                  {itemCount > 99 ? "99+" : itemCount}
                </span>
              )}
            </Link>

            <Link
              href="/orders"
              className="flex h-10 items-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-sm font-bold text-[#09193B] transition hover:border-[#09193B]"
              aria-label="Pedidos"
            >
              <PackageIcon className="h-5 w-5" />
              <span>Pedidos</span>
            </Link>

            {shouldShowManagerIcon ? (
              <Link
                href="/dashboard"
                className="flex h-10 items-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-sm font-bold text-[#09193B] transition hover:border-[#09193B]"
                aria-label="Panel del restaurante"
              >
                <LayoutDashboard className="h-5 w-5" />
                <span>Mi tienda</span>
              </Link>
            ) : null}

            {/* El JS de Clerk carga de forma asíncrona: se renderiza solo tras
                el montaje para evitar hydration mismatches. */}
            {isHydrated && (
              <ClerkLoaded>
                {user ? (
                  <div className="flex h-10 w-10 items-center justify-center">
                    <UserButton>
                      <UserButton.MenuItems>
                        <UserButton.Link
                          label="Mi perfil"
                          labelIcon={<UserRound className="h-4 w-4" />}
                          href="/mi-perfil"
                        />
                      </UserButton.MenuItems>
                    </UserButton>
                  </div>
                ) : (
                  <SignInButton mode="modal">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-6 w-6 text-[#09193B]"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      role="img"
                      aria-label="Iniciar sesión"
                    >
                      <path d="M12 12c2.7 0 5-2.3 5-5s-2.3-5-5-5-5 2.3-5 5 2.3 5 5 5zm0 2c-3.3 0-10 1.7-10 5v3h20v-3c0-3.3-6.7-5-10-5z" />
                    </svg>
                  </SignInButton>
                )}
              </ClerkLoaded>
            )}
          </nav>

        </div>

        {pathname === "/" && isHydrated && isLoaded && user && (
          <div className="mt-1 min-w-0 lg:mt-1.5">
            <AddressPicker userId={user.id} />
          </div>
        )}
      </div>
    </header>
  );
}

export default Header;
