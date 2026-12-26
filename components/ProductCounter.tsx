"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, X } from "lucide-react";
import useBasketStore from "@/store/store";
import StoreConflictAlert from "./StoreConflictAlert";

interface ProductCounterProps {
  product: any;
  onAddComplete?: () => void;
  onOpenSidebar?: () => void;
}

export default function ProductCounter({ product, onAddComplete, onOpenSidebar }: ProductCounterProps) {
  const { addItem, removeItem, getItemCount, canAddProduct, clearBasket, items } = useBasketStore();
  const [isVisible, setIsVisible] = useState(false);
  const [showConflictAlert, setShowConflictAlert] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  // Obtener cantidad actual del producto del basket global
  const currentQuantity = getItemCount(product._id);

  // Verificar si el producto tiene opciones obligatorias
  const hasRequiredOptions = product.optionGroups?.some((group: any) => group.required === true) || false;

  // Nombres de tienda para el aviso de una tienda a la vez
  const currentStoreName =
    items.length > 0
      ? (items[0]?.product?.affiliateStore as { name?: string })?.name || "Tienda actual"
      : "Tienda actual";
  const newStoreName = (product?.affiliateStore as { name?: string })?.name || "Nueva tienda";

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const showCounterForAWhile = () => {
    setIsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setIsVisible(false);
      onAddComplete?.();
    }, 3000);
  };

  // Si el carrito es de otra tienda, mostrar el aviso en vez de agregar.
  const isBlockedByOtherStore = () =>
    typeof canAddProduct === "function" && !canAddProduct(product);

  const handleAdd = () => {
    // Si el producto tiene opciones obligatorias, abrir sidebar para nueva personalización
    if (hasRequiredOptions) {
      onOpenSidebar?.();
      return;
    }
    if (isBlockedByOtherStore()) {
      setShowConflictAlert(true);
      return;
    }

    addItem({ product, quantity: 1 });
  };

  const handleRemove = () => {
    if (currentQuantity > 0) {
      removeItem(product._id);
    }
  };

  const handleQuickAdd = () => {
    // Si el producto tiene opciones obligatorias, abrir sidebar en lugar de añadir directamente
    if (hasRequiredOptions) {
      onOpenSidebar?.();
      return;
    }
    if (isBlockedByOtherStore()) {
      setShowConflictAlert(true);
      return;
    }

    // Si no tiene opciones obligatorias, añadir directamente
    addItem({ product, quantity: 1 });
    showCounterForAWhile();
  };

  const handleClearCartAndAdd = () => {
    clearBasket();
    addItem({ product, quantity: 1 });
    showCounterForAWhile();
  };

  // Portal al body: la tarjeta del producto tiene transforms y overflow que
  // romperían un modal con position: fixed dentro de ella.
  const conflictAlert =
    showConflictAlert && typeof document !== "undefined"
      ? createPortal(
          <StoreConflictAlert
            isOpen={showConflictAlert}
            onClose={() => setShowConflictAlert(false)}
            currentStoreName={currentStoreName}
            newStoreName={newStoreName}
            onClearCart={handleClearCartAndAdd}
          />,
          document.body
        )
      : null;

  // Si no está visible, mostrar botón + o contador
  if (!isVisible) {
    if (currentQuantity > 0) {
      return (
        <>
          <div
            className="absolute top-2 right-2 h-8 w-8 rounded-full bg-green-500 text-white shadow-md flex items-center justify-center text-sm font-bold cursor-pointer hover:bg-green-600 transition-colors z-10"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setIsVisible(true);
            }}
          >
            {currentQuantity}
          </div>
          {conflictAlert}
        </>
      );
    }

    return (
      <>
        <button
          className="absolute top-2 right-2 h-8 w-8 rounded-full bg-white shadow-md flex items-center justify-center hover:bg-green-400 transition-colors z-10"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            handleQuickAdd();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
          }}
        >
          <svg
            className="h-5 w-5 text-black"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4v16m8-8H4"
            />
          </svg>
        </button>
        {conflictAlert}
      </>
    );
  }

  // Mostrar mini-componente para añadir/restar
  return (
    <>
    <div className="absolute top-2 right-2 bg-white rounded-lg shadow-lg p-2 z-20 min-w-[120px]">
      <div className="flex items-center gap-2">
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleRemove();
          }}
          className="w-6 h-6 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
        >
          <Minus className="w-3 h-3 text-gray-600" />
        </button>
        
        <span className="text-sm font-semibold text-gray-900 min-w-[20px] text-center">
          {currentQuantity}
        </span>
        
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleAdd();
          }}
          className="w-6 h-6 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center transition-colors"
        >
          <Plus className="w-3 h-3 text-white" />
        </button>
      </div>
      
      {/* Botón para cerrar */}
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsVisible(false);
        }}
        className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-gray-200 hover:bg-gray-300 flex items-center justify-center"
      >
        <X className="w-2 h-2 text-gray-600" />
      </button>
    </div>

    {conflictAlert}
    </>
  );
}
