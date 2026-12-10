"use client";

import { useState, useCallback } from "react";
import { mapboxForwardGeocode } from "@/lib/mapbox";
import { MapPin, Loader2, CheckCircle, Store, AlertCircle, Clock } from "lucide-react";
import { CustomerAddressWithCoords } from "@/lib/clickCollect";
import { calculateDistance } from "@/lib/clickCollect";
import { CustomerAddress as StoredAddress } from "@/lib/customer-address";
import { AddressManager } from "./AddressManager";

interface ModernDeliveryFlowProps {
  userId: string;
  onComplete: (data: {
    customerAddress: CustomerAddressWithCoords;
    selectedStore: any;
    shippingCost: number;
    distanceKm: number;
  }) => void;
  filterStoreId?: string;
}

type FlowStep = 'address' | 'validating' | 'finding-stores' | 'store-selection' | 'complete';

type DeliveryQuote = {
  allowed: boolean;
  finalPrice: number | null;
  deliveryBasePrice?: number;
  deliveryBenefitDiscount?: number;
  deliveryBenefitAbsorbedBy?: "platform" | "restaurant" | null;
  zone: { id: string; name: string; basePrice: number } | null;
  demandMultiplier: number;
  scheduleMultiplier: number;
  reason?: string;
  debug?: string[];
};

/** Estado de espera del flujo: mismo lenguaje que el checkout (spinner rojo,
 *  título navy en mayúsculas y tarjeta de borde recto). */
function FlowLoading({ label, detail }: { label: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 border-2 border-gray-200 bg-white px-4 py-10 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-[#EB1902]" aria-hidden />
      <p className="text-sm font-black uppercase tracking-wide text-[#09193B]">{label}</p>
      {detail && <p className="max-w-xs text-xs leading-relaxed text-gray-500">{detail}</p>}
    </div>
  );
}

export default function ModernDeliveryFlow({ userId, onComplete, filterStoreId }: ModernDeliveryFlowProps) {
  // Estados del flujo
  const [currentStep, setCurrentStep] = useState<FlowStep>('address');
  const [customerAddress, setCustomerAddress] = useState<CustomerAddressWithCoords | null>(null);
  const [nearbyStores, setNearbyStores] = useState<any[]>([]);
  const [selectedStore, setSelectedStore] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Mapbox GL se carga solo (hooks/useMapbox): no hay script externo que
  // esperar, así que el formulario de direcciones nunca queda deshabilitado.
  const [deliveryQuote, setDeliveryQuote] = useState<DeliveryQuote | null>(null);

  // Mapa declarativo: la posición del marcador vive en customerAddress
  // (mismo estado que se envía al servidor).

  // Geocodificar dirección (Mapbox Geocoding v6)
  const geocodeAddress = useCallback(
    async (address: string): Promise<CustomerAddressWithCoords | null> => {
      const [match] = await mapboxForwardGeocode(address, {
        limit: 1,
        country: 'mx',
        language: 'es',
      });
      if (!match) return null;
      return {
        street: match.street || match.fullAddress || address,
        city: match.city || '',
        state: match.state || '',
        country: match.country || 'México',
        postalCode: match.postalCode || '',
        latitude: match.latitude,
        longitude: match.longitude,
      };
    },
    []
  );

  // Buscar tiendas cercanas
  const findNearbyStores = useCallback(async (address: CustomerAddressWithCoords) => {
    try {
      const response = await fetch('/api/nearest-store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latitude: address.latitude,
          longitude: address.longitude,
          filterStoreId: filterStoreId,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.data.stores) {
          return data.data.stores.slice(0, 3); // Top 3 tiendas más cercanas
        }
      }
      return [];
    } catch (error) {
      console.error('Error buscando tiendas:', error);
      return [];
    }
  }, [filterStoreId]);

  const fetchDeliveryQuote = useCallback(async (address: CustomerAddressWithCoords) => {
    if (!address.latitude || !address.longitude) {
      return null;
    }

    try {
      const response = await fetch('/api/delivery-pricing/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latitude: address.latitude,
          longitude: address.longitude,
          storeId: filterStoreId,
          orderDate: new Date().toISOString(),
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'No se pudo calcular el envio');
      }

      return data.quote as DeliveryQuote;
    } catch (error) {
      console.error('Error calculando envio por zona:', error);
      return null;
    }
  }, [filterStoreId]);

  // Zona + tiendas para la dirección ya confirmada en la libreta. El pin se
  // confirmó una sola vez en AddressForm, así que no hay segunda pantalla de
  // mapa: pasamos directo a la selección de sucursal.
  const findStoresForAddress = useCallback(
    async (address: CustomerAddressWithCoords) => {
      setCurrentStep('finding-stores');
      setDeliveryQuote(null);
      setError(null);

      const quote = await fetchDeliveryQuote(address);

      if (!quote) {
        setError('No pudimos calcular el costo de envío. Intenta de nuevo.');
        setCurrentStep('address');
        return;
      }

      if (!quote.allowed || quote.finalPrice == null) {
        setDeliveryQuote(quote);
        setError(quote.reason || 'Esta ubicación está fuera de nuestras zonas de entrega.');
        setCurrentStep('address');
        return;
      }

      const stores = await findNearbyStores(address);

      if (stores.length === 0) {
        setError('No encontramos tiendas cercanas a tu dirección. Intenta con otra ubicación.');
        setCurrentStep('address');
        return;
      }

      setDeliveryQuote(quote);
      setNearbyStores(stores);
      setCurrentStep('store-selection');
    },
    [fetchDeliveryQuote, findNearbyStores]
  );

  const handleSavedAddress = useCallback(async (saved: StoredAddress) => {
    setError(null);
    setCurrentStep('validating');

    const hasCoordinates =
      typeof saved.latitude === 'number' &&
      typeof saved.longitude === 'number';
    const address = hasCoordinates
      ? {
          street: saved.street,
          city: saved.city,
          state: saved.state,
          country: saved.country,
          postalCode: saved.postalCode,
          latitude: saved.latitude,
          longitude: saved.longitude,
        }
      : await geocodeAddress(saved.formattedAddress);

    if (!address) {
      setError("No pudimos ubicar esta dirección. Elige otra o agrega una nueva.");
      setCurrentStep('address');
      return;
    }

    setCustomerAddress(address);
    await findStoresForAddress(address);
  }, [geocodeAddress, findStoresForAddress]);

  // Manejar selección de tienda
  const handleStoreSelection = useCallback((store: any) => {
    if (!customerAddress || !deliveryQuote?.allowed || deliveryQuote.finalPrice == null) return;

    const distance = calculateDistance(
      customerAddress.latitude!,
      customerAddress.longitude!,
      store.coordinates.latitude,
      store.coordinates.longitude
    );

    const shippingCost = deliveryQuote.finalPrice;

    setSelectedStore(store);
    setCurrentStep('complete');

    onComplete({
      customerAddress,
      selectedStore: store,
      shippingCost,
      distanceKm: distance,
    });
  }, [customerAddress, deliveryQuote, onComplete]);

  // Renderizar paso de dirección
  if (currentStep === 'address') {
    return (
      <div className="space-y-4">
        {/* Libreta de direcciones: el MISMO componente que usa /direcciones
            (AddressManager → useUserAddresses → /api/user/addresses). Al
            tocar una dirección, el flujo continúa con ella y sus coordenadas. */}
        <AddressManager
          userId={userId}
          onSelect={(address) => void handleSavedAddress(address)}
          autoOpenForm
        />

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 p-4 bg-red-50 border border-red-200 rounded-xl">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        {/* Sin loader: Mapbox se carga solo cuando el mapa aparece. */}
      </div>
    );
  }

  // Renderizar validación / geocoding
  if (currentStep === 'validating') {
    return <FlowLoading label="Validando dirección" />;
  }

  // Renderizar buscando tiendas
  if (currentStep === 'finding-stores') {
    return (
      <FlowLoading
        label={filterStoreId ? "Calculando envío" : "Buscando tiendas cercanas"}
        detail="Estamos revisando la cobertura de entrega para tu dirección."
      />
    );
  }

  // Renderizar selección de tienda
  if (currentStep === 'store-selection' && customerAddress) {
    const isOutsidePolygon = !deliveryQuote?.zone;

    return (
      <div className="space-y-4">
        {/* Header con dirección confirmada */}
        <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-200">
            <div className="flex items-center gap-2 overflow-hidden">
                <MapPin className="w-4 h-4 text-gray-500 flex-shrink-0" />
                <p className="text-sm text-gray-700 truncate">
                    {customerAddress.street}, {customerAddress.city}
                </p>
            </div>
            <button
                onClick={() => setCurrentStep('address')}
                className="text-xs text-blue-600 font-medium hover:underline ml-2 flex-shrink-0"
            >
                Editar
            </button>
        </div>

        {isOutsidePolygon ? (
          <div className="border-2 border-[#09193B] bg-white p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-[#EB1902] text-white">
                <AlertCircle className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#EB1902]">
                  Fuera de cobertura
                </p>
                <h4 className="mt-1 text-base font-black text-[#09193B]">
                  Servicio no disponible
                </h4>
                <p className="mt-1 text-sm text-gray-600">
                  La ubicación seleccionada está fuera de nuestras zonas de entrega a domicilio.
                </p>
                <button
                  onClick={() => setCurrentStep('address')}
                  className="mt-3 inline-flex items-center gap-2 bg-[#EB1902] px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white transition-colors hover:bg-[#c11300]"
                >
                  <MapPin className="h-4 w-4" />
                  Editar ubicación
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Título simplificado */}
            <h3 className="text-md font-semibold text-gray-900 px-1">
                Opciones de envío
            </h3>

            {deliveryQuote && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
                <span className="font-semibold">Zona:</span> {deliveryQuote.zone?.name || "Tarifa especial"}
              </div>
            )}

            {/* Lista de tiendas simplificada con animaciones */}
            <style>{`
              @keyframes pulse-border {
                0%, 100% {
                  border-color: rgb(251, 113, 133);
                  box-shadow: 0 0 0 0 rgba(251, 113, 133, 0.7);
                }
                50% {
                  border-color: rgb(239, 68, 68);
                  box-shadow: 0 0 0 8px rgba(239, 68, 68, 0);
                }
              }
              
              @keyframes slide-up {
                from {
                  opacity: 0;
                  transform: translateY(20px);
                }
                to {
                  opacity: 1;
                  transform: translateY(0);
                }
              }
              
              @keyframes bounce-subtle {
                0%, 100% {
                  transform: translateY(0);
                }
                50% {
                  transform: translateY(-4px);
                }
              }
              
              .store-option-animate {
                animation: slide-up 0.5s ease-out forwards;
              }
              
              .store-option-animate:nth-child(1) {
                animation-delay: 0.1s;
              }
              
              .store-option-animate:nth-child(2) {
                animation-delay: 0.2s;
              }
              
              .store-option-animate:nth-child(3) {
                animation-delay: 0.3s;
              }
              
              .pulse-animation {
                animation: pulse-border 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
              }
              
              .bounce-animation {
                animation: bounce-subtle 2s infinite;
              }
            `}</style>
            
            <div className="space-y-3">
              {nearbyStores.map((store, index) => {
                const distance = calculateDistance(
                  customerAddress.latitude!,
                  customerAddress.longitude!,
                  store.coordinates.latitude,
                  store.coordinates.longitude
                );
                const shippingCost = deliveryQuote?.finalPrice ?? 0;
                // Estimación simple: 20 min base + 3 min por km
                const estimatedTime = Math.round(10 + (distance * 3));
                const isFastest = index === 0;

                return (
                  <button
                    key={store._id}
                    onClick={() => handleStoreSelection(store)}
                    className={`
                      w-full p-4 bg-white border-2 rounded-xl transition-all text-left group relative
                      hover:shadow-lg
                      ${isFastest 
                        ? 'pulse-animation border-rose-500 shadow-md' 
                        : 'border-rose-200 hover:border-rose-500'
                      }
                      store-option-animate
                    `}
                  >
                    {/* Badge de más rápido */}
                    {isFastest && (
                      <div className="absolute -top-3 right-6 bg-gradient-to-r from-[#eb1901] to-rose-600 text-white px-3 py-1 rounded-full text-xs font-bold shadow-lg bounce-animation">
                        ⚡ MÁS RÁPIDO
                      </div>
                    )}
                    
                    <div className="flex items-center justify-between">
                        <div>
                            <h4 className={`font-bold text-lg transition-colors ${
                              isFastest 
                                ? 'text-[#eb1901] group-hover:text-rose-700' 
                                : 'text-[#eb1901] group-hover:text-rose-600'
                            }`}>
                                
                            </h4>
                            <div className="flex items-center gap-3 mt-1 text-sm text-rose-600">
                                 <div className="flex items-center gap-1 group-hover:scale-110 transition-transform">
                                    <Clock className="w-8 h-8" />
                                    <span>~{estimatedTime} min</span>
                                 </div>
                                 <div className="flex items-center gap-1 group-hover:scale-110 transition-transform">
                                    <MapPin className="w-8 h-8" />
                                    <span>{distance.toFixed(1)} km</span>
                                 </div>
                            </div>
                        </div>
                        <div className="text-right group-hover:scale-110 transition-transform">
                            <span className="block text-lg font-bold text-[#000]">
                                ${shippingCost}
                            </span>
                            <span className="text-xs text-gray-500">
                                envío
                            </span>
                        </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  // Renderizar estado completo
  if (currentStep === 'complete' && selectedStore && customerAddress) {
    const distance = calculateDistance(
      customerAddress.latitude!,
      customerAddress.longitude!,
      selectedStore.coordinates.latitude,
      selectedStore.coordinates.longitude
    );
    const shippingCost = deliveryQuote?.finalPrice ?? 0;

    return (
      <div className="space-y-4">
        <div className="text-center py-6">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="w-8 h-8 text-green-600" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 mb-2">¡Todo listo!</h3>
          <p className="text-sm text-gray-600">
            Tu pedido será preparado y enviado desde:
          </p>
        </div>

        <div className="p-4 bg-white border-2 border-green-200 rounded-xl">
          <div className="flex items-start gap-3">
            <Store className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-gray-900">{selectedStore.name}</p>
              <p className="text-sm text-gray-600 mt-1">
                {selectedStore.address?.street}, {selectedStore.address?.city}
              </p>
              <div className="flex items-center gap-4 mt-2 text-sm">
                <span className="text-gray-700">📍 {distance.toFixed(1)} km</span>
                <span className="text-green-600 font-semibold">Envío: ${shippingCost} MXN</span>
              </div>
            </div>
          </div>
        </div>

        <button
          onClick={() => {
            setCurrentStep('address');
            setCustomerAddress(null);
            setNearbyStores([]);
            setSelectedStore(null);
            setError(null);
          }}
          className="w-full text-sm text-blue-600 hover:text-blue-800 underline"
        >
          Cambiar dirección o tienda
        </button>
      </div>
    );
  }

  return null;
}
