"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { urlFor } from "@/sanity/lib/image";
import { CategoryFilter } from "@/components/ui/category-filter";
import { SuperCategoryFilter } from "@/components/ui/super-category-filter";
import PasillosModal from "@/components/PasillosModal";
import ProductSidebar from "@/components/ProductSidebar";
import ProductCounter from "@/components/ProductCounter";
import MiniBasket from "@/components/MiniBasket";
import { StoreHomeDock } from "@/components/StoreHomeDock";
import { orderProducts } from "@/lib/product-order";
import { getMenuProductImageUrl } from "@/lib/menu-product-images";
import { cn } from "@/lib/utils";
import {
  getPrimaryProductCategoryName,
  getRetailProductImageUrl,
} from "@/lib/retail-product-images";
import type { Product as SanityProduct } from "@/sanity.types";

interface Category {
  _id: string;
  title?: string;
  name?: string;
  slug?: {
    current?: string;
  };
}

interface Product {
  _id: string;
  name?: string;
  slug?: {
    current?: string;
  };
  image?: {
    asset?: {
      _ref?: string;
    };
  } | null;
  price?: number;
  stock?: number;
  description?: unknown;
  categories?: Array<{
    _id: string;
    name?: string;
    title?: string;
    slug?: {
      current?: string;
    };
  }>;
  optionGroups?: Array<{
    title?: string;
    description?: string;
    required?: boolean;
    selectionType?: "single" | "multiple";
    options?: Array<{
      label?: string;
      description?: string;
      priceDelta?: number;
      isDefault?: boolean;
    }>;
  }>;
}

interface StoreProductsClientProps {
  storeId: string;
  products: Product[];
  categories: Category[];
  categoryProductOrders: Record<string, string[]>;
  highlightedProductSlug?: string;
  coverImageUrl?: string | null;
  coverIsSuper?: boolean;
  children?: ReactNode;
}

// Productos que no pertenecen a ninguna categoría listada.
const OTHER_SECTION_ID = "otros";
// El encabezado del sitio publica su alto en esta variable (0 cuando está
// oculto), así la barra de categorías se pega justo debajo de él.
const HEADER_VAR = "--app-header-h";
const DEFAULT_HEADER_PX = 57;

export function StoreProductsClient({
  storeId,
  products,
  categories,
  categoryProductOrders,
  highlightedProductSlug,
  children,
}: StoreProductsClientProps) {
  // Categoría activa: en tienda normal la mueve el scroll; en el catálogo
  // (súper) sigue siendo el filtro que recorta la lista.
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isPasillosOpen, setIsPasillosOpen] = useState(false);
  const [dismissedHighlightedSlug, setDismissedHighlightedSlug] = useState<string | null>(null);
  const [isFilterStuck, setIsFilterStuck] = useState(false);
  // Espacio extra al final en tiendas con pocos productos: garantiza que la
  // página alcance a hacer scroll hasta pegarla arriba y completar la
  // transición de la portada, aunque después no haya más contenido.
  const [extraBottom, setExtraBottom] = useState(0);
  const extraBottomRef = useRef(0);
  const filterBarRef = useRef<HTMLDivElement>(null);
  const heroPanelRef = useRef<HTMLDivElement>(null);
  // Momento hasta el que el espía de scroll no debe reaccionar (mientras dura
  // el desplazamiento animado a una sección elegida con el filtro).
  const spyPausedUntil = useRef(0);
  // Pausa para los topes mientras hay un desplazamiento programado.
  const snapPauseUntil = useRef(0);
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const enableCatalogFallback =
    storeId === "abarrotes-pilot" || pathname?.startsWith("/super") === true;

  // Catálogo: filtrar productos según la categoría seleccionada.
  const filteredProducts = selectedCategory
    ? orderProducts(
        products.filter((product) =>
          product.categories?.some((cat) => cat._id === selectedCategory)
        ),
        categoryProductOrders[selectedCategory] ?? []
      )
    : products;

  // Obtener el nombre de la categoría seleccionada
  const selectedCategoryName = selectedCategory
    ? String(categories.find((cat) => cat._id === selectedCategory)?.title ||
       categories.find((cat) => cat._id === selectedCategory)?.name ||
       "Sin categoría")
    : "Todo";

  // Tienda normal: todos los productos visibles, agrupados por categoría en el
  // mismo orden del filtro. El filtro ya no recorta: solo navega.
  const sections = useMemo(() => {
    const knownIds = new Set(categories.map((category) => category._id));
    const list = categories
      .map((category) => ({
        id: category._id,
        title: String(category.title || category.name || "Sin categoría"),
        products: orderProducts(
          products.filter((product) =>
            product.categories?.some((cat) => cat._id === category._id)
          ),
          categoryProductOrders[category._id] ?? []
        ),
      }))
      .filter((section) => section.products.length > 0);

    const withoutCategory = products.filter(
      (product) => !product.categories?.some((cat) => knownIds.has(cat._id))
    );
    if (withoutCategory.length > 0) {
      list.push({ id: OTHER_SECTION_ID, title: "Otros", products: withoutCategory });
    }
    return list;
  }, [categories, products, categoryProductOrders]);

  const sectionKey = sections.map((section) => section.id).join("|");

  // Topes suaves por categoría: al terminar un scroll del usuario, si quedó
  // cerca del inicio de una sección, se acomoda ahí. Solo busca en la
  // dirección en la que iba, así un scroll ligero no regresa al tope anterior.
  useEffect(() => {
    if (enableCatalogFallback) return;
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>("[data-category-section]")
    );
    if (nodes.length === 0) return;
    let lastY = window.scrollY;
    let restY = window.scrollY;
    let direction: 1 | -1 = 1;
    let timer = 0;

    const getStops = () => {
      const headerHeight =
        document.querySelector<HTMLElement>("main > header")?.offsetHeight ?? 0;
      const barHeight = filterBarRef.current?.offsetHeight ?? 48;
      return nodes.map((node) => {
        const docTop = node.getBoundingClientRect().top + window.scrollY;
        return Math.max(docTop - headerHeight - barHeight, 0);
      });
    };

    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) > 1) {
        direction = y > lastY ? 1 : -1;
        lastY = y;
      }
      if (timer) window.clearTimeout(timer);
      if (Date.now() < snapPauseUntil.current) {
        restY = y;
        return;
      }
      timer = window.setTimeout(() => {
        timer = 0;
        if (Date.now() < snapPauseUntil.current) return;
        const current = window.scrollY;
        // Un scroll muy corto no se corrige: deja mover la página con calma.
        const moved = Math.abs(current - restY);
        restY = current;
        if (moved < 40) return;
        const maxScroll = Math.max(
          document.documentElement.scrollHeight - window.innerHeight,
          0
        );
        const threshold = Math.max(window.innerHeight * 0.25, 72);
        let target: number | null = null;
        let bestDistance = Infinity;
        for (const stop of getStops()) {
          const snapped = Math.min(stop, maxScroll);
          // Solo se busca un tope hacia donde va el scroll; así un gesto
          // ligero nunca regresa al tope anterior.
          if (direction === 1 && snapped < current - 1) continue;
          if (direction === -1 && snapped > current + 1) continue;
          const distance = Math.abs(snapped - current);
          if (distance < bestDistance) {
            bestDistance = distance;
            target = snapped;
          }
        }
        if (target === null || bestDistance <= 1 || bestDistance > threshold) {
          return;
        }
        snapPauseUntil.current = Date.now() + 800;
        window.scrollTo({ top: target, behavior: "smooth" });
      }, 140);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, [enableCatalogFallback, sectionKey]);

  // Portada, franja y barra de categorías forman un solo bloque sticky. El
  // bloque se contrae visualmente desde su altura completa hasta la altura de
  // la barra; la barra siempre queda pegada a su borde inferior y la portada
  // termina detrás de ella. El alto de la página no cambia: solo se animan
  // posición, recorte y opacidad para no recalcular el diseño en cada cuadro.
  useEffect(() => {
    const panel = heroPanelRef.current;
    const bar = filterBarRef.current;
    if (!panel || !bar) return;
    let frame = 0;
    let needsMeasure = true;
    let measured = false;
    let lastT = -1;
    let lastStuck = false;
    let cover: HTMLElement | null = null;
    let info: HTMLElement | null = null;
    let coverContent: HTMLElement | null = null;
    let coverNatural = 0;
    let infoNatural = 0;
    let barHeight = 48;

    panel.style.pointerEvents = "none";
    bar.style.pointerEvents = "auto";

    const measure = () => {
      cover = panel.querySelector<HTMLElement>("[data-store-cover]");
      info = panel.querySelector<HTMLElement>("[data-store-info]");
      coverContent = panel.querySelector<HTMLElement>(
        "[data-store-cover-content]"
      );
      if (!cover) return false;
      barHeight = bar.offsetHeight || 48;
      panel.style.paddingBottom = barHeight === 48 ? "" : `${barHeight}px`;
      coverNatural = cover.offsetHeight;
      infoNatural = info?.offsetHeight ?? 0;
      cover.style.pointerEvents = "none";
      lastT = -1;
      return coverNatural > 0;
    };

    const apply = (t: number) => {
      if (!cover) return;
      const travel = coverNatural + infoNatural;
      const coverHeight = coverNatural + (barHeight - coverNatural) * t;
      const coverCut = Math.max(coverNatural - coverHeight, 0);
      const infoAvailable = Math.max(travel * (1 - t) - coverHeight, 0);
      const infoCut = Math.max(infoNatural - infoAvailable, 0);

      // La portada se recorta desde abajo y su contenido sube la mitad del
      // recorte para seguir centrado, igual que si se redujera su altura.
      cover.style.clipPath =
        t === 0 ? "" : `inset(0px 0px ${coverCut.toFixed(2)}px 0px)`;
      if (coverContent) {
        coverContent.style.transform =
          t === 0
            ? ""
            : `translate3d(0, ${(-coverCut / 2).toFixed(2)}px, 0)`;
      }

      // La franja sube lo que se recortó la portada y se recorta por abajo.
      if (info) {
        info.style.transform =
          t === 0 ? "" : `translate3d(0, ${(-coverCut).toFixed(2)}px, 0)`;
        info.style.clipPath =
          t === 0 ? "" : `inset(0px 0px ${infoCut.toFixed(2)}px 0px)`;
      }

      // La barra acompaña el borde inferior visual del bloque.
      bar.style.transform =
        t === 0 ? "" : `translate3d(0, ${(-travel * t).toFixed(2)}px, 0)`;

      // Un solo desvanecido para el contenido de la portada y la franja.
      const fade = Math.min(t / 0.4, 1);
      const visibility = 1 - fade * fade * (3 - 2 * fade);
      if (coverContent) {
        coverContent.style.opacity = `${visibility}`;
        coverContent.style.pointerEvents = visibility > 0.5 ? "auto" : "none";
      }
      if (info) {
        info.style.opacity = `${visibility}`;
        info.style.pointerEvents = visibility > 0.5 ? "auto" : "none";
      }

      // El botón de inicio se integra a la barra cuando la barra ya está a la
      // altura de la base del botón (48 px debajo del encabezado).
      const threshold = travel > 0 ? 1 - 48.5 / travel : 1;
      const stuck = t >= Math.min(Math.max(threshold, 0), 1);
      if (stuck !== lastStuck) {
        lastStuck = stuck;
        setIsFilterStuck(stuck);
      }
    };

    const check = () => {
      frame = 0;
      if (needsMeasure || !measured) {
        if (!measure()) return;
        needsMeasure = false;
        measured = true;

        const travel = Math.max(coverNatural + infoNatural, 1);
        // En tiendas cortas hace falta scroll suficiente para completar la
        // contracción aunque se acabe la lista de productos. Solo se mide al
        // cargar o cambiar el contenido, no en cada cuadro de scroll.
        const baseMaxScroll =
          document.documentElement.scrollHeight -
          window.innerHeight -
          extraBottomRef.current;
        const shortfall = Math.max(Math.round(travel - baseMaxScroll), 0);
        if (shortfall !== extraBottomRef.current) {
          extraBottomRef.current = shortfall;
          setExtraBottom(shortfall);
        }
      }
      if (!cover) return;

      const travel = Math.max(coverNatural + infoNatural, 1);
      const t = Math.min(Math.max(window.scrollY / travel, 0), 1);
      if (Math.abs(t - lastT) < 0.0001) return;
      lastT = t;
      apply(t);
    };

    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(check);
    };
    const remeasure = () => {
      needsMeasure = true;
      schedule();
    };

    check();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", remeasure);
    // El estado de entrega carga después del primer render y puede cambiar
    // el alto de la franja. Solo se observan los contenidos interiores para
    // recalcular el alto natural cuando de verdad cambian.
    const contentObserver = new ResizeObserver(remeasure);
    const infoContent = panel.querySelector<HTMLElement>(
      "[data-store-info] [data-store-info-content]"
    );
    if (infoContent) contentObserver.observe(infoContent);
    const coverContentEl = panel.querySelector<HTMLElement>(
      "[data-store-cover-content]"
    );
    if (coverContentEl) contentObserver.observe(coverContentEl);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", remeasure);
      contentObserver.disconnect();
    };
  }, []);

  // Auto-selección: la categoría de la sección que está cruzando la parte
  // superior de la pantalla queda marcada en el filtro.
  useEffect(() => {
    if (enableCatalogFallback) return;
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>("[data-category-section]")
    );
    if (nodes.length === 0) return;

    const update = () => {
      if (Date.now() < spyPausedUntil.current) return;
      const marker = window.innerHeight * 0.3;
      let current = nodes[0].dataset.categorySection ?? null;
      for (const node of nodes) {
        if (node.getBoundingClientRect().top - marker > 0) break;
        current = node.dataset.categorySection ?? current;
      }

      // Al final de la página la última sección puede quedar por debajo del
      // marcador; si ya no se puede bajar más, esa es la activa.
      const atBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 2;
      if (atBottom) {
        current = nodes[nodes.length - 1].dataset.categorySection ?? current;
      }

      setSelectedCategory((previous) => (previous === current ? previous : current));
    };

    // Se calcula como máximo una vez por cuadro, no en cada evento de scroll.
    let spyFrame = 0;
    const schedule = () => {
      if (spyFrame) return;
      spyFrame = requestAnimationFrame(() => {
        spyFrame = 0;
        update();
      });
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (spyFrame) cancelAnimationFrame(spyFrame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [enableCatalogFallback, sectionKey]);

  const handleCategorySelect = useCallback(
    (categoryId: string | null) => {
      if (!categoryId) return;
      if (enableCatalogFallback) {
        setSelectedCategory(categoryId);
        return;
      }
      const target = document.querySelector<HTMLElement>(
        `[data-category-section="${categoryId}"]`
      );
      if (!target) return;
      spyPausedUntil.current = Date.now() + 1200;
      snapPauseUntil.current = Date.now() + 1500;
      setSelectedCategory(categoryId);
      // Descuenta el encabezado visible y la propia barra de categorías para
      // que el inicio de la sección quede justo debajo.
      const headerHeight =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(HEADER_VAR)
        ) || DEFAULT_HEADER_PX;
      const filterHeight =
        document.querySelector<HTMLElement>("[data-category-filter]")?.offsetHeight ?? 50;
      const top =
        target.getBoundingClientRect().top + window.scrollY - headerHeight - filterHeight;
      window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
    },
    [enableCatalogFallback]
  );

  const openProduct = (product: Product) => {
    setSelectedProduct(product);
    setIsSidebarOpen(true);
  };

  const handleCloseSidebar = useCallback(() => {
    setIsSidebarOpen(false);
    if (highlightedProductSlug) {
      setDismissedHighlightedSlug(highlightedProductSlug);
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      params.delete("product");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname ?? "/", { scroll: false });
    }
    setTimeout(() => setSelectedProduct(null), 300);
  }, [highlightedProductSlug, pathname, router, searchParams]);

  const highlightedProduct = highlightedProductSlug
    && highlightedProductSlug !== dismissedHighlightedSlug
    ? products.find((product) => product.slug?.current === highlightedProductSlug)
    : null;

  useEffect(() => {
    if (highlightedProduct && !selectedProduct) {
      setSelectedProduct(highlightedProduct);
      setIsSidebarOpen(true);
    }
  }, [highlightedProduct, selectedProduct]);

  useEffect(() => {
    if (!highlightedProductSlug) {
      setDismissedHighlightedSlug(null);
    }
  }, [highlightedProductSlug]);

  useEffect(() => {
    if (!highlightedProductSlug) return;
    const el = document.querySelector(
      `[data-product-slug="${highlightedProductSlug}"]`
    ) as HTMLElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightedProductSlug]);

  const renderProduct = (product: Product) => {
    const isOutOfStock = product.stock != null && product.stock <= 0;
    const hasSanityImage = Boolean(product.image?.asset?._ref);
    const fallbackImageUrl =
      !hasSanityImage && enableCatalogFallback
        ? getRetailProductImageUrl({
            productName: product.name,
            categoryName: getPrimaryProductCategoryName(product.categories),
          })
        : !hasSanityImage
          ? getMenuProductImageUrl({
              productName: product.name,
              productSlug: product.slug?.current,
            })
          : null;
    const productImageSrc = hasSanityImage
      ? urlFor(product.image as NonNullable<Product["image"]>).width(400).height(400).url()
      : fallbackImageUrl;
    const usesGeneratedImage = enableCatalogFallback && !hasSanityImage && Boolean(fallbackImageUrl);

    return (
      <div
        key={product._id}
        className="group relative cursor-pointer"
        data-product-slug={product.slug?.current || ""}
      >
        <button
          type="button"
          className="absolute inset-0 z-[1] rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5bb800]"
          onClick={() => openProduct(product)}
          aria-label={`Ver ${product.name || "producto"}`}
        />
        <div className="relative mb-2 aspect-square overflow-hidden rounded-2xl bg-white shadow-lg">
          {productImageSrc ? (
            <Image
              src={productImageSrc}
              alt={product.name || "Producto"}
              fill
              className={`transition-transform duration-200 group-hover:scale-105 ${
                usesGeneratedImage ? "object-contain bg-white p-4" : "object-cover"
              }`}
              sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
              unoptimized={usesGeneratedImage}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-gray-400">
              Sin imagen
            </div>
          )}
          {isOutOfStock && (
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
              <span className="text-white text-xs font-semibold">
                Agotado
              </span>
            </div>
          )}
          {!isOutOfStock && (
            <ProductCounter
              product={product}
              onOpenSidebar={() => {
                setSelectedProduct(product);
                setIsSidebarOpen(true);
              }}
            />
          )}
        </div>
        <div>
          <p className="line-clamp-2 text-sm font-medium text-gray-900">
            {product.name}
          </p>
          <p className="mt-1 text-sm font-semibold text-gray-900">
            $
            {typeof product.price === "number"
              ? product.price.toFixed(2)
              : "0.00"}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="pb-24">
      <StoreHomeDock isStuck={isFilterStuck} />
      {/* Portada, franja y barra de filtro: un solo bloque sticky que se
          contrae y deja la portada detrás de la barra. */}
      <div
        ref={heroPanelRef}
        data-store-hero-panel
        className="sticky z-30 pb-12"
        style={{ top: `var(${HEADER_VAR}, ${DEFAULT_HEADER_PX}px)` }}
      >
        {children}
        <div
          ref={filterBarRef}
          data-category-filter
          className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex min-h-12 items-center border-b border-gray-200/60 bg-white/95"
        >
        <div className="flex w-full items-center">
          <div
            aria-hidden="true"
            className={cn(
              "shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out motion-reduce:transition-none",
              isFilterStuck ? "w-12" : "w-0"
            )}
          />
          <div className="min-w-0 flex-1">
            {enableCatalogFallback ? (
              <SuperCategoryFilter
                categories={categories}
                selectedCategory={selectedCategory || ""}
                onCategoryChange={setSelectedCategory}
              />
            ) : (
              <CategoryFilter
                categories={categories}
                selectedCategory={selectedCategory || ""}
                onCategoryChange={handleCategorySelect}
              />
            )}
          </div>
        </div>
        </div>
      </div>

      <div>
      {enableCatalogFallback ? (
        <>
          {/* Título de sección */}
          <div className="mb-6 mt-6 px-4">
            <h2 className="text-2xl font-bold text-gray-900">
              {selectedCategoryName}
            </h2>
          </div>

          {/* Productos */}
          <div className="px-4">
            {filteredProducts.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-500">
                  {selectedCategory
                    ? "No hay productos en esta categoría"
                    : "No hay productos disponibles en esta tienda"}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {filteredProducts.map(renderProduct)}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="px-4">
          {sections.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-gray-500">No hay productos disponibles en esta tienda</p>
            </div>
          ) : (
            // Sin títulos de sección: la categoría activa se lee solo en el
            // filtro, que queda pegado arriba.
            sections.map((section) => (
              <section
                key={section.id}
                data-category-section={section.id}
                aria-label={section.title}
                className="mb-6 pt-4"
              >
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {section.products.map(renderProduct)}
                </div>
              </section>
            ))
          )}
        </div>
      )}
      </div>

      {/* ProductSidebar */}
      {selectedProduct && (
        <ProductSidebar
          product={selectedProduct as unknown as SanityProduct}
          storeId={storeId}
          enableCatalogFallback={enableCatalogFallback}
          isOpen={isSidebarOpen}
          onClose={handleCloseSidebar}
        />
      )}

      {/* Espacio para completar el scroll de la transición en tiendas cortas */}
      {extraBottom > 0 ? (
        <div aria-hidden="true" style={{ height: extraBottom }} />
      ) : null}

      {/* MiniBasket persistente */}
      <MiniBasket />

      {/* Botón Pasillos - solo para super/retail */}
      {enableCatalogFallback && categories.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setIsPasillosOpen(true)}
            className="fixed bottom-24 right-4 z-40 flex h-14 w-14 flex-col items-center justify-center rounded-full bg-gray-900 text-white shadow-xl hover:bg-gray-800 active:scale-95 transition-all"
            aria-label="Ver pasillos"
          >
            <span className="text-lg leading-none">🛒</span>
            <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wide leading-none">
              Pasillos
            </span>
          </button>

          <PasillosModal
            isOpen={isPasillosOpen}
            onClose={() => setIsPasillosOpen(false)}
            categories={categories}
            onCategorySelect={setSelectedCategory}
          />
        </>
      )}
    </div>
  );
}
