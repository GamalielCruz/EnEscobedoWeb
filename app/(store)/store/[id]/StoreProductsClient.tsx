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
import { orderProducts } from "@/lib/product-order";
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
}: StoreProductsClientProps) {
  // Categoría activa: en tienda normal la mueve el scroll; en el catálogo
  // (súper) sigue siendo el filtro que recorta la lista.
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isPasillosOpen, setIsPasillosOpen] = useState(false);
  const [dismissedHighlightedSlug, setDismissedHighlightedSlug] = useState<string | null>(null);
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
      {/* Filtro de categorías: pegado justo debajo del encabezado (cuyo alto
          llega por --app-header-h) para que se vea cambiar solo mientras se
          baja por las secciones. */}
      <div
        data-category-filter
        className="sticky z-30 border-b border-gray-100 bg-white py-2 transition-[top] duration-300 ease-in-out motion-reduce:transition-none"
        style={{ top: `var(${HEADER_VAR}, ${DEFAULT_HEADER_PX}px)` }}
      >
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
                className="mb-6 scroll-mt-20"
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
