"use client";

import * as React from "react";

type AnimatedHourglassProps = {
  className?: string;
  /**
   * Cuando es false la arena se queda quieta a media caída, útil para
   * representar el modo alta demanda apagado.
   */
  animated?: boolean;
};

const CYCLE_SECONDS = 9;
// La arena termina de caer al 88 % del ciclo y del 88 al 98 % el reloj gira
// medio giro; como la arena ya está abajo, el reinicio no tiene salto visible.
const DRAIN_KEY_TIMES = "0;0.88;1";
const FLIP_KEY_TIMES = "0;0.88;0.98;1";

// Valores fijos para el estado quieto (arena a media caída).
const STILL_TOP = { y: 7.24, height: 4.06 };
const STILL_BOTTOM = { y: 16.76, height: 4.14 };

/**
 * Reloj de arena con arena cayendo lentamente: el nivel superior baja, el
 * montículo inferior crece, el hilo de arena recorre la garganta y al vaciarse
 * el reloj gira medio giro para volver a empezar.
 *
 * La animación es SVG nativa (animate / animateTransform) porque los
 * transform-origin de CSS no se respetan igual en todos los navegadores y la
 * arena terminaba dibujándose fuera del vaso.
 */
export function AnimatedHourglass({ className, animated = true }: AnimatedHourglassProps) {
  const [reducedMotion, setReducedMotion] = React.useState(false);
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const topClipId = `hourglass-top-${uid}`;
  const bottomClipId = `hourglass-bottom-${uid}`;

  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(query.matches);

    const handleChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

  const running = animated && !reducedMotion;

  return (
    // El viewBox lleva margen extra para que el medio giro no recorte el reloj.
    <svg
      viewBox="-1.5 -1.5 27 27"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <clipPath id={topClipId}>
          <polygon points="8,3.2 16,3.2 12.5,11.2 11.5,11.2" />
        </clipPath>
        <clipPath id={bottomClipId}>
          <polygon points="8,20.8 16,20.8 12.5,12.8 11.5,12.8" />
        </clipPath>
      </defs>

      <g>
        {running ? (
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 12 12;0 12 12;180 12 12;180 12 12"
            keyTimes={FLIP_KEY_TIMES}
            dur={`${CYCLE_SECONDS}s`}
            repeatCount="indefinite"
          />
        ) : null}

        <path d="M5 22h14" />
        <path d="M5 2h14" />
        <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
        <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />

        {/* Arena superior: el borde de arriba baja hasta la garganta. */}
        <rect
          x="6.5"
          y={running ? 3.2 : STILL_TOP.y}
          width="11"
          height={running ? 8 : STILL_TOP.height}
          fill="currentColor"
          stroke="none"
          clipPath={`url(#${topClipId})`}
        >
          {running ? (
            <>
              <animate
                attributeName="y"
                values="3.2;11.2;11.2"
                keyTimes={DRAIN_KEY_TIMES}
                dur={`${CYCLE_SECONDS}s`}
                repeatCount="indefinite"
              />
              <animate
                attributeName="height"
                values="8;0.2;0.2"
                keyTimes={DRAIN_KEY_TIMES}
                dur={`${CYCLE_SECONDS}s`}
                repeatCount="indefinite"
              />
            </>
          ) : null}
        </rect>

        {/* Hilo de arena que recorre la garganta mientras cae. */}
        <line
          x1="12"
          y1="11.4"
          x2="12"
          y2="17.2"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeDasharray="1.5 1.5"
          opacity={running ? 1 : 0}
        >
          {running ? (
            <>
              <animate
                attributeName="stroke-dashoffset"
                values="0;-3"
                dur="1.1s"
                repeatCount="indefinite"
              />
              <animate
                attributeName="opacity"
                values="1;1;0.15;0.15"
                keyTimes="0;0.9;0.95;1"
                dur={`${CYCLE_SECONDS}s`}
                repeatCount="indefinite"
              />
            </>
          ) : null}
        </line>

        {/* Arena inferior: el montículo crece desde la base. */}
        <rect
          x="6.5"
          y={running ? 20.8 : STILL_BOTTOM.y}
          width="11"
          height={running ? 0.2 : STILL_BOTTOM.height}
          fill="currentColor"
          stroke="none"
          clipPath={`url(#${bottomClipId})`}
        >
          {running ? (
            <>
              <animate
                attributeName="y"
                values="20.8;12.8;12.8"
                keyTimes={DRAIN_KEY_TIMES}
                dur={`${CYCLE_SECONDS}s`}
                repeatCount="indefinite"
              />
              <animate
                attributeName="height"
                values="0.2;8;8"
                keyTimes={DRAIN_KEY_TIMES}
                dur={`${CYCLE_SECONDS}s`}
                repeatCount="indefinite"
              />
            </>
          ) : null}
        </rect>
      </g>
    </svg>
  );
}
