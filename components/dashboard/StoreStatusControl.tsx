"use client";

import * as React from "react";
import { Check, ChevronDown, Clock, Loader2, Power, PowerOff } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ScheduleOverview } from "@/lib/storeHours";

export type StoreOperationalMode = "open" | "closed" | "auto";

type StoreStatusControlProps = {
  mode: StoreOperationalMode;
  effectiveIsOpen: boolean;
  schedule: ScheduleOverview;
  saving: boolean;
  onChange: (nextMode: StoreOperationalMode) => void | boolean | Promise<boolean | void>;
};

const statusOptions: Array<{
  value: StoreOperationalMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}> = [
  {
    value: "open",
    label: "Abierta",
    description: "Recibe pedidos aunque estes fuera de tu horario.",
    icon: Power,
  },
  {
    value: "closed",
    label: "Cerrada",
    description: "Bloquea los pedidos nuevos hasta que la abras.",
    icon: PowerOff,
  },
  {
    value: "auto",
    label: "En horario",
    description: "Abre y cierra sola segun tu horario semanal.",
    icon: Clock,
  },
];

function getModeTitle(mode: StoreOperationalMode, effectiveIsOpen: boolean) {
  if (mode === "auto") return effectiveIsOpen ? "Abierta por horario" : "Cerrada por horario";
  return effectiveIsOpen ? "Abierta manualmente" : "Cerrada manualmente";
}

function getScheduleLine(schedule: ScheduleOverview) {
  if (!schedule.hasConfiguredHours) {
    return "Aun no configuras tu horario semanal: asi la tienda queda cerrada.";
  }

  if (schedule.isWithinSchedule) {
    return schedule.closingTime
      ? `Dentro de tu horario (${schedule.todayLabel}). Cierra a las ${schedule.closingTime}.`
      : `Dentro de tu horario (${schedule.todayLabel}).`;
  }

  return schedule.nextOpeningLabel
    ? `Fuera de tu horario (${schedule.todayLabel}). Abre ${schedule.nextOpeningLabel}.`
    : `Fuera de tu horario (${schedule.todayLabel}). Sin proxima apertura programada.`;
}

function getStatusSummary(
  mode: StoreOperationalMode,
  effectiveIsOpen: boolean,
  schedule: ScheduleOverview
) {
  if (mode === "auto") return getScheduleLine(schedule);
  return mode === "open"
    ? "Los clientes pueden generar pedidos ahora, aunque estes fuera de horario."
    : "Los clientes no pueden generar pedidos nuevos hasta que la abras.";
}

export function StoreStatusControl({
  mode,
  effectiveIsOpen,
  schedule,
  saving,
  onChange,
}: StoreStatusControlProps) {
  const [open, setOpen] = React.useState(false);
  const [pendingMode, setPendingMode] = React.useState<StoreOperationalMode | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const busy = saving || pendingMode !== null;

  const selectMode = async (nextMode: StoreOperationalMode) => {
    setError(null);

    if (nextMode === mode) {
      setOpen(false);
      return;
    }

    setPendingMode(nextMode);
    try {
      const result = await onChange(nextMode);
      if (result === false) {
        setError("No pudimos actualizar el estado. Intenta de nuevo.");
        return;
      }
      setOpen(false);
    } catch {
      setError("No pudimos actualizar el estado. Intenta de nuevo.");
    } finally {
      setPendingMode(null);
    }
  };

  const modeTitle = getModeTitle(mode, effectiveIsOpen);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Estado de la tienda: ${modeTitle}. Cambiar`}
          title={modeTitle}
          disabled={busy}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 border-2 px-2 text-[10px] font-black uppercase tracking-wide transition-colors disabled:opacity-60 ${
            effectiveIsOpen
              ? "border-[#09193B]/20 bg-[#eff2ff] text-[#09193B] hover:border-[#09193B]"
              : "border-[#EB1902] bg-[#EB1902] text-white hover:bg-[#c11300]"
          }`}
        >
          {pendingMode || saving ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
          ) : (
            <span
              className={`h-2 w-2 shrink-0 ${effectiveIsOpen ? "bg-[#09193B]" : "bg-white"}`}
              aria-hidden
            />
          )}
          <span className="hidden sm:inline">{effectiveIsOpen ? "Abierta" : "Cerrada"}</span>
          {mode === "auto" ? <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
          <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[calc(100vw-2rem)] max-w-[330px] rounded-none border-2 border-gray-200 p-0 shadow-none"
      >
        <div className="border-b-2 border-gray-200 px-4 py-3">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-500">
            Estado de la tienda
          </p>
          <p className="mt-1 text-sm font-black text-[#09193B]">{modeTitle}</p>
          <p className="mt-1 text-[12px] leading-5 text-gray-600">
            {getStatusSummary(mode, effectiveIsOpen, schedule)}
          </p>
        </div>

        <div role="radiogroup" aria-label="Estado de la tienda" className="p-2">
          {statusOptions.map((option) => {
            const active = mode === option.value;
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                onClick={() => void selectMode(option.value)}
                className={`flex w-full items-start gap-2.5 border-2 px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
                  active
                    ? "border-[#09193B] bg-[#eff2ff]"
                    : "border-transparent hover:border-gray-200 hover:bg-[#fafafa]"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    active ? "text-[#09193B]" : "text-gray-400"
                  }`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[12px] font-black uppercase tracking-wide text-[#09193B]">
                    {option.label}
                    {active ? <Check className="h-3.5 w-3.5 text-[#09193B]" aria-hidden /> : null}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-4 text-gray-600">
                    {option.value === "auto" ? getScheduleLine(schedule) : option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {error ? (
          <p className="border-t-2 border-[#EB1902] bg-[#fff5f4] px-4 py-2 text-[12px] font-bold text-[#EB1902]">
            {error}
          </p>
        ) : (
          <p className="border-t-2 border-gray-200 px-4 py-2 text-[11px] leading-4 text-gray-500">
            {mode === "auto"
              ? "El estado se actualiza solo segun tu horario semanal."
              : "El horario semanal se conserva para cuando vuelvas a «En horario»."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
