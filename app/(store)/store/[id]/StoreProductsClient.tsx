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
  const filterBarRef = useRef<HTMLDivElement>(null);
  const heroPanelRef = useRef<HTMLDivElement>(null);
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

  // La barra de categorías es sticky nativa: se pega arriba cuando la
  // portada y la franja terminan de pasar. El botón de inicio cambia su
  // aspecto cuando la barra llega a su base (48 px). Se mide una sola vez
  // (y al cambiar el alto del contenido) sin leer layout en cada scroll.
  useEffect(() => {
    const bar = filterBarRef.current;
    const panel = heroPanelRef.current;
    if (!bar || !panel) return;
    let frame = 0;
    let stuckAt = Infinity;
    let stuck = false;
    const measure = () => {
      const headerValue = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(HEADER_VAR)
      );
      const headerPx = Number.isFinite(headerValue) ? headerValue : DEFAULT_HEADER_PX;
      const marginTop = parseFloat(getComputedStyle(bar).marginTop) || 0;
      // La portada no es sticky: su posición en el documento no cambia con el
      // scroll. La barra arranca en su borde inferior más su margen (negativo
      // en el súper), aunque ya esté pegada; el offsetTop de la barra sticky
      // sí incluye el desplazamiento y no sirve para medir.
      let panelBottom = panel.offsetHeight;
      let node: HTMLElement | null = panel;
      while (node) {
        panelBottom += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      const barTop = panelBottom + marginTop;
      // El dock ocupa 48 px justo debajo del encabezado: la barra lo alcanza
      // cuando su borde superior llega a headerPx + 48.
      stuckAt = barTop - headerPx - 48.5;
    };
    const update = () => {
      frame = 0;
      const next = window.scrollY >= stuckAt;
      if (next === stuck) return;
      stuck = next;
      setIsFilterStuck(next);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };
    const remeasure = () => {
      measure();
      schedule();
    };
    measure();
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", remeasure);
    const observer = new ResizeObserver(remeasure);
    observer.observe(panel);
    observer.observe(bar);
    // El encabezado publica su alto en HEADER_VAR; si cambia (hidratación,
    // resize o mostrarse/ocultarse) hay que recalcular el umbral.
    const headerObserver = new MutationObserver(remeasure);
    headerObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style"],
    });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", remeasure);
      observer.disconnect();
      headerObserver.disconnect();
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
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const tops = nodes.map(
        (node) => node.getBoundingClientRect().top + window.scrollY
      );
      const lastThreshold = Math.max(0, tops[tops.length - 1] - marker);
      // Si la última sección no alcanza a llegar al marcador (por ejemplo,
      // una primera categoría muy larga en una página corta), se reparten las
      // secciones en el recorrido real de scroll para que el filtro avance
      // por todas al bajar en vez de saltar solo al final.
      const scale = lastThreshold > maxScroll ? maxScroll / lastThreshold : 1;
      let current = nodes[0].dataset.categorySection ?? null;
      for (let i = 0; i < nodes.length; i++) {
        const threshold = Math.max(0, tops[i] - marker) * scale;
        if (window.scrollY + 0.5 < threshold) break;
        current = nodes[i].dataset.categorySection ?? current;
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
      setSelectedCategory(categoryId);
      // Descuenta el encabezado visible y la propia barra de categorías para
      // que el inicio de la sección quede justo debajo.
      const headerValue = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(HEADER_VAR)
      );
      const headerHeight = Number.isFinite(headerValue) ? headerValue : DEFAULT_HEADER_PX;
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
      {/* Portada y franja en el flujo normal: se desplazan con la página,
          sin recortes ni animación por JavaScript. */}
      <div ref={heroPanelRef} data-store-hero-panel>
        {children}
      </div>
      {/* Barra de categorías sticky nativa. En el súper conserva su
          superposición original sobre la parte baja de la portada: su alto es
          fijo (129 px en móvil, 145 px desde sm) y solo sobresale 81/97 px de
          los 48 px que ya reservaba el diseño. Se logra con margen negativo,
          sin JavaScript ni animación. */}
      <div
        ref={filterBarRef}
        data-category-filter
        className={`sticky z-30 flex min-h-12 items-center border-b border-gray-200/60 bg-white/95 ${
          enableCatalogFallback ? "-mt-[81px] sm:-mt-[97px]" : ""
        }`}
        style={{ top: `var(${HEADER_VAR}, ${DEFAULT_HEADER_PX}px)` }}
      >
        <div className="flex w-full items-center">
          {/* Espacio fijo para el botón de inicio: las categorías conservan
              siempre la misma posición horizontal. */}
          <div aria-hidden="true" className="w-12 shrink-0" />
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

      {/* En el catálogo el título puede pasar de una a dos líneas al cambiar
          de categoría; sin anclaje de scroll la posición del usuario no se
          ajusta sola al cambiar la altura del contenido. */}
      <div className={enableCatalogFallback ? "[overflow-anchor:none]" : undefined}>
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
