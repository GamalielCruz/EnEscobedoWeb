"use client";

import * as React from "react";

import { DashboardClaimStoreView } from "@/components/dashboard/DashboardClaimStoreView";
import { DashboardHomeSection } from "@/components/dashboard/DashboardHomeSection";
import { DashboardOrdersSection } from "@/components/dashboard/DashboardOrdersSection";
import { DashboardProductsSection } from "@/components/dashboard/DashboardProductsSection";
import { DashboardRequestsSection } from "@/components/dashboard/DashboardRequestsSection";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DashboardStoreSection } from "@/components/dashboard/DashboardStoreSection";
import type { SectionKey } from "@/components/dashboard/dashboard.types";
import { getStoreOperationalState } from "@/lib/storeOperationalState";
import { getScheduleOverview } from "@/lib/storeHours";
import { useDashboardData } from "@/components/dashboard/useDashboardData";
import { Skeleton } from "@/components/ui/skeleton";

function DashboardLoading() {
  return (
    <div role="status" aria-label="Cargando dashboard" className="min-h-screen bg-gray-50 p-4 sm:p-6">
      <div className="mx-auto grid max-w-[1580px] gap-5 lg:grid-cols-[248px_1fr]">
        <Skeleton className="hidden min-h-[720px] rounded-none border-2 border-gray-200 bg-white lg:block" />
        <div className="space-y-5">
          <div className="flex items-center justify-between border-2 border-gray-200 bg-white p-4">
            <div className="space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-6 w-48" />
            </div>
            <Skeleton className="h-9 w-32 rounded-none" />
          </div>
          <div className="flex items-center justify-between border-b-2 border-gray-200 pb-2">
            <div className="space-y-2">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-6 w-44" />
            </div>
            <Skeleton className="h-8 w-24 rounded-none" />
          </div>
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="space-y-4 border-2 border-gray-200 bg-white p-5">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-24 w-full rounded-none" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Cargando dashboard...</span>
    </div>
  );
}

export default function DashboardPage() {
  const [section, setSection] = React.useState<SectionKey>("inicio");
  const [updatingOrderNumber, setUpdatingOrderNumber] = React.useState<string | null>(null);

  const {
    isLoaded,
    user,
    loadingStores,
    ownedStores,
    availableStores,
    loadingAvailableStores,
    claimingStoreId,
    selectedStoreId,
    setSelectedStoreId,
    selectedStore,
    storeConfig,
    savingStoreConfig,
    submittingStoreRequest,
    products,
    productOrdering,
    productsLoading,
    refreshingProducts,
    availableCategories,
    categoryOrdering,
    activeOrders,
    activeOrdersLoading,
    activeLastUpdate,
    todayOrders,
    historyOrders,
    todayOrdersLoading,
    historyOrdersLoading,
    todayLastUpdate,
    historyLastUpdate,
    productRequests,
    storeRequests,
    pendingChanges,
    refreshAvailableStores,
    claimStore,
    refreshProducts,
    loadCategories,
    createCategory,
    saveStoreConfig,
    updateOrderStatus,
    uploadProductImage,
    submitProduct,
    updateProductAvailability,
    saveProductOrder,
    saveCategoryOrder,
    submitStoreChanges,
    refreshActiveOrders,
    refreshTodayOrders,
    refreshHistoryOrders,
  } = useDashboardData();

  const handleUpdateOrderStatus = async (
    orderId: string,
    orderNumber: string,
    status: string
  ) => {
    setUpdatingOrderNumber(orderNumber);
    try {
      await updateOrderStatus(orderId, orderNumber, status);
    } finally {
      setUpdatingOrderNumber(null);
    }
  };

  if (!isLoaded || loadingStores) {
    return <DashboardLoading />;
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md border-2 border-gray-200 bg-white p-6 text-center">
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-[#EB1902]">
            Panel del dueno
          </p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-[#09193B]">Inicia sesion</h1>
          <p className="mt-2 text-sm text-gray-500">
            Necesitas acceder con tu cuenta para ver el panel del dueno.
          </p>
        </div>
      </div>
    );
  }

  if (!selectedStore && ownedStores.length === 0) {
    return (
      <DashboardClaimStoreView
        loading={loadingAvailableStores}
        stores={availableStores}
        claimingStoreId={claimingStoreId}
        onClaimStore={claimStore}
        onReload={refreshAvailableStores}
      />
    );
  }

  const storeOperationalState = getStoreOperationalState(storeConfig);
  const isOpen = storeOperationalState.effectiveIsOpen;
  const highDemandMode = storeOperationalState.highDemandMode;
  const scheduleOverview = getScheduleOverview(storeConfig?.operatingHours);

  return (
    <DashboardShell
      currentSection={section}
      onSectionChange={setSection}
      storeName={selectedStore?.name || "Mi tienda"}
      stores={ownedStores}
      selectedStoreId={selectedStoreId}
      onSelectStore={setSelectedStoreId}
      isOpen={isOpen}
      highDemandMode={highDemandMode}
      schedule={scheduleOverview}
      savingConfig={savingStoreConfig}
      manualOperationalStatus={storeOperationalState.manualOperationalStatus ?? "auto"}
      onOperationalStatusChange={(nextValue) =>
        saveStoreConfig({
          isOpen: nextValue !== "closed",
          manualOperationalStatus: nextValue,
        })
      }
      onToggleHighDemand={(nextValue) => saveStoreConfig({ highDemandMode: nextValue })}
    >
      {section === "inicio" ? (
        <DashboardHomeSection
          activeOrders={activeOrders}
          updatingOrderNumber={updatingOrderNumber}
          onUpdateOrderStatus={handleUpdateOrderStatus}
          onRefreshActiveOrders={refreshActiveOrders}
          onGoToOrders={() => setSection("pedidos")}
        />
      ) : null}

      {section === "pedidos" ? (
        <DashboardOrdersSection
          activeOrders={activeOrders}
          todayOrders={todayOrders}
          historyOrders={historyOrders}
          currentOrdersLoading={activeOrdersLoading || todayOrdersLoading || historyOrdersLoading}
          currentLastUpdate={activeLastUpdate || todayLastUpdate || historyLastUpdate}
          updatingOrderNumber={updatingOrderNumber}
          onRefreshActiveOrders={refreshActiveOrders}
          onRefreshTodayOrders={refreshTodayOrders}
          onRefreshHistoryOrders={refreshHistoryOrders}
          onUpdateOrderStatus={handleUpdateOrderStatus}
        />
      ) : null}

      {section === "productos" ? (
        <DashboardProductsSection
          key={selectedStoreId}
          products={products}
          productOrdering={productOrdering}
          pendingChanges={pendingChanges}
          loading={productsLoading}
          refreshing={refreshingProducts}
          availableCategories={availableCategories}
          categoryOrdering={categoryOrdering}
          loadCategories={loadCategories}
          onCreateCategory={createCategory}
          onRefresh={refreshProducts}
          onSubmitProduct={submitProduct}
          onUpdateAvailability={updateProductAvailability}
          onSaveProductOrder={saveProductOrder}
          onSaveCategoryOrder={saveCategoryOrder}
          onImageUpload={uploadProductImage}
        />
      ) : null}

      {section === "mi-tienda" ? (
        <DashboardStoreSection
          storeConfig={storeConfig}
          storeRequests={storeRequests}
          submitting={submittingStoreRequest}
          onSubmitChanges={submitStoreChanges}
        />
      ) : null}

      {section === "solicitudes" ? (
        <DashboardRequestsSection
          productRequests={productRequests}
          storeRequests={storeRequests}
        />
      ) : null}
    </DashboardShell>
  );
}

