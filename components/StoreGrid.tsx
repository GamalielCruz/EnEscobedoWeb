"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import { AnimatedHourglass } from "@/components/AnimatedHourglass";

import { getStoreOperationalState, getStoreServiceTiming } from "@/lib/storeOperationalState";
import { getStorePath } from "@/lib/store-url";
import { urlFor } from "@/sanity/lib/image";

interface Store {
  _id: string;
  name?: string;
  storeId?: string;
  slug?: { current?: string };
  image?: any;
  coverImage?: any;
  address?: {
    street?: string;
    city?: string;
    state?: string;
  };
  operatingHours?: {
    monday?: string;
    tuesday?: string;
    wednesday?: string;
    thursday?: string;
    friday?: string;
    saturday?: string;
    sunday?: string;
  };
  deliveryFee?: number;
  deliveryTimeMin?: number;
  deliveryTimeMax?: number;
  averageDeliveryTime?: number;
  isActive?: boolean;
  isOpen?: boolean;
  manualOperationalStatus?: "open" | "closed" | "auto";
  highDemandMode?: boolean;
  promotionalMessages?: string[];
  promotionalMessagesEnabled?: boolean;
  premiumBadgeEnabled?: boolean;
  serviceTypes?: {
    onDemand?: boolean;
    onDemandExtraMinutes?: number;
  };
}

interface StoreGridProps {
  stores: Store[];
}

const DAYS = [
  ["monday", "Lun"],
  ["tuesday", "Mar"],
  ["wednesday", "Mié"],
  ["thursday", "Jue"],
  ["friday", "Vie"],
  ["saturday", "Sáb"],
  ["sunday", "Dom"],
] as const;

const HIGH_DEMAND_MESSAGE = "high-demand" as const;
// Cadencia de la franja: cada 7 s la frase actual sube y sale; solo cuando ya
// se fue, la siguiente entra desde abajo. Ambas fases son cortas.
const MESSAGE_CYCLE_MS = 7000;
const MESSAGE_ROLL_MS = 420;

const DEFAULT_MESSAGES = [
  "¡Pásele! Estamos preparando todo rico y calientito.",
  "Recién hecho, con ese sabor que se antoja.",
  "Su próximo antojo puede estar listo en minutos.",
];

// Texto que sube letra por letra y queda flotando, como los globos de /drive.
// Se remonta con `key` al cambiar de frase, así cada frase nueva vuelve a subir.
function FloatingText({ text }: { text: string }) {
  let letterIndex = 0;
  return (
    <span aria-label={text} className="inline-flex flex-wrap items-baseline gap-x-[0.25em]">
      {text.split(" ").map((word, wordIndex) => (
        <span key={wordIndex} aria-hidden="true" className="inline-flex whitespace-nowrap">
          {Array.from(word).map((letter) => {
            const sequence = letterIndex;
            letterIndex += 1;
            return (
              <span
                key={sequence}
                className="store-letter-float inline-block"
                style={{ animationDelay: `${(-(sequence * 0.2)).toFixed(2)}s` }}
              >
                {letter}
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}

// Horario de la tarjeta. Antes era un <details> nativo, que solo se cerraba con
// otro clic en la flecha; ahora se cierra al tocar fuera, al deslizar o hacer
// scroll y con Escape.
function StoreHoursDisclosure({
  isOpen,
  hours,
}: {
  isOpen: boolean;
  hours?: Store["operatingHours"];
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    // Deslizar en móvil o hacer scroll con la rueda también lo cierra.
    window.addEventListener("scroll", close, true);
    window.addEventListener("touchmove", close, { passive: true });
    window.addEventListener("wheel", close, { passive: true });

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("touchmove", close);
      window.removeEventListener("wheel", close);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={`flex cursor-pointer items-center gap-1 font-medium ${isOpen ? "text-green-600" : "text-red-500"}`}
      >
        <span className="relative flex h-2 w-2">
          {isOpen && <span className="absolute h-full w-full animate-ping rounded-full bg-green-500 opacity-60 motion-reduce:animate-none" />}
          <span className={`relative h-2 w-2 rounded-full ${isOpen ? "bg-green-500" : "bg-red-500"}`} />
        </span>
        {isOpen ? "Abierto" : "Cerrado"}
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        // Panel flotante: no reacomoda la tarjeta ni estira las demas.
        <div
          id={panelId}
          className="absolute left-0 top-full z-30 mt-1 grid w-56 grid-cols-2 gap-x-3 gap-y-1 rounded-md border border-gray-200 bg-white p-2 text-[11px] text-gray-600 shadow-lg"
        >
          {DAYS.map(([day, label]) => (
            <span key={day}>
              <strong className="text-gray-800">{label}</strong> {hours?.[day as keyof NonNullable<Store["operatingHours"]>] || "Cerrado"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StoreGrid({ stores }: StoreGridProps) {
  const [mounted, setMounted] = useState(false);
  // `phase`: quieta, saliendo o entrando. Nunca hay dos frases visibles.
  const [ticker, setTicker] = useState<{ index: number; phase: "in" | "out" }>({
    index: 0,
    phase: "in",
  });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setMounted(true);
    const interval = setInterval(() => {
      setTicker((state) => ({ ...state, phase: "out" }));
    }, MESSAGE_CYCLE_MS);
    return () => clearInterval(interval);
  }, []);

  // Termina de salir y recién entonces cambia el texto y entra la siguiente.
  useEffect(() => {
    if (ticker.phase !== "out") return;
    const timer = setTimeout(() => {
      setTicker((state) => ({ index: state.index + 1, phase: "in" }));
      setTick((value) => value + 1);
    }, MESSAGE_ROLL_MS);
    return () => clearTimeout(timer);
  }, [ticker.phase, ticker.index]);

  if (!stores || stores.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-gray-500">No hay tiendas disponibles</p>
      </div>
    );
  }

  return (
    <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {stores.map((store) => {
        const storeState = getStoreOperationalState(store);
        const isOpen = mounted ? storeState.effectiveIsOpen : false;
        const timing = getStoreServiceTiming(store);

        // Una sola franja rotatoria: alta demanda primero, luego las frases de la tienda.
        const configuredMessages = store.promotionalMessages?.filter(Boolean) || [];
        const promoMessages = configuredMessages.length ? configuredMessages : DEFAULT_MESSAGES;
        const messages: Array<string | typeof HIGH_DEMAND_MESSAGE> = [
          ...(timing.highDemandMode ? [HIGH_DEMAND_MESSAGE] : []),
          ...(isOpen && store.promotionalMessagesEnabled ? promoMessages : []),
        ];

        return (
          <article
            key={store._id}
            className="group flex flex-col bg-white shadow-md transition-shadow duration-200 hover:shadow-lg"
          >
            <Link href={getStorePath(store)} className="relative block h-48 w-full overflow-hidden bg-black">
              {store.coverImage ? (
                <Image
                  src={urlFor(store.coverImage).width(600).height(400).url()}
                  alt={store.name || "Tienda"}
                  fill
                  className="object-cover transition-transform duration-200 group-hover:scale-105"
                  sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 25vw"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-100 to-gray-200">
                  <span className="text-4xl font-bold text-white">
                    {store.name?.charAt(0) || "T"}
                  </span>
                </div>
              )}

              {store.image && (
                <div className="absolute bottom-2 left-2 h-16 w-16 overflow-hidden rounded-full border-2 border-white bg-white shadow-lg">
                  <Image
                    src={urlFor(store.image).width(100).height(100).url()}
                    alt={store.name || "Logo"}
                    fill
                    className="object-cover"
                  />
                </div>
              )}
            </Link>

            <div className="space-y-2 p-4">
              <Link href={getStorePath(store)} className="block space-y-2">
                <div className="flex items-center gap-2">
                  <h3 className="min-w-0 line-clamp-1 text-lg font-bold text-black">{store.name}</h3>
                  {store.premiumBadgeEnabled ? (
                    <Image src="/elmenuplus.png" alt="ElMenu Plus" title="Restaurante participante del Plan Premium de ElMenu, con pagos en línea y beneficios para sus clientes." width={28} height={28} className="shrink-0" />
                  ) : null}
                </div>

                {store.address && (
                  <p className="line-clamp-1 text-xs text-black">
                    {store.address.city}, {store.address.state}
                  </p>
                )}
              </Link>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <StoreHoursDisclosure isOpen={isOpen} hours={store.operatingHours} />
                {timing.label && (
                  <>
                    <span className="text-gray-900">Entrega:</span>
                    <span className="text-gray-900">{timing.label}</span>
                  </>
                )}
              </div>
              {messages.length > 0 && (
                <div className="min-h-8 overflow-hidden">
                  {(() => {
                    const current = messages[ticker.index % messages.length];
                    const motion = ticker.phase === "out" ? "store-line-out" : "store-line-in";

                    if (current === HIGH_DEMAND_MESSAGE) {
                      return (
                        <p key={`${tick}-demand`} className={`${motion} flex items-center gap-1 text-xs font-medium text-amber-700`}>
                          <AnimatedHourglass className="h-4 w-4 shrink-0" />
                          <FloatingText text="· Los pedidos pueden tardar mas" />
                        </p>
                      );
                    }
                    return (
                      <p key={`${tick}-${current}`} className={`${motion} line-clamp-2 text-xs italic text-gray-600`}>
                        <FloatingText text={current} />
                      </p>
                    );
                  })()}
                </div>
              )}
            </div>
          </article>
        );
      })}
      <style jsx>{`
        /* La tarjeta abierta se dibuja encima de sus vecinas. */
        @keyframes message-cycle {
          0% { opacity: 0; transform: translateY(4px); }
          10%, 82% { opacity: 1; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(-4px); }
        }

      `}</style>
    </div>
  );
}
