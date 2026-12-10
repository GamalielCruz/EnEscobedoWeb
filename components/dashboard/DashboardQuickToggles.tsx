"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { AnimatedHourglass } from "@/components/AnimatedHourglass";

type DashboardHighDemandToggleProps = {
  highDemandMode: boolean;
  saving: boolean;
  onToggleHighDemand: (nextValue: boolean) => void;
};

export function DashboardHighDemandToggle({
  highDemandMode,
  saving,
  onToggleHighDemand,
}: DashboardHighDemandToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={highDemandMode}
      aria-label="Alta demanda: avisa a los clientes que los pedidos pueden tardar mas"
      title="Alta demanda: avisa a los clientes que los pedidos pueden tardar mas"
      disabled={saving}
      onClick={() => onToggleHighDemand(!highDemandMode)}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center border-2 transition-colors disabled:opacity-60 sm:h-8 sm:w-8 ${
        highDemandMode
          ? "border-amber-500 bg-amber-500 text-white"
          : "border-gray-200 bg-white text-gray-500 hover:border-[#09193B] hover:text-[#09193B]"
      }`}
    >
      {saving ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" aria-hidden />
      ) : (
        <AnimatedHourglass
          className="h-3.5 w-3.5 sm:h-4 sm:w-4"
          animated={highDemandMode}
        />
      )}
    </button>
  );
}
