"use client";

/**
 * Simulador de viaje del repartidor (SOLO desarrollo/staging).
 *
 * Todo vive en estado local del cliente: NO toca dispatch, Sanity, WhatsApp,
 * pagos ni el estado real del pedido. La posición simulada se entrega al
 * mismo consumidor que usa el GPS real (`currentLocation` en la página), por
 * lo que cámara, ruta, indicaciones, distancia y la barra inferior funcionan
 * idéntico a como lo harían con un GPS real.
 *
 * El movimiento NO interpola en línea recta: avanza por la geometría REAL de
 * `roadRoute.path` (la misma que dibuja la Polyline), interpolando suavemente
 * entre puntos consecutivos con requestAnimationFrame.
 *
 * El avance sigue un MODELO DE CONDUCCIÓN, no una velocidad constante: el
 * vehículo arranca desde parado, acelera hasta la velocidad de crucero, levanta
 * el pie en las curvas cercanas y frena al llegar al punto. Así la cámara de
 * navegación (heading-up + inclinación) se comporta como en un viaje real y no
 * como un punto deslizándose sobre una línea.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  headingAlongPath,
  pathLengthMeters,
  pointAtDistance,
  projectOntoPath,
  routeTargets,
  type RoadRoute,
  type RoutePoint,
} from "@/lib/dispatch/routing";

export type DriveSimStage = "to_pickup" | "at_pickup" | "to_delivery" | "at_delivery" | "done";

export const SIM_SPEEDS = [1, 2, 5, 10] as const;

/** Velocidad base (m/s) a 1× — ≈ 58 km/h urbano. */
export const SIM_BASE_METERS_PER_SECOND = 16;
/** Pausa al llegar a recolección/entrega antes de seguir (ms). */
const SIM_ARRIVAL_HOLD_MS = 2_600;
/** La cámara interpola entre posiciones; la UI no necesita actualizarse a 60 fps. */
const SIM_POSITION_UPDATE_INTERVAL_MS = 100;

// ── Modelo de conducción ────────────────────────────────────────────
/** Velocidad de crucero (m/s a 1×) ≈ 56 km/h: tráfico urbano normal. */
const SIM_CRUISE_MPS = 15.5;
/** Aceleración y frenado del vehículo simulado (m/s²). */
const SIM_ACCEL_MPS2 = 1.7;
const SIM_BRAKE_MPS2 = 2.8;
/** Metros por delante que se miran para detectar una curva. */
const SIM_CURVE_LOOKAHEAD_M = 55;
/** Giro (grados) a partir del cual se reduce la velocidad. */
const SIM_CURVE_START_DEG = 22;
/** Velocidad mínima en curva cerrada (m/s ≈ 23 km/h). */
const SIM_CURVE_MIN_MPS = 6.5;
/** Distancia (m) al punto en la que comienza el frenado final. */
const SIM_STOP_MARGIN_M = 42;
/**
 * Aproximación final (m/s ≈ 5 km/h). La frenada por sí sola hace que la
 * velocidad objetivo tienda a 0 justo antes del punto: el avance se vuelve
 * asintótico y la llegada (y con ella el deslizador de confirmación) no se
 * marcaba nunca. Los últimos metros se recorren a paso de aparcamiento.
 */
const SIM_APPROACH_MPS = 1.4;
/** Metros finales (a 1×) dentro de los que se aplica la aproximación. */
const SIM_APPROACH_ZONE_M = 12;
/** Diferencia angular mínima entre dos rumbos (0–180°). */
function turnDeltaDeg(from: number, to: number): number {
  return Math.abs(((to - from + 540) % 360) - 180);
}

const STAGE_LABELS: Record<DriveSimStage, string> = {
  to_pickup: "Camino a recolección",
  at_pickup: "Llegada a recolección",
  to_delivery: "Camino a entrega",
  at_delivery: "Llegada a entrega",
  done: "Viaje completado",
};

export type UseDriveSimulatorParams = {
  /** Solo true fuera de producción (dev local o preview/staging). */
  enabled: boolean;
  /** Ubicación real del repartidor (origen del viaje simulado). */
  origin: RoutePoint | null;
  /** Coordenadas de recolección (store) y entrega (dest). */
  pickup: RoutePoint | null;
  delivery: RoutePoint | null;
  /** Ruta vial actual en manos de la página. */
  route: RoadRoute | null;
};

export function useDriveSimulator({
  enabled,
  origin,
  pickup,
  delivery,
  route,
}: UseDriveSimulatorParams) {
  const [stage, setStage] = useState<DriveSimStage>("to_pickup");
  const [running, setRunning] = useState(false);
  const [active, setActive] = useState(false);
  // 1× por defecto: el viaje se ve a velocidad de conducción real. Las
  // multiplicaciones quedan como atajo de pruebas (2×, 5×, 10×).
  const [speed, setSpeed] = useState<(typeof SIM_SPEEDS)[number]>(1);
  const [simLocation, setSimLocation] = useState<RoutePoint | null>(null);
  /** Velocidad instantánea del vehículo simulado (m/s, ya con multiplicador). */
  const [simSpeed, setSimSpeed] = useState(0);
  const vehicleSpeedRef = useRef(0);

  // Heading simulado derivado de la ruta (solo desarrollo): permite validar la
  // cámara de navegación de forma determinista sin depender de la brújula real.
  const [simHeading, setSimHeading] = useState<number | null>(null);

  const startOriginRef = useRef<RoutePoint | null>(null);
  const progressRef = useRef(0);
  const arrivalHandledRef = useRef(false);
  const lastEmittedPosRef = useRef<RoutePoint | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs espejo para leer valores frescos dentro del loop de animación sin
  // re-suscribirlo en cada frame.
  const stageRef = useRef(stage);
  const runningRef = useRef(running);
  const speedRef = useRef(speed);
  const routeRef = useRef<RoadRoute | null>(route);
  const routeLengthRef = useRef<{ route: RoadRoute; total: number } | null>(null);

  useEffect(() => void (stageRef.current = stage), [stage]);
  useEffect(() => void (runningRef.current = running), [running]);
  useEffect(() => void (speedRef.current = speed), [speed]);
  useEffect(() => void (routeRef.current = route), [route]);

  const canStart = useMemo(
    () => enabled && !active && origin !== null && pickup !== null && delivery !== null,
    [enabled, active, origin, pickup, delivery]
  );

  const cancelAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  // Limpieza al desmontar.
  useEffect(() => cancelAnimation, [cancelAnimation]);

  const goToStage = useCallback((next: DriveSimStage, resetProgress: boolean) => {
    if (resetProgress) progressRef.current = 0;
    arrivalHandledRef.current = false;
    stageRef.current = next;
    setStage(next);
  }, []);

  /** Detiene el vehículo (parado en un punto o al cancelar). */
  const resetVehicleSpeed = useCallback(() => {
    vehicleSpeedRef.current = 0;
    setSimSpeed(0);
  }, []);

  const scheduleHold = useCallback(
    (next: DriveSimStage) => {
      if (holdTimerRef.current !== null) clearTimeout(holdTimerRef.current);
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        goToStage(next, true);
      }, SIM_ARRIVAL_HOLD_MS);
    },
    [goToStage]
  );

  /** Destino según la etapa actual (para saber si la ruta en mano corresponde). */
  const targetForStage = useCallback(
    (s: DriveSimStage): RoutePoint | null => {
      if (s === "to_pickup" || s === "at_pickup") return pickup;
      if (s === "to_delivery" || s === "at_delivery" || s === "done") return delivery;
      return null;
    },
    [pickup, delivery]
  );

  // Ruta que aplica a la etapa actual (puede estar cargando → null).
  const legRoute = useMemo(() => {
    if (!active) return null;
    const target = targetForStage(stageRef.current);
    if (!target) return null;
    return routeTargets(routeRef.current, target) ? routeRef.current : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, stage, route, pickup, delivery]);

  // Loop de movimiento sobre la geometría REAL de la ruta (nunca línea recta).
  useEffect(() => {
    if (!enabled || !active || !running) return;
    if (stage !== "to_pickup" && stage !== "to_delivery") return;
    if (!legRoute || legRoute.path.length < 2) return;

    if (!routeLengthRef.current || routeLengthRef.current.route !== legRoute) {
      routeLengthRef.current = { route: legRoute, total: pathLengthMeters(legRoute.path) };
    }
    const total = routeLengthRef.current.total;
    const path = legRoute.path;
    if (total <= 0) return;

    let rafId = 0;
    let lastTs = 0;
    let lastPositionUpdateTs = 0;

    const step = (ts: number) => {
      rafId = requestAnimationFrame(step);
      if (lastTs === 0) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.25);
      lastTs = ts;

      if (!runningRef.current || !routeRef.current) return;

      // ── Modelo de conducción ──────────────────────────────────
      // 1. Velocidad objetivo: crucero, reducida si hay una curva por delante
      //    y frenada progresiva al acercarse al punto de la etapa.
      const scale = Math.max(1, speedRef.current);
      const remaining = Math.max(0, total - progressRef.current);
      const headingHere = headingAlongPath(path, progressRef.current);
      const headingAhead = headingAlongPath(
        path,
        Math.min(total, progressRef.current + SIM_CURVE_LOOKAHEAD_M)
      );
      const curveDeg =
        headingHere != null && headingAhead != null
          ? turnDeltaDeg(headingHere, headingAhead)
          : 0;

      let targetSpeed = SIM_CRUISE_MPS;
      if (curveDeg > SIM_CURVE_START_DEG) {
        const ratio = Math.min(1, (curveDeg - SIM_CURVE_START_DEG) / 90);
        targetSpeed = Math.max(SIM_CURVE_MIN_MPS, SIM_CRUISE_MPS * (1 - 0.72 * ratio));
      }
      // La frenada se mide en segundos de recorrido: con multiplicador alto el
      // vehículo cubre más metros por frame, así que necesita más antelación.
      const brakeMeters = remaining / scale;
      if (brakeMeters < SIM_STOP_MARGIN_M) {
        targetSpeed = Math.min(
          targetSpeed,
          Math.sqrt(2 * SIM_BRAKE_MPS2 * Math.max(0, brakeMeters - 2))
        );
      }
      // Aproximación final: nunca se llega con la velocidad ya en 0 (el
      // avance quedaría varado a unos metros y la etapa no avanzaría a "en el
      // punto"). Se sostiene un paso de aparcamiento hasta tocar el punto.
      if (remaining <= Math.max(SIM_APPROACH_ZONE_M, SIM_APPROACH_ZONE_M * scale)) {
        targetSpeed = Math.max(targetSpeed, SIM_APPROACH_MPS);
      }

      // 2. Integración con aceleración/frenado limitados (nunca un salto de
      //    velocidad: el arranque y la llegada se sienten como un coche).
      const currentSpeed = vehicleSpeedRef.current;
      const steppedSpeed =
        targetSpeed > currentSpeed
          ? Math.min(targetSpeed, currentSpeed + SIM_ACCEL_MPS2 * dt)
          : Math.max(targetSpeed, currentSpeed - SIM_BRAKE_MPS2 * dt);
      vehicleSpeedRef.current = steppedSpeed;

      progressRef.current = Math.min(
        total,
        progressRef.current + dt * steppedSpeed * speedRef.current
      );
      // Los últimos metros se cierran de golpe para poder marcar la llegada
      // (la frenada ya dejó el vehículo casi parado).
      if (total - progressRef.current <= 2) progressRef.current = total;

      if (
        lastEmittedPosRef.current === null ||
        ts - lastPositionUpdateTs >= SIM_POSITION_UPDATE_INTERVAL_MS ||
        progressRef.current >= total
      ) {
        const next = pointAtDistance(path, progressRef.current);
        lastPositionUpdateTs = ts;
        lastEmittedPosRef.current = next;
        setSimLocation(next);
        setSimSpeed(steppedSpeed * speedRef.current);
        // Heading derivado de la ruta: headingAlongPath da el rumbo del tramo
        // actual en la posición simulada. Solo disponible cuando hay ruta.
        if (routeRef.current?.path && routeRef.current.path.length >= 2) {
          const driven = projectOntoPath(routeRef.current.path, next);
          const heading = headingAlongPath(routeRef.current.path, driven);
          setSimHeading(heading ?? 0);
          if (
            typeof window !== "undefined" &&
            (window as Window & { __DRIVE_DEBUG_HEADING__?: boolean }).__DRIVE_DEBUG_HEADING__
          ) {
            console.log("[DriveSimHeading]", {
              simHeading: heading,
              drivenMeters: driven,
            });
          }
        } else {
          setSimHeading(null);
        }
      }

      if (progressRef.current >= total) {
        const s = stageRef.current;
        if (s === "to_pickup" && !arrivalHandledRef.current) {
          arrivalHandledRef.current = true;
          resetVehicleSpeed();
          goToStage("at_pickup", false);
          // Se FUSIONA en el punto y se detiene el viaje: la confirmación
          // (deslizador de recolección / entrega / NIP) solo se pinta "en el
          // punto" y debe quedar disponible hasta que el conductor continúe.
          // Antes avanzaba sola a los 2,6 s y el panel volvía a "en camino"
          // antes de que diera tiempo a ver el botón.
          setRunning(false);
          runningRef.current = false;
        } else if (s === "to_delivery" && !arrivalHandledRef.current) {
          arrivalHandledRef.current = true;
          resetVehicleSpeed();
          goToStage("at_delivery", false);
          setRunning(false);
          runningRef.current = false;
        }
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [enabled, active, running, stage, legRoute, goToStage, resetVehicleSpeed]);

  const start = useCallback(() => {
    if (!canStart || !origin || !pickup || !delivery) return;
    cancelAnimation();
    startOriginRef.current = origin;
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    resetVehicleSpeed();
    setActive(true);
    setRunning(true);
  }, [canStart, origin, pickup, delivery, cancelAnimation, resetVehicleSpeed]);

  const pause = useCallback(() => {
    cancelAnimation();
    // Pausa = vehículo detenido: el HUD no debe seguir marcando la velocidad
    // de crucero y al reanudar el arranque vuelve a ser progresivo.
    resetVehicleSpeed();
    setRunning(false);
  }, [cancelAnimation, resetVehicleSpeed]);

  const resume = useCallback(() => {
    if (!active) return;
    cancelAnimation();
    lastEmittedPosRef.current = null;
    setRunning(true);
    // Reanudar estando DETENIDO en un punto: la pausa canceló el hold
    // pendiente, así que se reprograma. Sin esto la simulación queda varada
    // en la etapa para siempre (el loop de movimiento solo corre en los
    // tramos "camino a…").
    if (stageRef.current === "at_pickup") scheduleHold("to_delivery");
    else if (stageRef.current === "at_delivery") scheduleHold("done");
  }, [active, cancelAnimation, scheduleHold]);

  /**
   * Confirma el punto actual y arranca el tramo siguiente EN EL ACTO (sin la
   * espera de SIM_ARRIVAL_HOLD_MS que usa `resume`): recolección → camino a la
   * entrega; entrega → viaje completado. La usa el deslizador de confirmación,
   * para que confirmar en el punto tenga un efecto inmediato y visible.
   */
  const continueTrip = useCallback(() => {
    if (!active) return;
    const current = stageRef.current;
    if (current === "at_pickup") {
      cancelAnimation();
      resetVehicleSpeed();
      goToStage("to_delivery", true);
      setRunning(true);
    } else if (current === "at_delivery") {
      cancelAnimation();
      resetVehicleSpeed();
      goToStage("done", true);
      setRunning(false);
    }
  }, [active, cancelAnimation, goToStage, resetVehicleSpeed]);

  const restart = useCallback(() => {
    if (!active || !startOriginRef.current) return;
    cancelAnimation();
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    resetVehicleSpeed();
    setSimLocation(startOriginRef.current);
    goToStage("to_pickup", true);
    setRunning(true);
  }, [active, cancelAnimation, goToStage, resetVehicleSpeed]);

  // ── SALTOS RÁPIDOS (solo dev/staging, para pruebas) ──────────────
  // Colocan la simulación en un punto del viaje sin recorrerlo. Por sí
  // mismos NO tocan el pedido real: si "Completar pedido real" está
  // encendido, el efecto de acciones de la página ejecuta lo que corresponda
  // a la etapa alcanzada.

  const activateIfNeeded = useCallback(() => {
    if (active) return true;
    if (!canStart || !origin || !pickup || !delivery) return false;
    cancelAnimation();
    startOriginRef.current = origin;
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    setActive(true);
    return true;
  }, [active, canStart, origin, pickup, delivery, cancelAnimation]);

  /** Salta a "en el punto de recolección": deja el viaje detenido ahí (con la
   *  confirmación a la vista) y "Reanudar" sigue hacia la entrega. */
  const skipToPickup = useCallback(() => {
    if (!activateIfNeeded() || !pickup) return;
    cancelAnimation();
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    resetVehicleSpeed();
    setSimLocation(pickup);
    // Detenido en el punto (no avanza solo): el panel muestra la etapa de
    // llegada con su deslizador hasta pulsar "Reanudar".
    setRunning(false);
    runningRef.current = false;
    goToStage("at_pickup", true);
  }, [activateIfNeeded, pickup, cancelAnimation, goToStage, resetVehicleSpeed]);

  /** Salta a "en el destino": deja el viaje detenido ahí y "Reanudar" cierra
   *  el viaje ("Viaje completado"). */
  const skipToDelivery = useCallback(() => {
    if (!activateIfNeeded() || !delivery) return;
    cancelAnimation();
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    resetVehicleSpeed();
    setSimLocation(delivery);
    // Igual que en la recolección: congelado en el punto para poder confirmar
    // la entrega (deslizador o NIP) antes de cerrar el viaje.
    setRunning(false);
    runningRef.current = false;
    goToStage("at_delivery", true);
  }, [activateIfNeeded, delivery, cancelAnimation, goToStage, resetVehicleSpeed]);

  /** Avanza la posición al tramo final del segmento actual: deja solo
   *  `remainingMeters` (por defecto 1 km) y reanuda para recorrerlo. */
  const jumpNearDestination = useCallback(
    (remainingMeters = 1000) => {
      if (!active) return;
      const s = stageRef.current;
      if (s !== "to_pickup" && s !== "to_delivery") return;
      const target = targetForStage(s);
      const r =
        target && routeTargets(routeRef.current, target) ? routeRef.current : null;
      if (!r || r.path.length < 2) return;
      cancelAnimation();
      const total = pathLengthMeters(r.path);
      const next = Math.max(0, total - Math.max(0, remainingMeters));
      progressRef.current = next;
      const point = pointAtDistance(r.path, next);
      lastEmittedPosRef.current = point;
      routeLengthRef.current = { route: r, total };
      arrivalHandledRef.current = false;
      resetVehicleSpeed();
      setSimLocation(point);
      setRunning(true);
    },
    [active, targetForStage, cancelAnimation, resetVehicleSpeed]
  );

  const stop = useCallback(() => {
    cancelAnimation();
    progressRef.current = 0;
    arrivalHandledRef.current = false;
    lastEmittedPosRef.current = null;
    routeLengthRef.current = null;
    resetVehicleSpeed();
    stageRef.current = "to_pickup";
    setStage("to_pickup");
    setActive(false);
    setRunning(false);
    setSimLocation(null);
    setSimHeading(null);
  }, [cancelAnimation, resetVehicleSpeed]);

  const stageLabel = STAGE_LABELS[stage];
  const finished = active && stage === "done";

  return {
    enabled,
    canStart,
    active,
    running,
    paused: active && !running && stage !== "done",
    finished,
    stage,
    stageLabel,
    speed,
    setSpeed,
    simLocation,
    simHeading,
    /** Velocidad instantánea simulada (m/s, ya con el multiplicador aplicado). */
    speedMps: simSpeed,
    /** true mientras se espera a que llegue la ruta de la etapa actual. */
    waitingForRoute:
      active &&
      (stage === "to_pickup" || stage === "to_delivery") &&
      !legRoute,
    start,
    pause,
    resume,
    /** Confirma el punto actual y sigue el viaje (sin espera). */
    continueTrip,
    restart,
    stop,
    /** Salta a la llegada a recolección (pruebas rápidas). */
    skipToPickup,
    /** Salta a la llegada al destino (pruebas rápidas). */
    skipToDelivery,
    /** Deja el tramo actual a `remainingMeters` del punto (por defecto 1 km). */
    jumpNearDestination,
  };
}
