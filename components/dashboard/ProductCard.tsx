"use client";

import Image from "next/image";
import { Package } from "lucide-react";

import { Button } from "@/components/ui/button";
import { imageUrl } from "@/lib/imageUrl";

import { DashboardDescription, DashboardPanel, DashboardStatusPill } from "./dashboard.design";
import type { Product } from "./dashboard.types";
import { formatCurrency } from "./dashboard.utils";

type ProductCardProps = {
  product: Product;
  hasPendingChanges: boolean;
  onEdit: () => void;
  onUpdateAvailability: (isVisible: boolean) => void;
};

export function ProductCard({ product, hasPendingChanges, onEdit, onUpdateAvailability }: ProductCardProps) {
  const stock = Number(product.stock ?? 0);
  const isApproved = product.approvalStatus === "approved";
  const isPublished = product.isVisible !== false;
  const canPublish = isApproved && stock > 0;
  const statusLabel =
    product.approvalStatus === "pending"
      ? { label: "Pendiente", className: "border-2 border-amber-300 bg-amber-50 text-amber-800" }
      : product.approvalStatus === "rejected"
        ? { label: "Rechazado", className: "border-2 border-[#EB1902] bg-[#fff3f0] text-[#EB1902]" }
        : stock <= 0
          ? { label: "Agotado", className: "border-2 border-amber-300 bg-amber-50 text-amber-800" }
        : product.isVisible === false
          ? { label: "Oculto", className: "border-2 border-gray-200 bg-white text-gray-600" }
          : { label: "Publicado", className: "border-2 border-[#20096F] bg-[#eff2ff] text-[#20096F]" };
  const disabledReason =
    product.approvalStatus === "pending"
      ? "Pendiente de aprobacion"
      : product.approvalStatus === "rejected"
        ? "Producto rechazado"
        : !canPublish && !isPublished
          ? "Sin inventario"
          : "";

  return (
    <DashboardPanel className="overflow-hidden">
      <div className="grid min-h-[176px] md:grid-cols-[108px_minmax(0,1fr)]">
        <div className="relative flex items-center justify-center border-b-2 border-gray-200 bg-[#fafafa] md:border-b-0 md:border-r-2">
          {product.image ? (
            <Image
              src={imageUrl(product.image).url()}
              alt={product.name}
              width={180}
              height={180}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-gray-400">
              <Package className="h-8 w-8" />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <DashboardStatusPill className={statusLabel.className}>{statusLabel.label}</DashboardStatusPill>
            {hasPendingChanges && product.approvalStatus !== "pending" ? (
              <DashboardStatusPill tone="accent">Solicitud pendiente</DashboardStatusPill>
            ) : null}
          </div>

          <div className="mt-3 min-w-0">
            <p className="line-clamp-2 text-[16px] font-black tracking-tight text-[#09193B]">
              {product.name}
            </p>
            <p className="mt-1 text-[17px] font-black text-[#09193B]">{formatCurrency(product.price)}</p>
            <DashboardDescription className="mt-1 text-[13px]">
              {product.categories?.map((category) => category.title).join(", ") || "Sin categoria"}
            </DashboardDescription>
          </div>

          <div className="mt-4 grid gap-2 border-t-2 border-gray-200 pt-3 sm:grid-cols-3">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                Inventario
              </p>
              <p className="mt-1 text-sm font-medium text-gray-900">
                {stock > 0 ? `${stock} disponibles` : "Sin inventario"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                Visibilidad
              </p>
              <p className="mt-1 text-sm font-medium text-gray-900">
                {isPublished ? "Publicado" : "Oculto"}
              </p>
              {disabledReason ? <p className="mt-0.5 text-xs text-gray-500">{disabledReason}</p> : null}
            </div>
            <div className="flex flex-wrap items-end justify-start gap-2 sm:justify-end">
              <Button
                type="button"
                variant={isPublished ? "outline" : "default"}
                size="sm"
                className="h-8 rounded-none px-3 text-[11px] font-black uppercase tracking-wide shadow-none"
                onClick={() => onUpdateAvailability(!isPublished)}
                disabled={!isApproved}
              >
                {isPublished ? "Ocultar" : "Disponible"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-none border-2 border-gray-200 px-3 text-[11px] font-black uppercase tracking-wide text-gray-600 shadow-none hover:border-[#09193B] hover:text-[#09193B]"
                onClick={onEdit}
                disabled={product.approvalStatus === "pending"}
              >
                {product.approvalStatus === "pending" ? "En revision" : "Editar"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </DashboardPanel>
  );
}
