"use client";

import { useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  House,
  RotateCw,
  Search,
  ShoppingCart,
  UserRound,
} from "lucide-react";
import { MobileTabBarView, type MobileTabBarItem } from "@/components/MobileTabBarView";

// Alturas de la barra de Safari en iPhone: expandida (con campo de URL) y
// contraída (solo la píldora compacta). El tab bar, anclado al viewport
// visible, se apoya encima de la barra de Safari.
const SAFARI_EXPANDED = 66;
const SAFARI_COLLAPSED = 36;

const TAB_DEFS: Omit<MobileTabBarItem, "active">[] = [
  { href: "/", label: "Inicio", icon: House },
  { href: "/search", label: "Buscar", icon: Search },
  { href: "/orders", label: "Pedidos", icon: ClipboardList },
  { href: "/basket", label: "Carrito", icon: ShoppingCart, badge: "2" },
  { href: "/mi-perfil", label: "Perfil", icon: UserRound },
];

const DEMO_CARDS = [
  { name: "Tacos El Güero", meta: "Abierto · 20-30 min", tone: "bg-orange-100" },
  { name: "La Cocina de Claudia", meta: "Abierto · 15-25 min", tone: "bg-rose-100" },
  { name: "Sushi Kumo", meta: "Abierto · 30-40 min", tone: "bg-sky-100" },
  { name: "Pizzas Don Beto", meta: "Abierto · 25-35 min", tone: "bg-amber-100" },
  { name: "Jugos La Selva", meta: "Abierto · 10-20 min", tone: "bg-lime-100" },
  { name: "Panadería Aurora", meta: "Abierto · 15-25 min", tone: "bg-yellow-100" },
];

export function TabBarSimulator() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastScrollYRef = useRef(0);
  const [simulateSafari, setSimulateSafari] = useState(true);
  const [safariCollapsed, setSafariCollapsed] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [activeLabel, setActiveLabel] = useState("Inicio");

  const safariHeight =
    simulateSafari && safariCollapsed ? SAFARI_COLLAPSED : SAFARI_EXPANDED;

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const y = el.scrollTop;
    const prev = lastScrollYRef.current;
    const delta = y - prev;

    if (simulateSafari) {
      // Safari iOS contrae la barra al deslizar hacia abajo y la expande al
      // deslizar hacia arriba.
      if (delta > 2 && y > 30) setSafariCollapsed(true);
      else if (delta < -2) setSafariCollapsed(false);
    }

    // El header real se oculta al bajar y reaparece al subir.
    if (delta > 0 && y > 90) setHeaderHidden(true);
    else if (delta < 0) setHeaderHidden(false);

    lastScrollYRef.current = y;
    setScrollY(Math.round(y));
  };

  const nudgeScroll = (direction: 1 | -1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * 420, behavior: "smooth" });
  };

  const scrollToTop = () => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const tabs: MobileTabBarItem[] = TAB_DEFS.map((tab) => ({
    ...tab,
    active: tab.label === activeLabel,
  }));

  return (
    <div className="min-h-screen bg-[#f2f4f8] px-4 py-8">
      <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[auto_1fr] lg:items-start">
        {/* Marco del teléfono */}
        <div className="mx-auto w-full max-w-[390px]">
          <div className="relative mx-auto h-[720px] w-full overflow-hidden rounded-[40px] border-[10px] border-[#1b1b1f] bg-white shadow-[0_30px_60px_rgba(9,25,59,0.28)]">
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="h-full overflow-y-auto overscroll-contain"
            >
              {/* Header simulado: se oculta al bajar, igual que en la app */}
              <div
                className={`sticky top-0 z-10 border-b border-gray-100 bg-white/95 px-3 pb-2 pt-3 backdrop-blur-xl transition-transform duration-300 ${
                  headerHidden ? "-translate-y-full" : "translate-y-0"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-base font-extrabold tracking-tight text-[#09193B]">
                    El<span className="text-[#eb1901]">Menu</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-50 text-gray-500">
                      <Search className="h-4 w-4" />
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-50 text-gray-500">
                      <ShoppingCart className="h-4 w-4" />
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold leading-tight text-gray-600">
                  <span className="h-3 w-3 rounded-full bg-[#eb1901]" />
                  <span>Casa · C. Morelos 120</span>
                  <span className="text-gray-400">▾</span>
                </div>
              </div>

              <div className="space-y-3 px-3 pt-3" style={{ paddingBottom: 150 }}>
                <div className="rounded-2xl bg-[#09193B] p-4 text-white">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-white/60">
                    Cerca de ti
                  </p>
                  <p className="mt-1 text-base font-extrabold">
                    ¿Qué se te antoja hoy?
                  </p>
                  <p className="mt-0.5 text-xs text-white/70">
                    Desliza para probar el comportamiento del tab bar.
                  </p>
                </div>

                {DEMO_CARDS.map((card, index) => (
                  <div
                    key={card.name}
                    className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-2.5 shadow-[0_2px_10px_rgba(9,25,59,0.06)]"
                  >
                    <div
                      className={`h-14 w-14 shrink-0 rounded-xl ${card.tone}`}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#09193B]">
                        {card.name}
                      </p>
                      <p className="text-[11px] text-gray-500">{card.meta}</p>
                      <p className="text-[11px] text-gray-400">
                        Tarjeta {index + 1} de {DEMO_CARDS.length}
                      </p>
                    </div>
                  </div>
                ))}

                <p className="pb-4 pt-2 text-center text-[11px] text-gray-400">
                  Fin del contenido de prueba
                </p>
              </div>
            </div>

            {/* Tab bar: se apoya sobre la barra de Safari (viewport visible) */}
            <MobileTabBarView
              tabs={tabs}
              onSelect={(tab) => setActiveLabel(tab.label)}
              className="absolute inset-x-0 z-20 px-4 pb-2.5 transition-[bottom] duration-200 ease-out"
              style={{ bottom: safariHeight }}
            />

            {/* Barra de Safari simulada */}
            <div
              className="absolute inset-x-0 bottom-0 z-30 flex flex-col justify-end border-t border-gray-200/80 bg-[#f8f8f8]/90 px-3 backdrop-blur-xl transition-[height] duration-200 ease-out"
              style={{ height: safariHeight }}
            >
              {safariCollapsed ? (
                <div className="flex h-7 items-center gap-2 pb-1">
                  <button
                    type="button"
                    aria-label="Atrás"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="flex h-7 flex-1 items-center justify-center rounded-full bg-white px-3 text-[11px] font-semibold text-[#09193B] shadow-sm">
                    enescobedo.com
                  </div>
                  <button
                    type="button"
                    aria-label="Recargar"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Atrás"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <div className="flex h-8 flex-1 items-center justify-center rounded-full bg-white px-3 text-xs font-semibold text-[#09193B] shadow-sm">
                      enescobedo.com
                    </div>
                    <button
                      type="button"
                      aria-label="Adelante"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-gray-400 shadow-sm"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Recargar"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm"
                    >
                      <RotateCw className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex justify-center pb-1.5 pt-2">
                    <span className="h-1 w-32 rounded-full bg-black/80" />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Controles y explicación */}
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-extrabold text-[#09193B]">
              Simulador del tab bar en Safari iOS
            </h1>
            <p className="mt-1 text-sm text-gray-600">
              Haz scroll dentro del teléfono. La barra gris de abajo simula la
              barra de direcciones de Safari, que se contrae al bajar y se
              expande al subir. El tab bar está anclado al fondo del área
              visible, así que se mueve con ella.
            </p>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4">
            <span>
              <span className="block text-sm font-bold text-[#09193B]">
                Simular barra de Safari que se mueve
              </span>
              <span className="block text-xs text-gray-500">
                Desactívalo para ver el tab bar sin el movimiento del viewport.
              </span>
            </span>
            <input
              type="checkbox"
              checked={simulateSafari}
              onChange={(event) => {
                setSimulateSafari(event.target.checked);
                if (!event.target.checked) setSafariCollapsed(false);
              }}
              className="h-5 w-5 accent-[#eb1901]"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => nudgeScroll(1)}
              className="rounded-full bg-[#09193B] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#132a5c]"
            >
              Deslizar hacia abajo
            </button>
            <button
              type="button"
              onClick={() => nudgeScroll(-1)}
              className="rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-[#09193B] transition hover:border-[#09193B]"
            >
              Deslizar hacia arriba
            </button>
            <button
              type="button"
              onClick={scrollToTop}
              className="rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-[#09193B] transition hover:border-[#09193B]"
            >
              Volver arriba
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-gray-200 bg-white p-4 text-sm">
            <div>
              <p className="text-xs text-gray-500">Scroll</p>
              <p className="font-bold text-[#09193B]">{scrollY} px</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Header</p>
              <p className="font-bold text-[#09193B]">
                {headerHidden ? "Oculto" : "Visible"}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Barra de Safari</p>
              <p className="font-bold text-[#09193B]">
                {safariHeight === SAFARI_COLLAPSED
                  ? "Contraída"
                  : "Expandida"}{" "}
                ({safariHeight} px)
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Tab bar</p>
              <p className="font-bold text-[#09193B]">
                a {safariHeight} px del fondo
              </p>
            </div>
          </div>

          <p className="text-xs text-gray-500">
            Los valores son una aproximación. El comportamiento real depende de
            la versión de iOS y de Safari. Prueba desactivar la simulación para
            comparar.
          </p>
        </div>
      </div>
    </div>
  );
}

export default TabBarSimulator;
