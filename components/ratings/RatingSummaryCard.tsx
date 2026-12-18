import { Star } from "lucide-react";
import { reputationWindowLabel, type ReputationSummary } from "@/lib/order-ratings";

const NAVY = "#09193B";
const BRAND = "#EB1901";

/** 3 estrellas llenas hasta `value` (para mostrar una calificación 1-3). */
function Stars({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center" aria-hidden>
      {[1, 2, 3].map((level) => (
        <Star
          key={level}
          style={{ width: size, height: size, color: level <= value ? BRAND : "#D8DCE3" }}
          fill={level <= value ? BRAND : "none"}
          strokeWidth={level <= value ? 2 : 1.8}
        />
      ))}
    </span>
  );
}

/**
 * Tarjeta de reputación ANÓNIMA.
 *
 * Muestra UNICAMENTE:
 *   - identidad de la persona (nombre + rol);
 *   - el promedio de una VENTANA MÓVIL de las últimas 50 evaluaciones;
 *   - un texto que aclara en cuántas entregas se basa.
 *
 * No lista evaluaciones individuales, no revela la distribución 3/2/1, no
 * identifica a quien calificó ni el pedido de origen. Esos registros siguen
 * existiendo del lado interno (moderación/análisis) pero no se exponen aquí.
 */
export function RatingSummaryCard({
  name,
  subtitle,
  summary,
  variant = "card",
}: {
  name: string;
  subtitle?: string | null;
  summary: ReputationSummary;
  variant?: "card" | "flat";
}) {
  const { average, count } = summary;
  const filled = average == null ? 0 : Math.round(average);

  if (variant === "flat") {
    return (
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-black text-white"
            style={{ backgroundColor: NAVY }}
            aria-hidden
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-bold" style={{ color: NAVY }}>{name}</p>
            {subtitle ? <p className="mt-1 text-sm text-gray-500">{subtitle}</p> : null}
          </div>
        </div>
        <div className="flex items-center gap-4 border-t border-gray-200 pt-5 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
          <div>
            <p className="text-3xl font-black tabular-nums" style={{ color: NAVY }}>
              {average == null ? "—" : average.toFixed(1)}
              <span className="ml-1 text-sm font-semibold text-gray-400">/ 3</span>
            </p>
            <p className="mt-1 text-xs text-gray-500">{reputationWindowLabel(count)}</p>
          </div>
          <Stars value={filled} size={20} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Identidad */}
      <div className="flex items-center gap-4 border-2 border-gray-200 p-4">
        {/* Inicial en lugar de avatar: no depende de hosts externos. */}
        <span
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-black text-white"
          style={{ backgroundColor: NAVY }}
          aria-hidden
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-black" style={{ color: NAVY }}>
            {name}
          </p>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs font-semibold text-gray-500">{subtitle}</p>
          ) : null}
        </div>
      </div>

      {/* Reputación: solo promedio + ventana móvil */}
      <div className="border-2 border-gray-200 p-5 text-center">
        <Stars value={filled} size={30} />
        <p className="mt-3 text-3xl font-black tabular-nums" style={{ color: NAVY }}>
          {average == null ? "—" : `${average.toFixed(1)} / 3`}
        </p>
        <p className="mt-1.5 text-sm font-semibold text-gray-600">
          {reputationWindowLabel(count)}
        </p>
      </div>
    </div>
  );
}
