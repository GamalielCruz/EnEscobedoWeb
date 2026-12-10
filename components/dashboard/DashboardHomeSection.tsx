"use client";

import { ArrowRight, ClipboardList } from "lucide-react";

import { Button } from "@/components/ui/button";

import {
  DashboardDescription,
  DashboardEmptyState,
  DashboardEyebrow,
  DashboardStatusPill,
  DashboardTitle,
} from "./dashboard.design";
import { OrderCard } from "./OrderCard";
import type { DashboardOrder } from "./dashboard.types";

type DashboardHomeSectionProps = {
  activeOrders: DashboardOrder[];
  updatingOrderNumber: string | null;
  onUpdateOrderStatus: (orderId: string, orderNumber: string, status: string) => void;
  onRefreshActiveOrders: () => void;
  onGoToOrders: () => void;
};

export function DashboardHomeSection({
  activeOrders,
  updatingOrderNumber,
  onUpdateOrderStatus,
  onRefreshActiveOrders,
  onGoToOrders,
}: DashboardHomeSectionProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-gray-200 pb-2">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#EB1902]" aria-hidden />
            <DashboardEyebrow>Pedidos activos</DashboardEyebrow>
          </div>
          <DashboardTitle className="mt-1">Cola en curso</DashboardTitle>
          <DashboardDescription className="mt-1">
            Pedidos que aun no se entregan al repartidor y los que esperan recogerse.
          </DashboardDescription>
        </div>
        <div className="flex items-center gap-2">
          <DashboardStatusPill tone={activeOrders.length > 0 ? "brand" : "neutral"}>
            {activeOrders.length} {activeOrders.length === 1 ? "activo" : "activos"}
          </DashboardStatusPill>
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-none border-2 border-[#09193B] bg-white px-3 text-[11px] font-black uppercase tracking-wide text-[#09193B] shadow-none hover:bg-[#09193B] hover:text-white"
            onClick={onGoToOrders}
          >
            Ver todos
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {activeOrders.length === 0 ? (
        <DashboardEmptyState
          title="No hay pedidos activos"
          description="Cuando lleguen nuevos pedidos apareceran aqui para darles seguimiento."
        />
      ) : (
        <div className="space-y-4">
          {activeOrders.map((order) => (
            <OrderCard
              key={order._id}
              order={order}
              updating={updatingOrderNumber === order.orderNumber}
              onUpdateStatus={onUpdateOrderStatus}
              onRefresh={onRefreshActiveOrders}
            />
          ))}
        </div>
      )}
    </section>
  );
}
