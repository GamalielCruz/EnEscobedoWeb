"use client";

import {
  Clock3,
  LayoutDashboard,
  Package,
  ShoppingBag,
  Store,
} from "lucide-react";

import type { SectionKey } from "./dashboard.types";

export const sidebarItems: Array<{
  key: SectionKey;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "inicio", label: "Inicio", icon: LayoutDashboard },
  { key: "pedidos", label: "Pedidos", icon: ShoppingBag },
  { key: "productos", label: "Productos", icon: Package },
  { key: "mi-tienda", label: "Mi Tienda", icon: Store },
  { key: "solicitudes", label: "Solicitudes", icon: Clock3 },
];

export const statusConfig: Record<string, { label: string; color: string }> = {
  pending: { label: "Pendiente", color: "border-2 border-amber-300 bg-amber-50 text-amber-800" },
  paid: { label: "Pagado", color: "border-2 border-[#20096F] bg-[#eff2ff] text-[#20096F]" },
  pending_delivery: { label: "Pendiente entrega", color: "border-2 border-amber-300 bg-amber-50 text-amber-800" },
  pending_pickup: { label: "Pendiente de recoger", color: "border-2 border-amber-300 bg-amber-50 text-amber-800" },
  processing: { label: "Preparando", color: "border-2 border-[#EB1902] bg-[#fff3f0] text-[#EB1902]" },
  shipped: { label: "En camino", color: "border-2 border-[#09193B]/30 bg-[#eff2ff] text-[#09193B]" },
  ready_for_pickup: { label: "Listo para recoger", color: "border-2 border-[#9943ED]/40 bg-[#f6f0ff] text-[#6d33bf]" },
  completed: { label: "Completado", color: "border-2 border-gray-200 bg-white text-gray-600" },
  delivered: { label: "Entregado", color: "border-2 border-gray-200 bg-white text-gray-600" },
  picked_up: { label: "Recogido", color: "border-2 border-gray-200 bg-white text-gray-600" },
  cancelled: { label: "Cancelado", color: "border-2 border-[#EB1902] bg-[#fff3f0] text-[#EB1902]" },
  failed: { label: "Fallido", color: "border-2 border-[#EB1902] bg-[#fff3f0] text-[#EB1902]" },
  approved: { label: "Aprobada", color: "border-2 border-[#20096F] bg-[#eff2ff] text-[#20096F]" },
  rejected: { label: "Rechazada", color: "border-2 border-[#EB1902] bg-[#fff3f0] text-[#EB1902]" },
};

export const finalStatuses = ["completed", "cancelled", "delivered", "picked_up", "failed"];

export const weekdays: Array<{ key: string; label: string }> = [
  { key: "monday", label: "Lunes" },
  { key: "tuesday", label: "Martes" },
  { key: "wednesday", label: "Miercoles" },
  { key: "thursday", label: "Jueves" },
  { key: "friday", label: "Viernes" },
  { key: "saturday", label: "Sabado" },
  { key: "sunday", label: "Domingo" },
];
