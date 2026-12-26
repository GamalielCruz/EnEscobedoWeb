"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  coverImageUrl,
  coverIsSuper = false,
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
  const [filterBarHeight, setFilterBarHeight] = useState(58);
  const filterBarRef = useRef<HTMLDivElement>(null);
  const coverReplicaRef = useRef<HTMLDivElement>(null);
  // Momento hasta el que el espía de scroll no debe reaccionar (mientras dura
  // el desplazamiento animado a una sección elegida con el filtro).
  const spyPausedUntil = useRef(0);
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

  // Topes de scroll por filtro: la página se detiene al inicio de cada
  // categoría (scroll-snap suave) para ver primero una y luego la siguiente.
  useEffect(() => {
    if (enableCatalogFallback) return;
    const root = document.documentElement;
    const previous = root.style.scrollSnapType;
    root.style.scrollSnapType = "y proximity";
    return () => {
      root.style.scrollSnapType = previous;
    };
  }, [enableCatalogFallback, sectionKey]);

  // Detecta cuándo la barra de categorías ya se pegó arriba para reservar el
  // lugar del botón de inicio y que se vea integrado a la barra.
  useEffect(() => {
    const bar = filterBarRef.current;
    if (!bar) return;
    let frame = 0;

    const check = () => {
      frame = 0;
      const headerHeight =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(
            HEADER_VAR
          )
        ) || 0;
      const stuck = bar.getBoundingClientRect().top <= headerHeight + 0.5;
      setIsFilterStuck(stuck);

      // Cuánto scroll hace falta para pegar la barra (más un margen corto) y
      // cuánto falta para alcanzarlo. La posición normal de la barra se lee
      // con offsetTop, que no cambia cuando la barra está sticky.
      let barDocTop = 0;
      for (
        let node: HTMLElement | null = bar;
        node;
        node = node.offsetParent as HTMLElement | null
      ) {
        barDocTop += node.offsetTop;
      }
      const needed = Math.max(barDocTop - headerHeight + 8, 0);
      // Se descuenta el espacio extra ya aplicado para que el cálculo no
      // oscile entre agregarlo y quitarlo.
      const baseMaxScroll =
        document.documentElement.scrollHeight -
        window.innerHeight -
        extraBottomRef.current;
      const shortfall = Math.max(Math.round(needed - baseMaxScroll), 0);
      if (shortfall !== extraBottomRef.current) {
        extraBottomRef.current = shortfall;
        setExtraBottom(shortfall);
      }

      // La réplica de la portada acompaña el scroll igual que la portada real
      // y se detiene cuando solo queda visible su franja inferior, así el
      // cambio de fondo detrás del botón y de la barra no salta.
      const replica = coverReplicaRef.current;
      if (!replica) return;
      const cover = document.querySelector<HTMLElement>("[data-store-cover]");
      if (!cover) return;
      const coverRect = cover.getBoundingClientRect();
      const barHeight = bar.offsetHeight;
      replica.style.height = `${coverRect.height}px`;
      const maxOffset = Math.max(coverRect.height - barHeight, 0);
      const offset = Math.min(
        Math.max(headerHeight - coverRect.top, 0),
        maxOffset
      );
      replica.style.transform = `translateY(${-offset}px)`;

      // Mientras la portada real ocupa la franja, la réplica no se pinta: así
      // el título y el logo se ven enteros. Cuando la portada ya salió, la
      // réplica (su parte inferior) aparece con un fundido corto.
      const overlapStrip =
        coverRect.bottom > headerHeight &&
        coverRect.top < headerHeight + barHeight;
      const pastCover = headerHeight - coverRect.bottom;
      replica.style.opacity = overlapStrip
        ? "0"
        : `${Math.min(Math.max(pastCover / 60, 0), 1)}`;
    };

    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(check);
    };

    check();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style"],
    });
    const bodyObserver = new ResizeObserver(schedule);
    bodyObserver.observe(document.body);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
      bodyObserver.disconnect();
    };
  }, []);

  // Alto real de la barra para que la franja de portada que queda detrás
  // tenga exactamente su tamaño.
  useEffect(() => {
    const bar = filterBarRef.current;
    if (!bar) return;
    const update = () => setFilterBarHeight(bar.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => observer.disconnect();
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

    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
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
        : null;
    const productImageSrc = hasSanityImage
      ? urlFor(product.image as NonNullable<Product["image"]>).width(400).height(400).url()
      : fallbackImageUrl;
    const usesGeneratedImage = !hasSanityImage && Boolean(fallbackImageUrl);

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
    <div className="py-6 pb-24">
      {/* Ventana fija a la portada: muestra la misma franja que la portada
          real a la altura del botón de inicio y de la barra de filtros, y se
          queda en la parte inferior de la portada cuando esta ya salió. */}
      {coverImageUrl ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 z-20 mx-auto w-full max-w-7xl overflow-hidden"
          style={{
            top: `var(${HEADER_VAR}, ${DEFAULT_HEADER_PX}px)`,
            height: filterBarHeight,
          }}
        >
          <div
            ref={coverReplicaRef}
            className={cn("relative w-full", coverIsSuper && "bg-[#c0392b]")}
          >
            <div
              className="absolute inset-0 bg-cover bg-center"
              style={{
                backgroundImage: `url("${coverImageUrl}")`,
                opacity: coverIsSuper ? 0.3 : 1,
              }}
            />
            {!coverIsSuper ? (
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
            ) : null}
          </div>
        </div>
      ) : null}
      <StoreHomeDock isStuck={isFilterStuck} />
      {/* Filtro de categorías: pegado justo debajo del encabezado (cuyo alto
          llega por --app-header-h) para que se vea cambiar solo mientras se
          baja por las secciones. */}
      <div
        ref={filterBarRef}
        data-category-filter
        className={cn(
          "sticky z-30 flex min-h-12 items-center border-b border-gray-200/60 bg-white/45 backdrop-blur-md transition-[top] duration-300 ease-in-out motion-reduce:transition-none"
        )}
        style={{ top: `var(${HEADER_VAR}, ${DEFAULT_HEADER_PX}px)` }}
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
                style={{
                  scrollSnapAlign: "start",
                  scrollSnapStop: "normal",
                  // Deja el inicio de la sección justo debajo de la barra.
                  scrollMarginTop:
                    "calc(var(--app-header-h, 0px) + 3rem)",
                }}
              >
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {section.products.map(renderProduct)}
                </div>
              </section>
            ))
          )}
        </div>
      )}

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
