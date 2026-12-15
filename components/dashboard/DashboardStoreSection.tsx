"use client";

import * as React from "react";
import { Clock, Navigation, Power, PowerOff } from "lucide-react";

import DeliveryZonesAdmin from "@/components/DeliveryZonesAdmin";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MapboxMap, type MapboxMapMarker } from "@/components/map/MapboxMap";
import { MAPBOX_DEFAULT_CENTER, mapboxReverseGeocode, type MapboxPoint } from "@/lib/mapbox";

import {
  DashboardDescription,
  DashboardEyebrow,
  DashboardPanel,
  DashboardPanelBody,
  DashboardPanelHeader,
  DashboardStatusPill,
  DashboardTitle,
} from "./dashboard.design";
import { weekdays } from "./dashboard.constants";
import { RequestStatusList } from "./RequestStatusList";
import type { StoreConfig, StoreRequest, StoreSettingsDraft } from "./dashboard.types";
import { buildStoreChangesPayload, buildStoreSettingsDraft } from "./dashboard.utils";
import { getStoreOperationalState } from "@/lib/storeOperationalState";
import { getScheduleOverview, type ScheduleOverview } from "@/lib/storeHours";

function describeOperationalMode(
  mode: StoreSettingsDraft["manualOperationalStatus"],
  schedule: ScheduleOverview
) {
  if (mode === "open") {
    return "Abierta manualmente: recibe pedidos aunque estes fuera de horario.";
  }
  if (mode === "closed") {
    return "Cerrada manualmente: bloquea los pedidos nuevos hasta que la abras.";
  }
  if (!schedule.hasConfiguredHours) {
    return "Usas el horario, pero aun no capturas tu disponibilidad semanal: la tienda quedaria cerrada.";
  }
  if (!schedule.isWithinSchedule) {
    return `Segun tu horario: cerrada ahora (${schedule.todayLabel})${
      schedule.nextOpeningLabel ? `, abre ${schedule.nextOpeningLabel}` : ", sin proxima apertura programada"
    }.`;
  }
  return `Segun tu horario: abierta ahora (${schedule.todayLabel})${
    schedule.closingTime ? `, cierra a las ${schedule.closingTime}` : ""
  }.`;
}

const operationalModeOptions = [
  { value: "closed" as const, label: "Cerrada", icon: PowerOff },
  { value: "open" as const, label: "Abierta", icon: Power },
  { value: "auto" as const, label: "Horario", icon: Clock },
];

type DashboardStoreSectionProps = {
  storeConfig: StoreConfig | null;
  storeRequests: StoreRequest[];
  submitting: boolean;
  onSubmitChanges: (changes: Record<string, unknown>) => Promise<boolean>;
};

export function DashboardStoreSection({
  storeConfig,
  storeRequests,
  submitting,
  onSubmitChanges,
}: DashboardStoreSectionProps) {
  const [draft, setDraft] = React.useState<StoreSettingsDraft>(() =>
    buildStoreSettingsDraft(storeConfig)
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const [isLocating, setIsLocating] = React.useState(false);
  const latitude = Number(draft.coordinates.latitude);
  const longitude = Number(draft.coordinates.longitude);
  const hasValidCoordinates =
    draft.coordinates.latitude.trim() !== "" && draft.coordinates.longitude.trim() !== "" &&
    Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
  const mapCenter: MapboxPoint = hasValidCoordinates
    ? { lat: latitude, lng: longitude }
    : MAPBOX_DEFAULT_CENTER;
  const setCoordinatesFromPoint = React.useCallback((point: MapboxPoint) => {
    setDraft((current) => ({
      ...current,
      coordinates: {
        latitude: point.lat.toFixed(6),
        longitude: point.lng.toFixed(6),
      },
    }));
  }, []);
  const locationMarkers = React.useMemo<MapboxMapMarker[]>(
    () => hasValidCoordinates
      ? [{
          id: "store-location",
          lat: latitude,
          lng: longitude,
          variant: "pin",
          color: "#20096F",
          draggable: true,
          onDragEnd: setCoordinatesFromPoint,
        }]
      : [],
    [hasValidCoordinates, latitude, longitude, setCoordinatesFromPoint]
  );
  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMessage("Este navegador no permite acceder a la ubicación.");
      return;
    }

    setIsLocating(true);
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude };
        setCoordinatesFromPoint(point);
        const address = await mapboxReverseGeocode(point.lat, point.lng, { language: "es" });
        if (address) {
          setDraft((current) => ({
            ...current,
            address: {
              ...current.address,
              street: address.street || current.address.street,
              city: address.city || current.address.city,
              state: address.state || current.address.state,
              postalCode: address.postalCode || current.address.postalCode,
              country: address.country || current.address.country,
            },
          }));
          setMessage("Ubicación encontrada con Mapbox. Envía los cambios para solicitar su actualización.");
        } else {
          setMessage("Coordenadas actuales listas; Mapbox no pudo resolver la dirección. Puedes enviar las coordenadas manualmente.");
        }
        setIsLocating(false);
      },
      (error) => {
        setIsLocating(false);
        setMessage(
          error.code === error.PERMISSION_DENIED
            ? "Permite el acceso a tu ubicación en el navegador e inténtalo de nuevo."
            : error.code === error.TIMEOUT
              ? "La búsqueda de ubicación tardó demasiado. Inténtalo de nuevo."
              : "No se pudo obtener tu ubicación actual. Verifica el GPS e inténtalo de nuevo."
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };
  const draftOperationalState = getStoreOperationalState({
    operatingHours: draft.operatingHours,
    manualOperationalStatus: draft.manualOperationalStatus,
    isOpen: draft.isOpen,
  });
  const draftSchedule = getScheduleOverview(draft.operatingHours);
  const operationalModeHint = describeOperationalMode(
    draft.manualOperationalStatus,
    draftSchedule
  );
  const pendingOwnDeliveryRequest = storeRequests.some(
    (request) => request.status === "pending" && typeof request.changes?.hasOwnDelivery === "boolean"
  );

  React.useEffect(() => {
    setDraft(buildStoreSettingsDraft(storeConfig));
  }, [storeConfig]);

  const historyItems = storeRequests.map((request) => ({
    id: request._id,
    title: request.store?.name || "Tienda",
    subtitle: "Solicitud de actualizacion",
    status: request.status,
    date: request.submittedAt,
    rejectionReason: request.rejectionReason,
    details: Object.keys(request.changes || {}).map((key) => `${key} actualizado`),
  }));

  const handleSubmit = async () => {
    const originalCoordinates = buildStoreSettingsDraft(storeConfig).coordinates;
    const coordinatesChanged =
      originalCoordinates.latitude !== draft.coordinates.latitude ||
      originalCoordinates.longitude !== draft.coordinates.longitude;
    if (coordinatesChanged && !hasValidCoordinates) {
      setMessage("Ingresa una latitud entre -90 y 90 y una longitud entre -180 y 180.");
      return;
    }

    const changes = buildStoreChangesPayload(storeConfig, draft);
    if (Object.keys(changes).length === 0) {
      setMessage("No hay cambios para enviar.");
      return;
    }

    const success = await onSubmitChanges(changes);
    setMessage(success ? "Solicitud enviada correctamente." : "No se pudo enviar la solicitud.");
  };

  const requestOwnDelivery = async (enabled: boolean) => {
    const success = await onSubmitChanges({ hasOwnDelivery: enabled });
    setMessage(
      success
        ? `Solicitud para ${enabled ? "activar" : "desactivar"} repartidores propios enviada al administrador.`
        : "No se pudo enviar la solicitud."
    );
  };

  return (
    <div className="space-y-5">
      <DashboardPanel tone="subtle">
        <DashboardPanelBody className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
          <div>
            <DashboardEyebrow>Configuracion</DashboardEyebrow>
            <DashboardTitle className="mt-1 text-[17px]">Mi tienda</DashboardTitle>
            <DashboardDescription className="mt-1">
              Agrupa datos operativos, disponibilidad y delivery antes de enviar cambios al administrador.
            </DashboardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DashboardStatusPill tone={draftOperationalState.effectiveIsOpen ? "success" : "danger"}>
              {draftOperationalState.effectiveIsOpen ? "Abierta" : "Cerrada"}
              {draft.manualOperationalStatus === "auto" ? " · horario" : " · manual"}
            </DashboardStatusPill>
            <DashboardStatusPill tone={draft.highDemandMode ? "warning" : "neutral"}>
              {draft.highDemandMode ? "Alta demanda" : "Operacion normal"}
            </DashboardStatusPill>
            <DashboardStatusPill tone="neutral">
              {storeRequests.filter((request) => request.status === "pending").length} pendientes
            </DashboardStatusPill>
          </div>
        </DashboardPanelBody>
      </DashboardPanel>

      {message ? (
        <div className="border-2 border-[#20096F]/20 bg-[#eff2ff] px-4 py-3 text-sm font-semibold text-[#20096F]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <DashboardPanel>
          <DashboardPanelHeader>
            <DashboardEyebrow>Perfil</DashboardEyebrow>
            <DashboardTitle className="text-[17px]">Informacion general</DashboardTitle>
            <DashboardDescription>Datos visibles y operativos del negocio.</DashboardDescription>
          </DashboardPanelHeader>
          <DashboardPanelBody className="space-y-4">
            <div>
              <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                Nombre de la tienda
              </Label>
              <Input
                className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                value={draft.name}
                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Telefono
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.contact.phone}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      contact: { ...current.contact, phone: event.target.value },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Email
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.contact.email}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      contact: { ...current.contact, email: event.target.value },
                    }))
                  }
                />
              </div>
            </div>

            <div>
              <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                Encargado
              </Label>
              <Input
                className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                value={draft.contact.manager}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    contact: { ...current.contact, manager: event.target.value },
                  }))
                }
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Calle
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.address.street}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      address: { ...current.address, street: event.target.value },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Ciudad
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.address.city}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      address: { ...current.address, city: event.target.value },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Estado
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.address.state}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      address: { ...current.address, state: event.target.value },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Codigo postal
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  value={draft.address.postalCode}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      address: { ...current.address, postalCode: event.target.value },
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-3 border-t-2 border-gray-200 pt-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-900">Ubicacion de la tienda</p>
                  <p className="mt-1 text-xs text-gray-500">
                    Arrastra el marcador o selecciona un punto del mapa para ajustar la ubicacion exacta.
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={useCurrentLocation} disabled={isLocating}>
                  <Navigation className="size-4" />
                  {isLocating ? "Buscando ubicación..." : "Usar mi ubicación actual"}
                </Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="store-latitude" className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                    Latitud
                  </Label>
                  <Input
                    id="store-latitude"
                    className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                    type="number"
                    min={-90}
                    max={90}
                    step="any"
                    placeholder="Ej. 20.5888"
                    value={draft.coordinates.latitude}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        coordinates: { ...current.coordinates, latitude: event.target.value },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="store-longitude" className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                    Longitud
                  </Label>
                  <Input
                    id="store-longitude"
                    className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                    type="number"
                    min={-180}
                    max={180}
                    step="any"
                    placeholder="Ej. -100.3899"
                    value={draft.coordinates.longitude}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        coordinates: { ...current.coordinates, longitude: event.target.value },
                      }))
                    }
                  />
                </div>
              </div>
              <div className="overflow-hidden border-2 border-gray-200">
                <MapboxMap
                  className="h-[280px] w-full"
                  center={mapCenter}
                  zoom={hasValidCoordinates ? 16 : 12}
                  markers={locationMarkers}
                  onClick={setCoordinatesFromPoint}
                />
              </div>
              {hasValidCoordinates ? (
                <p className="text-xs text-gray-500">
                  Coordenadas: {latitude.toFixed(6)}, {longitude.toFixed(6)}
                </p>
              ) : null}
            </div>
          </DashboardPanelBody>
        </DashboardPanel>

        <DashboardPanel>
          <DashboardPanelHeader>
            <DashboardEyebrow>Operacion</DashboardEyebrow>
            <DashboardTitle className="text-[17px]">Servicio y delivery</DashboardTitle>
            <DashboardDescription>Disponibilidad, tipos de servicio y parametros de entrega.</DashboardDescription>
          </DashboardPanelHeader>
          <DashboardPanelBody className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="border-2 border-gray-200 bg-[#fafafa] px-3 py-3">
                <p className="text-sm font-medium text-gray-900">Estado de la tienda</p>
                <div
                  role="radiogroup"
                  aria-label="Estado de la tienda"
                  className="mt-2 grid grid-cols-3 gap-1"
                >
                  {operationalModeOptions.map((option) => {
                    const active = draft.manualOperationalStatus === option.value;
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            manualOperationalStatus: option.value,
                            isOpen: option.value !== "closed",
                          }))
                        }
                        className={`inline-flex flex-col items-center gap-1 border-2 px-1 py-1.5 text-[10px] font-black uppercase tracking-wide transition-colors ${
                          active
                            ? "border-[#09193B] bg-[#09193B] text-white"
                            : "border-gray-200 bg-white text-gray-600 hover:border-[#09193B] hover:text-[#09193B]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[13px] text-gray-600">{operationalModeHint}</p>
              </div>
              <div className="border-2 border-gray-200 bg-[#fafafa] px-3 py-3">
                <div className="flex items-center gap-2">
                <Checkbox
                  id="draft-high-demand"
                  checked={draft.highDemandMode}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({
                      ...current,
                      highDemandMode: Boolean(checked),
                      serviceTypes: {
                        ...current.serviceTypes,
                        onDemand: Boolean(checked),
                      },
                    }))
                  }
                />
                  <Label htmlFor="draft-high-demand">Alta demanda</Label>
                </div>
                <p className="mt-2 text-[13px] text-gray-600">
                  El cliente ve que su pedido puede tardar mas y se suman los minutos extra al estimado
                  cuando la cocina va saturada.
                </p>
              </div>
              <div className="border-2 border-gray-200 bg-[#fafafa] px-3 py-3">
                <div className="flex items-center gap-2">
                <Checkbox
                  id="draft-delivery"
                  checked={draft.serviceTypes.delivery}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({
                      ...current,
                      serviceTypes: { ...current.serviceTypes, delivery: Boolean(checked) },
                    }))
                  }
                />
                  <Label htmlFor="draft-delivery">Entrega a domicilio</Label>
                </div>
                <p className="mt-2 text-[13px] text-gray-600">Mantiene habilitado el flujo de delivery.</p>
              </div>
              <div className="border-2 border-gray-200 bg-[#fafafa] px-3 py-3">
                <div className="flex items-center gap-2">
                <Checkbox
                  id="draft-pickup"
                  checked={draft.serviceTypes.pickup}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({
                      ...current,
                      serviceTypes: { ...current.serviceTypes, pickup: Boolean(checked) },
                    }))
                  }
                />
                  <Label htmlFor="draft-pickup">Recoger en tienda</Label>
                </div>
                <p className="mt-2 text-[13px] text-gray-600">Permite pedidos para recoger en sucursal.</p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Radio de entrega
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  type="number"
                  value={draft.serviceTypes.deliveryRadius}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      serviceTypes: {
                        ...current.serviceTypes,
                        deliveryRadius: Number(event.target.value) || 0,
                      },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Pedido minimo
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  type="number"
                  value={draft.serviceTypes.minimumOrderDelivery}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      serviceTypes: {
                        ...current.serviceTypes,
                        minimumOrderDelivery: Number(event.target.value) || 0,
                      },
                    }))
                  }
                />
              </div>
              <div>
                <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                  Minutos extra por alta demanda
                </Label>
                <Input
                  className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                  type="number"
                  value={draft.serviceTypes.onDemandExtraMinutes}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      serviceTypes: {
                        ...current.serviceTypes,
                        onDemandExtraMinutes: Number(event.target.value) || 0,
                      },
                    }))
                  }
                />
              </div>
            </div>

            <div className="border-2 border-gray-200 bg-[#fafafa] px-4 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-black text-[#09193B]">Repartidores propios</p>
                  <p className="mt-1 text-[13px] text-gray-600">
                    {storeConfig?.hasOwnDelivery
                      ? "Activo. Puedes administrar tus zonas y precios de entrega abajo."
                      : "Inactivo. El mapa y los precios propios permanecen ocultos."}
                  </p>
                  <p className="mt-1 text-[13px] text-gray-600">
                    Esta configuracion aplica solo a tu tienda y cualquier cambio requiere aprobacion del administrador.
                  </p>
                  <div className="mt-2 grid gap-1 text-[13px] text-gray-600 sm:grid-cols-2">
                    <p>Plan: {storeConfig?.commercial?.reviewRequired ? "Pendiente de revisión" : storeConfig?.commercial?.name || "Sin asignar"}</p>
                    <p>Comisión sobre productos: {storeConfig?.commercial ? `${storeConfig.commercial.commissionPercent}%` : "según convenio"}</p>
                    <p>Tope mensual: {storeConfig?.commercial?.monthlyCommissionCap ? `$${storeConfig.commercial.monthlyCommissionCap.toFixed(2)} MXN` : "Sin tope"}</p>
                    <p>Tarifa de servicio: {storeConfig?.commercial ? `$${storeConfig.commercial.serviceFee.toFixed(2)} MXN` : "Según convenio"}</p>
                    <p>Pagos en línea: {storeConfig?.commercial?.onlinePaymentsEnabled ? "Activos" : "Inactivos"}</p>
                    <p>Badge: {storeConfig?.commercial?.premiumBadgeEnabled ? "Activo" : "Inactivo"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium text-gray-700">
                    {pendingOwnDeliveryRequest
                      ? "Solicitud pendiente"
                      : storeConfig?.hasOwnDelivery
                        ? "Habilitado"
                        : "Deshabilitado"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Repartidores propios"
                    aria-checked={Boolean(storeConfig?.hasOwnDelivery)}
                    disabled={submitting || pendingOwnDeliveryRequest}
                    onClick={() => requestOwnDelivery(!storeConfig?.hasOwnDelivery)}
                    className={`relative h-7 w-12 rounded-none border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      storeConfig?.hasOwnDelivery ? "border-[#09193B] bg-[#09193B]" : "border-gray-300 bg-gray-200"
                    }`}
                  >
                    <span
                      className={`absolute left-0.5 top-0.5 h-5 w-5 bg-white transition-transform ${
                        storeConfig?.hasOwnDelivery ? "translate-x-[22px]" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                className="h-10 rounded-none bg-[#EB1902] px-4 text-[11px] font-black uppercase tracking-wide text-white hover:bg-[#c11300]"
                disabled={submitting}
                onClick={handleSubmit}
              >
                {submitting ? "Enviando..." : "Solicitar cambios"}
              </Button>
            </div>
          </DashboardPanelBody>
        </DashboardPanel>
      </div>

      {storeConfig?.hasOwnDelivery ? (
        <DashboardPanel>
          <DashboardPanelBody className="py-5">
            <DeliveryZonesAdmin
              storeId={storeConfig._id}
              simple
              center={
                typeof storeConfig.coordinates?.latitude === "number" &&
                typeof storeConfig.coordinates?.longitude === "number"
                  ? { lat: storeConfig.coordinates.latitude, lng: storeConfig.coordinates.longitude }
                  : undefined
              }
            />
          </DashboardPanelBody>
        </DashboardPanel>
      ) : null}

      <DashboardPanel>
        <DashboardPanelHeader>
          <DashboardEyebrow>Horarios</DashboardEyebrow>
          <DashboardTitle className="text-[17px]">Disponibilidad semanal</DashboardTitle>
          <DashboardDescription>Define los horarios operativos por dia y mantenlos claros para el admin.</DashboardDescription>
        </DashboardPanelHeader>
        <DashboardPanelBody className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {weekdays.map((day) => (
            <div key={day.key}>
              <Label className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-500">
                {day.label}
              </Label>
              <Input
                className="mt-1 h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                value={draft.operatingHours[day.key as keyof StoreSettingsDraft["operatingHours"]]}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    operatingHours: {
                      ...current.operatingHours,
                      [day.key]: event.target.value,
                    },
                  }))
                }
              />
            </div>
          ))}
        </DashboardPanelBody>
      </DashboardPanel>

      <DashboardPanel>
        <DashboardPanelHeader>
          <DashboardEyebrow>Pedidos programados</DashboardEyebrow>
          <DashboardTitle className="text-[17px]">Preparación y límites</DashboardTitle>
          <DashboardDescription>
            Puedes reducir tus límites, pero el horario global de reparto siempre tiene prioridad.
          </DashboardDescription>
        </DashboardPanelHeader>
        <DashboardPanelBody className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        <label className="flex items-center gap-2 border-2 border-gray-200 p-3 text-sm font-semibold text-[#09193B]">
            <input
              type="checkbox"
              checked={draft.scheduledOrdersEnabled}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  scheduledOrdersEnabled: event.target.checked,
                }))
              }
            />
            Aceptar pedidos programados
          </label>
          {([
            ["minimumPreparationMinutes", "Preparación mínima (min)"],
            ["scheduledOrderIntervalMinutes", "Duración del intervalo (min)"],
            ["maximumScheduledDays", "Días máximos"],
            ["lastDeliveryOrderMinutesBeforeClose", "Última entrega antes de cerrar (min)"],
            ["lastPickupOrderMinutesBeforeClose", "Última recolección antes de cerrar (min)"],
          ] as Array<[keyof StoreSettingsDraft, string]>).map(([key, label]) => (
            <label key={key} className="text-sm">
              <span className="mb-1 block font-medium text-gray-700">{label}</span>
              <Input
                type="number"
                min={key === "scheduledOrderIntervalMinutes" ? 30 : 0}
                step={key === "scheduledOrderIntervalMinutes" ? 30 : 1}
                className="h-10 rounded-none border-2 border-gray-200 shadow-none focus-visible:ring-0"
                value={Number(draft[key])}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [key]: Number(event.target.value),
                  }))
                }
              />
            </label>
          ))}
        </DashboardPanelBody>
      </DashboardPanel>

      <RequestStatusList
        title="Historial de solicitudes"
        description="Seguimiento de cambios enviados al administrador."
        emptyMessage="No hay solicitudes de tienda registradas."
        items={historyItems}
      />
    </div>
  );
}
