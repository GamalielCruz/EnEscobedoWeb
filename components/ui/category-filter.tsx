"use client";
import Link from "next/link";
import { House } from "lucide-react";
import { cn } from "@/lib/utils";
import { useState, useEffect, useRef } from "react";

interface Category {
  _id: string;
  title?: string;
  name?: string;
  slug?: {
    current?: string;
  };
}

interface CategoryFilterProps {
  categories: Category[];
  selectedCategory?: string;
  onCategoryChange?: (categoryId: string | null) => void;
}

export function CategoryFilter({
  categories,
  selectedCategory: externalSelectedCategory,
  onCategoryChange,
}: CategoryFilterProps) {
  const [internalSelectedCategory, setInternalSelectedCategory] =
    useState<string>("");
  const [showSwipeIndicator, setShowSwipeIndicator] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [isPageScrolled, setIsPageScrolled] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const categoryRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Use external state if provided, otherwise use internal state
  const selectedCategory =
    externalSelectedCategory !== undefined
      ? externalSelectedCategory
      : internalSelectedCategory;

  useEffect(() => {
    const updatePageScroll = () => setIsPageScrolled(window.scrollY > 100);
    updatePageScroll();
    window.addEventListener("scroll", updatePageScroll, { passive: true });
    return () => window.removeEventListener("scroll", updatePageScroll);
  }, []);

  // Mantiene visible la categoría activa cuando el scroll de la página la
  // cambia: la centra en la barra horizontal en vez de dejarla escondida.
  useEffect(() => {
    if (!selectedCategory) return;
    const container = scrollContainerRef.current;
    const element = categoryRefs.current[selectedCategory];
    if (!container || !element) return;
    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const centered =
      container.scrollLeft +
      (elementRect.left - containerRect.left) -
      (containerRect.width - elementRect.width) / 2;
    const maxScroll = container.scrollWidth - container.clientWidth;
    container.scrollTo({
      left: Math.max(0, Math.min(centered, maxScroll)),
      behavior: "smooth",
    });
  }, [selectedCategory, isPageScrolled]);

  // Check if content is scrollable and show swipe indicator
  useEffect(() => {
    const checkScrollable = () => {
      if (scrollContainerRef.current) {
        const { scrollWidth, clientWidth } = scrollContainerRef.current;
        const isScrollable = scrollWidth > clientWidth;
        setShowSwipeIndicator(isScrollable && !hasInteracted);
      }
    };

    checkScrollable();
    window.addEventListener("resize", checkScrollable);

    return () => window.removeEventListener("resize", checkScrollable);
  }, [categories, hasInteracted]);

  // Hide indicator after user interacts
  const handleScroll = () => {
    setHasInteracted(true);
    setShowSwipeIndicator(false);
  };

  // El filtro ya no alterna: cada categoría se selecciona y navega a su
  // sección (antes un segundo toque volvía a "Todo").
  const handleCategorySelect = (categoryId: string) => {
    if (onCategoryChange) {
      // If callback is provided, use it (controlled component)
      onCategoryChange(categoryId);
    } else {
      // Otherwise use internal state (uncontrolled component)
      setInternalSelectedCategory(categoryId);
    }
  };

  return (
    <div className="relative w-full -mx-4 px-4">
      <div
        ref={scrollContainerRef}
        className="overflow-x-auto scrollbar-hide pb-2"
        onScroll={handleScroll}
        onTouchStart={handleScroll}
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        <div className="flex w-max min-w-full items-center justify-center gap-5 px-1">
          <div
            aria-hidden={!isPageScrolled}
            className={cn(
              "flex shrink-0 items-center overflow-hidden transition-all duration-200 ease-out motion-reduce:transition-none",
              isPageScrolled
                ? "ml-0 max-w-[120px] opacity-100"
                : "-ml-5 max-w-0 opacity-0"
            )}
          >
            <Link
              href="/"
              aria-label="Ir al inicio"
              tabIndex={isPageScrolled ? 0 : -1}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-medium text-gray-700"
            >
              <House className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Inicio</span>
            </Link>
          </div>
          {/* Category items */}
        {categories.map((category) => {
          const displayName = category.title || category.name || "Sin nombre";
          
          return (
            <button
              key={category._id}
              ref={(node) => {
                categoryRefs.current[category._id] = node;
              }}
              onClick={() => handleCategorySelect(category._id)}
              className={cn(
                "text-base font-medium whitespace-nowrap transition-colors pb-2 border-b-2 flex-shrink-0",
                selectedCategory === category._id
                  ? "text-black border-black"
                  : "text-gray-500 border-transparent hover:text-gray-700"
              )}
            >
              {displayName}
            </button>
          );
        })}
        </div>
      </div>

      {/* Gradient fade indicator */}
      {showSwipeIndicator && (
        <div className="absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-white to-transparent pointer-events-none" />
      )}
    </div>
  );
}
