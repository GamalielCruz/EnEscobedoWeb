"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useMotionValueEvent,
  type PanInfo,
} from "framer-motion";
import { Loader2, Power } from "lucide-react";
import { DRIVE_ELEVATION } from "@/components/drive/motion";

/**
 * Muelle del sheet. Un tween corto se sentía mecánico al abrir/cerrar; el
 * muelle arranca suave, se frena solo y no rebota de forma perceptible, así el
 * gesto y el toque de la cabecera aterrizan igual.
 */
const SHEET_SPRING = {
  type: "spring",
  stiffness: 260,
  damping: 32,
  mass: 0.9,
  restDelta: 0.5,
} as const;

/** Rótulo del botón de conectar: se parte en letras para la animación de
 *  espera (aurora + vaivén) y va más lento que la línea de búsqueda. */
const CONNECT_LABEL = "Conectar";
const CONNECT_LABEL_PERIOD_S = 8.5;

/**
 * PANEL DE ESPERA — el MISMO sheet del pedido activo, sin pedido.
 *
 * Existe para que el conductor reconozca una sola superficie inferior: la
 * pantalla de espera ("Recibiendo pedidos") usa el mismo shell, la misma
 * cabecera, el mismo gesto y los mismos límites que `DriveTripSheet`, así el
 * cambio espera ↔ servicio no re-enseña el patrón.
 *
 * ANCLAJE Y GESTO (idénticos al panel de pedido):
 * - Vive dentro del contenedor `fixed` anclado al viewport (`bottom: 0`).
 * - Mantiene su altura completa de layout; el gesto solo mueve `translateY`
 *   entre EXPANDED (0) y COLLAPSED (alto − cabecera).
 * - El arrastre se inicia SOLO desde la cabecera, así el cuerpo (scroll) no
 *   compite por el gesto vertical.
 * - Arranca COLAPSADO: en espera el mapa manda y el estado se lee en una
 *   sola línea.
 *
 * FUERA DE SERVICIO: la misma superficie, sin cabecera ni textos. Sólo el
 * botón de conectar, para que detener pedidos no enseñe otra tarjeta.
 */
export function DriveWaitingSheet({
  /** true = sesión de disponibilidad vigente (esperando pedidos);
   *  false = fuera de servicio (mismo shell, sólo cambia el contenido). */
  connected = true,
  /** Termina la intención de recibir pedidos (dejar de recibir). */
  onStopOffers,
  /** Abre la sesión de disponibilidad ("Conectar"). */
  onConnect,
  /** true mientras la acción de sesión está en curso. */
  stopping = false,
  /** Altura visible en COLLAPSED (px): ancla los controles de cámara. */
  onCollapsedHeightChange,
  /** Altura VISIBLE real (medida − drag, px). */
  onVisibleHeightChange,
  /** Contenido del cuerpo (estado rotativo de búsqueda). */
  children,
}: {
  connected?: boolean;
  onStopOffers?: () => void;
  onConnect?: () => void;
  stopping?: boolean;
  onCollapsedHeightChange?: (height: number) => void;
  onVisibleHeightChange?: (height: number) => void;
  children?: ReactNode;
}) {
  const headerRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragControls = useDragControls();

  const y = useMotionValue(0);
  const maxYRef = useRef(0);

  const [expanded, setExpanded] = useState(!connected);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);

  const maxY = Math.max(0, sheetHeight - headerHeight);
  maxYRef.current = maxY;
  // Hasta medir, la hoja se oculta para no mostrar un frame en posición 0.
  const ready = sheetHeight > 0 && (!connected || headerHeight > 0);

  const animateTo = useCallback(
    (next: boolean) => {
      setExpanded(next);
      animate(y, next ? 0 : maxYRef.current, SHEET_SPRING);
    },
    [y]
  );

  // ── Medición de la hoja y de la cabecera (límites del drag) ───────
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const header = headerRef.current;

    const measure = () => {
      setSheetHeight(sheet.offsetHeight);
      setHeaderHeight(header ? header.offsetHeight : 0);
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    if (header) observer.observe(header);
    return () => observer.disconnect();
  }, [connected]);

  // Altura que tapan los controles de cámara: la cabecera en espera y la
  // tarjeta completa cuando sólo hay el botón de conectar.
  useEffect(() => {
    const collapsed = connected ? headerHeight : sheetHeight;
    if (collapsed > 0) onCollapsedHeightChange?.(collapsed);
  }, [connected, headerHeight, sheetHeight, onCollapsedHeightChange]);

  useMotionValueEvent(y, "change", (value) => {
    onVisibleHeightChange?.(Math.max(0, sheetHeight - value));
  });
  useEffect(() => {
    onVisibleHeightChange?.(Math.max(0, sheetHeight - y.get()));
    // Al desmontarse (llega un pedido/oferta) la página vuelve a la base.
    return () => onVisibleHeightChange?.(0);
  }, [sheetHeight, y, onVisibleHeightChange]);

  // Fuera de servicio la acción del botón debe verse sin gesto adicional: el
  // sheet abre expandido. Al conectar vuelve a la postura de espera.
  useEffect(() => {
    animateTo(!connected);
  }, [connected, animateTo]);

  // Recolocar anclado en cada cambio de límites (medición inicial, resize,
  // contenido). La primera medición es instantánea; el resto anima.
  const initializedRef = useRef(false);
  useEffect(() => {
    if (maxY <= 0) return;
    const target = expanded ? 0 : maxY;
    if (!initializedRef.current) {
      initializedRef.current = true;
      y.set(target);
      return;
    }
    animate(y, target, SHEET_SPRING);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxY]);

  return (
    <motion.div
      ref={sheetRef}
      className={`absolute inset-x-0 bottom-0 z-20 flex max-h-[64dvh] flex-col safe-area-bottom will-change-transform ${
        /* Fuera de servicio no hay tarjeta: sólo un botón flotante sobre el
           mapa, sin fondo blanco, borde ni sombra de hoja. */
        connected
          ? `${DRIVE_ELEVATION.sheet} border-t border-black/[0.06] bg-white`
          : "pointer-events-none bg-transparent"
      } ${ready ? "" : "invisible"}`}
      style={{ y }}
      drag={connected ? "y" : false}
      dragListener={false}
      dragControls={dragControls}
      dragConstraints={{ top: 0, bottom: maxY }}
      dragElastic={0.08}
      dragMomentum={false}
      onDragEnd={(_: unknown, info: PanInfo) => {
        const wantsCollapse = info.offset.y > 48 || info.velocity.y > 320;
        const wantsExpand = info.offset.y < -48 || info.velocity.y < -320;
        if (wantsCollapse) animateTo(false);
        else if (wantsExpand) animateTo(true);
        else animateTo(expanded); // sin intención clara → regresa a su estado
      }}
    >
      {/* ── FUERA DE SERVICIO: sólo la acción de conectar. Sin cabecera, sin
          handle y sin textos: el estado se comunica con el botón. ── */}
      {!connected && (
        <div className="pointer-events-auto flex justify-center px-4 pb-20 pt-2">
          {onConnect && (
            <button
              type="button"
              onClick={onConnect}
              disabled={stopping}
              className="relative inline-flex items-center justify-center gap-2.5 overflow-hidden bg-[#EB1902] px-10 py-4 text-base font-black uppercase tracking-wide text-white transition hover:bg-[#850C22] active:scale-[0.97] disabled:opacity-50"
            >
              {stopping ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <>
                  {/* El anillo nace en el icono y se expande hasta recorrer el
                      botón completo; el `overflow-hidden` lo recorta al borde. */}
                  <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                    <span
                      aria-hidden="true"
                      className="drive-icon-ping pointer-events-none absolute inset-0 rounded-full border border-white/80"
                    />
                    <Power className="relative h-5 w-5" strokeWidth={2.5} />
                  </span>
                  {/* El rótulo vive con la misma animación de espera que la
                      línea de estado (aurora + letras flotando), a un ritmo
                      más lento: 8.5 s frente a 5.4 s. */}
                  <span className="drive-label-aurora" aria-label="Conectar">
                    {Array.from(CONNECT_LABEL).map((letter, index) => (
                      <span
                        key={`${letter}-${index}`}
                        aria-hidden="true"
                        className="drive-letter-float"
                        style={{
                          animationDuration: `${CONNECT_LABEL_PERIOD_S}s`,
                          animationDelay: `${(-((CONNECT_LABEL.length - 1 - index) * 0.12)).toFixed(3)}s`,
                        }}
                      >
                        {letter}
                      </span>
                    ))}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {connected && (
        <>
          {/* ── CABECERA: handle + estado. Es la zona de drag. ── */}
          <div
            ref={headerRef}
            onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
              dragControls.start(e);
            }}
            className="shrink-0 touch-none select-none border-b border-gray-100 bg-white"
          >
            {/* Fila del handle. El acceso al Home del repartidor no vive aquí:
                flota en el mapa, arriba a la izquierda. */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center pb-1 pl-4 pr-3 pt-2">
              <span aria-hidden />
              <span className="h-1 w-10 justify-self-center bg-gray-300" aria-hidden />
              <span aria-hidden />
            </div>

            {/* La línea de estado ES el mensaje rotativo (sin icono, sin título
                ni subtítulo fijos): una sola lectura que cambia sola. */}
            <button
              type="button"
              onClick={() => animateTo(!expanded)}
              className="relative flex w-full items-center justify-center px-4 pb-3 pt-1 text-center"
              aria-expanded={expanded}
              aria-label={
                expanded ? "Ocultar la espera de pedidos" : "Ver la espera de pedidos"
              }
            >
              {/* `flex-1` da ancho DEFINIDO al contenido: con `w-full` dentro de
                  un flex item sin ancho propio, la línea de estado colapsaba a
                  0 px y el `overflow-hidden` la recortaba por completo. */}
              <span className="min-w-0 flex-1">{children}</span>
            </button>
          </div>

          {/* ── CUERPO: salida de la sesión (la línea de estado vive arriba) ── */}
          <div
            className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3 pt-3"
            aria-hidden={!expanded}
          >
            {onStopOffers && (
              <button
                type="button"
                onClick={onStopOffers}
                disabled={stopping}
                className="mt-3 mb-1 flex w-full items-center justify-center gap-2 border border-gray-200 py-3 text-sm font-bold text-gray-500 transition active:bg-gray-50 disabled:opacity-50"
              >
                {stopping ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    <Power className="h-4 w-4" strokeWidth={2.5} />
                    Detener pedidos
                  </>
                )}
              </button>
            )}
          </div>
        </>
      )}
    </motion.div>
  );
}
