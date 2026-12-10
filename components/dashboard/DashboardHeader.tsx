"use client";

import { AlertCircle, Clock, Store } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { DashboardPanel } from "./dashboard.design";
import { DashboardHighDemandToggle } from "./DashboardQuickToggles";
import { StoreStatusControl, type StoreOperationalMode } from "./StoreStatusControl";
import type { OwnedStore } from "./dashboard.types";
import type { ScheduleOverview } from "@/lib/storeHours";

type DashboardHeaderProps = {
  storeName: string;
  isOpen: boolean;
  manualOperationalStatus: StoreOperationalMode;
  highDemandMode: boolean;
  savingConfig: boolean;
  schedule: ScheduleOverview;
  stores: OwnedStore[];
  selectedStoreId: string | null;
  onSelectStore: (storeId: string) => void;
  onOperationalStatusChange: (nextValue: StoreOperationalMode) => void | Promise<boolean>;
  onToggleHighDemand: (nextValue: boolean) => void;
  mobileMenuTrigger?: React.ReactNode;
};

export function DashboardHeader({
  storeName,
  isOpen,
  manualOperationalStatus,
  highDemandMode,
  savingConfig,
  schedule,
  stores,
  selectedStoreId,
  onSelectStore,
  onOperationalStatusChange,
  onToggleHighDemand,
  mobileMenuTrigger,
}: DashboardHeaderProps) {
  const closedReason =
    manualOperationalStatus === "closed"
      ? "Pausaste la tienda: los pedidos nuevos estan bloqueados."
      : manualOperationalStatus === "auto" && !isOpen
        ? !schedule.hasConfiguredHours
          ? "No tienes horario semanal configurado en Mi tienda."
          : schedule.nextOpeningLabel
            ? `Fuera de tu horario (${schedule.todayLabel}). Abre ${schedule.nextOpeningLabel}.`
            : `Fuera de tu horario (${schedule.todayLabel}). Sin proxima apertura programada.`
        : "Los pedidos nuevos estan bloqueados.";

  return (
    <header className="sticky top-0 z-30 px-4 pt-3 md:px-6 md:pt-4">
      <DashboardPanel className="bg-white/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 md:px-4">
          {mobileMenuTrigger ? <div className="shrink-0 md:hidden">{mobileMenuTrigger}</div> : null}

          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="hidden h-8 w-8 shrink-0 items-center justify-center bg-[#09193B] text-white sm:flex">
              <Store className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-500">
                Tienda activa
              </p>
              <p className="truncate text-sm font-black text-[#09193B]">{storeName}</p>
            </div>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <StoreStatusControl
              mode={manualOperationalStatus}
              effectiveIsOpen={isOpen}
              schedule={schedule}
              saving={savingConfig}
              onChange={onOperationalStatusChange}
            />
            <DashboardHighDemandToggle
              highDemandMode={highDemandMode}
              saving={savingConfig}
              onToggleHighDemand={onToggleHighDemand}
            />
          </div>

          {stores.length > 1 ? (
            <div className="flex w-full min-w-0 items-center gap-2 border-t-2 border-gray-200 pt-2 sm:w-auto sm:border-l-2 sm:border-t-0 sm:pl-2 sm:pt-0">
              <Select value={selectedStoreId ?? undefined} onValueChange={onSelectStore}>
                <SelectTrigger className="h-8 w-full rounded-none border-2 border-gray-200 bg-white text-[11px] font-black uppercase tracking-wide text-[#09193B] shadow-none focus:ring-0 sm:w-[200px]">
                  <SelectValue placeholder="Cambiar tienda" />
                </SelectTrigger>
                <SelectContent className="rounded-none border-2 border-gray-200 shadow-none">
                  {stores.map((store) => (
                    <SelectItem key={store._id} value={store._id} className="rounded-none">
                      {store.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        {!isOpen ? (
          <div className="border-t-2 border-[#EB1902] bg-[#fff5f4] px-4 py-2.5 md:px-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="flex min-w-0 flex-1 items-start gap-2 text-[#EB1902]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span className="text-[13px] font-bold leading-5">
                  La tienda esta cerrada. {closedReason}
                </span>
              </div>
              {manualOperationalStatus !== "open" ? (
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void onOperationalStatusChange("open")}
                  className="shrink-0 border-2 border-[#EB1902] bg-[#EB1902] px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300] disabled:opacity-60"
                >
                  Abrir ahora
                </button>
              ) : null}
              {manualOperationalStatus !== "auto" ? (
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => void onOperationalStatusChange("auto")}
                  className="inline-flex shrink-0 items-center gap-1 border-2 border-[#EB1902] bg-white px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-[#EB1902] transition-colors hover:bg-[#fff3f0] disabled:opacity-60"
                >
                  <Clock className="h-3 w-3" aria-hidden />
                  Usar horario
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </DashboardPanel>
    </header>
  );
}
