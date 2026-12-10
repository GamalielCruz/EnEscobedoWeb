"use client";

import { X } from "lucide-react";

import { cn } from "@/lib/utils";

import { sidebarItems } from "./dashboard.constants";
import type { SectionKey } from "./dashboard.types";

type DashboardSidebarProps = {
  currentSection: SectionKey;
  onSectionChange: (section: SectionKey) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
};

export function DashboardSidebar({
  currentSection,
  onSectionChange,
  mobileOpen,
  onCloseMobile,
}: DashboardSidebarProps) {
  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-40 bg-[#09193B]/40 transition-opacity md:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={onCloseMobile}
      />

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r-2 border-gray-200 bg-white transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="mb-5 flex items-center justify-between border-b-2 border-gray-200 px-4 py-4">
          <div className="space-y-1">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
              ElMenu.site
            </p>
            <h2 className="text-[15px] font-black tracking-tight text-[#09193B]">
              Operacion de tienda
            </h2>
          </div>
          <button
            type="button"
            className="rounded-none p-2 text-gray-500 hover:bg-gray-100 md:hidden"
            onClick={onCloseMobile}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1 px-2">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = currentSection === item.key;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSectionChange(item.key)}
                className={cn(
                  "group flex w-full items-center gap-3 rounded-none px-3 py-2.5 text-left text-[13px] font-black uppercase tracking-wide transition-colors",
                  active
                    ? "bg-[#09193B] text-white"
                    : "text-gray-500 hover:bg-gray-50 hover:text-[#09193B]"
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-none transition-colors",
                    active ? "bg-[#EB1902]" : "bg-gray-200 group-hover:bg-gray-400"
                  )}
                />
                <Icon
                  className={cn(
                    "h-4 w-4 transition-colors",
                    active ? "text-white" : "text-gray-400 group-hover:text-[#09193B]"
                  )}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto m-3 border-2 border-gray-200 bg-[#fafafa] px-4 py-3">
          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
            Panel
          </p>
          <p className="mt-1.5 text-[13px] font-semibold leading-5 text-[#09193B]">
            Gestion diaria, cambios y seguimiento sin salir del dashboard.
          </p>
        </div>
      </aside>
    </>
  );
}
