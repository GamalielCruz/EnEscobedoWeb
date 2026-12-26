"use client";

import { useState, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface StoreConflictAlertProps {
  isOpen: boolean;
  onClose: () => void;
  currentStoreName: string;
  newStoreName: string;
  onClearCart: () => void;
}

export default function StoreConflictAlert({
  isOpen,
  onClose,
  currentStoreName,
  newStoreName,
  onClearCart
}: StoreConflictAlertProps) {
  const [isVisible, setIsVisible] = useState(false);

  // Asegurar que los nombres son strings válidos
  const safeCurrentStoreName = String(currentStoreName || 'Tienda actual');
  const safeNewStoreName = String(newStoreName || 'Nueva tienda');

  useEffect(() => {
    if (isOpen) {
      setIsVisible(true);
    }
  }, [isOpen]);

  const handleClose = () => {
    setIsVisible(false);
    setTimeout(onClose, 300); // Esperar a que termine la animación
  };

  const handleClearAndClose = () => {
    onClearCart();
    handleClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-conflict-title"
    >
      {/* Overlay */}
      <div
        className={`absolute inset-0 bg-black transition-opacity duration-300 ${
          isVisible ? 'opacity-50' : 'opacity-0'
        }`}
        onClick={handleClose}
      />

      <div
        className={`relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto border-2 border-[#09193B] bg-white transition-all duration-300 ${
          isVisible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b-2 border-gray-200 p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-rose-50 text-[#eb1901]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3
            id="store-conflict-title"
            className="min-w-0 flex-1 pt-1.5 text-lg font-extrabold leading-tight text-[#09193B]"
          >
            Cambiar de tienda
          </h3>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="flex h-8 w-8 shrink-0 items-center justify-center border-2 border-gray-200 text-gray-500 transition-colors hover:border-[#09193B] hover:text-[#09193B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="space-y-3 p-5">
          <div className="border-2 border-gray-200 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Tu carrito actual
            </p>
            <p className="mt-1 truncate text-base font-bold text-[#09193B]">
              {safeCurrentStoreName}
            </p>
          </div>

          <div className="border-2 border-red-200 bg-red-50 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#eb1901]">
              Este producto es de
            </p>
            <p className="mt-1 truncate text-base font-bold text-[#09193B]">
              {safeNewStoreName}
            </p>
          </div>

          <p className="px-1 text-xs text-gray-500">
            Solo puedes comprar en una tienda a la vez.
          </p>

          {/* Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="w-full border-2 border-[#09193B] bg-[#09193B] px-4 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#132a5c]"
            >
              Seguir con {safeCurrentStoreName}
            </button>
            <button
              type="button"
              onClick={handleClearAndClose}
              className="w-full border-2 border-red-200 bg-white px-4 py-3.5 text-sm font-bold text-[#eb1901] transition-colors hover:bg-red-50"
            >
              Vaciar carrito y cambiar a {safeNewStoreName}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
