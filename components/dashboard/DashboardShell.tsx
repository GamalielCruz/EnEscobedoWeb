"use client";

import * as React from "react";
import { Menu } from "lucide-react";

import { Button } from "@/components/ui/button";

import { DashboardHeader } from "./DashboardHeader";
import { DashboardSidebar } from "./DashboardSidebar";
import type { StoreOperationalMode } from "./StoreStatusControl";
import type { OwnedStore, SectionKey } from "./dashboard.types";
import type { ScheduleOverview } from "@/lib/storeHours";

type DashboardShellProps = {
  currentSection: SectionKey;
  onSectionChange: (section: SectionKey) => void;
  storeName: string;
  stores: OwnedStore[];
  selectedStoreId: string | null;
  onSelectStore: (storeId: string) => void;
  isOpen: boolean;
  highDemandMode: boolean;
  schedule: ScheduleOverview;
  manualOperationalStatus: StoreOperationalMode;
  savingConfig: boolean;
  onOperationalStatusChange: (nextValue: StoreOperationalMode) => void | Promise<boolean>;
  onToggleHighDemand: (nextValue: boolean) => void;
  children: React.ReactNode;
};

export function DashboardShell({
  currentSection,
  onSectionChange,
  storeName,
  stores,
  selectedStoreId,
  onSelectStore,
  isOpen,
  highDemandMode,
  schedule,
  manualOperationalStatus,
  savingConfig,
  onOperationalStatusChange,
  onToggleHighDemand,
  children,
}: DashboardShellProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div className="min-h-screen bg-gray-50 text-[#09193B]">
      <div className="mx-auto flex min-h-screen max-w-[1580px]">
        <DashboardSidebar
          currentSection={currentSection}
          onSectionChange={(section) => {
            onSectionChange(section);
            setMobileOpen(false);
          }}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <DashboardHeader
            storeName={storeName}
            stores={stores}
            selectedStoreId={selectedStoreId}
            onSelectStore={onSelectStore}
            isOpen={isOpen}
            highDemandMode={highDemandMode}
            schedule={schedule}
            manualOperationalStatus={manualOperationalStatus}
            savingConfig={savingConfig}
            onOperationalStatusChange={onOperationalStatusChange}
            onToggleHighDemand={onToggleHighDemand}
            mobileMenuTrigger={
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-none border-2 border-gray-200 bg-white text-[#09193B] shadow-none md:hidden"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-4 w-4" />
              </Button>
            }
          />

          <main className="flex-1 px-4 pb-6 pt-4 md:px-6 md:pb-8 md:pt-5">{children}</main>
        </div>
      </div>
    </div>
  );
}
