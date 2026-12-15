/**
 * Verifica si una tienda está abierta basándose en sus horarios de operación
 */
export function isStoreOpen(operatingHours?: {
  monday?: string;
  tuesday?: string;
  wednesday?: string;
  thursday?: string;
  friday?: string;
  saturday?: string;
  sunday?: string;
}): { isOpen: boolean; closingTime?: string; openingTime?: string } {
  if (!operatingHours) {
    return { isOpen: false };
  }

  const now = new Date();
  const currentDay = now.toLocaleDateString('es-MX', { weekday: 'long' }).toLowerCase();
  const currentTime = now.getHours() * 60 + now.getMinutes(); // minutos desde medianoche

  // Mapear días en español a inglés
  const dayMap: { [key: string]: keyof typeof operatingHours } = {
    'lunes': 'monday',
    'martes': 'tuesday',
    'miércoles': 'wednesday',
    'jueves': 'thursday',
    'viernes': 'friday',
    'sábado': 'saturday',
    'domingo': 'sunday',
  };

  const dayKey = dayMap[currentDay];
  if (!dayKey) {
    return { isOpen: false };
  }

  const todayHours = operatingHours[dayKey];
  if (!todayHours || todayHours.toLowerCase() === 'cerrado') {
    return { isOpen: false };
  }

  // Parsear horario (formato: "9:00 - 18:00" o "09:00 - 18:00")
  const hoursMatch = todayHours.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!hoursMatch) {
    return { isOpen: false };
  }

  const [, openHour, openMin, closeHour, closeMin] = hoursMatch;
  const openingTime = parseInt(openHour) * 60 + parseInt(openMin);
  const closingTime = parseInt(closeHour) * 60 + parseInt(closeMin);

  const isOpen = currentTime >= openingTime && currentTime < closingTime;

  return {
    isOpen,
    closingTime: `${closeHour}:${closeMin}`,
    openingTime: `${openHour}:${openMin}`,
  };
}

export type StoreOperatingHours = {
  monday?: string;
  tuesday?: string;
  wednesday?: string;
  thursday?: string;
  friday?: string;
  saturday?: string;
  sunday?: string;
};

export type ScheduleOverview = {
  hasConfiguredHours: boolean;
  isWithinSchedule: boolean;
  todayLabel: string;
  closingTime?: string;
  nextOpeningLabel?: string;
};

const scheduleDayKeys = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const scheduleDayNames = [
  "domingo",
  "lunes",
  "martes",
  "miercoles",
  "jueves",
  "viernes",
  "sabado",
];

function formatScheduleMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function parseScheduleRange(value?: string) {
  if (!value) return null;

  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.startsWith("cerrad") || normalized === "descanso") {
    return null;
  }

  const match = normalized.match(/(\d{1,2}):(\d{2})\s*(?:-|–|a)\s*(\d{1,2}):(\d{2})/);
  if (!match) return null;

  const open = Number(match[1]) * 60 + Number(match[2]);
  const close = Number(match[3]) * 60 + Number(match[4]);
  if (!Number.isFinite(open) || !Number.isFinite(close) || open === close) return null;

  return { open, close };
}

/**
 * Resume el horario del dia y el proximo momento en que la tienda abre.
 * Se usa en el control de estado para explicar por que esta cerrada.
 */
export function getScheduleOverview(operatingHours?: StoreOperatingHours | null): ScheduleOverview {
  const now = new Date();
  const todayIndex = now.getDay();
  const currentTime = now.getHours() * 60 + now.getMinutes();
  const todayRange = parseScheduleRange(operatingHours?.[scheduleDayKeys[todayIndex]]);
  const hasConfiguredHours = scheduleDayKeys.some((key) =>
    Boolean(parseScheduleRange(operatingHours?.[key]))
  );

  let isWithinSchedule = false;
  if (todayRange) {
    isWithinSchedule =
      todayRange.close > todayRange.open
        ? currentTime >= todayRange.open && currentTime < todayRange.close
        : currentTime >= todayRange.open || currentTime < todayRange.close;
  }

  const todayLabel = todayRange
    ? `${formatScheduleMinutes(todayRange.open)} - ${formatScheduleMinutes(todayRange.close)}`
    : "Cerrado hoy";

  let nextOpeningLabel: string | undefined;
  if (!isWithinSchedule) {
    if (todayRange && currentTime < todayRange.open) {
      nextOpeningLabel = `hoy a las ${formatScheduleMinutes(todayRange.open)}`;
    } else {
      for (let offset = 1; offset <= 7; offset += 1) {
        const dayIndex = (todayIndex + offset) % 7;
        const range = parseScheduleRange(operatingHours?.[scheduleDayKeys[dayIndex]]);
        if (!range) continue;
        const when = offset === 1 ? "manana" : `el ${scheduleDayNames[dayIndex]}`;
        nextOpeningLabel = `${when} a las ${formatScheduleMinutes(range.open)}`;
        break;
      }
    }
  }

  return {
    hasConfiguredHours,
    isWithinSchedule,
    todayLabel,
    closingTime:
      isWithinSchedule && todayRange ? formatScheduleMinutes(todayRange.close) : undefined,
    nextOpeningLabel,
  };
}

/**
 * Obtiene el texto de estado de la tienda
 */
export function getStoreStatusText(operatingHours?: {
  monday?: string;
  tuesday?: string;
  wednesday?: string;
  thursday?: string;
  friday?: string;
  saturday?: string;
  sunday?: string;
}): string {
  const { isOpen, closingTime, openingTime } = isStoreOpen(operatingHours);
  
  if (isOpen && closingTime) {
    return `Abierto • Cierra a las ${closingTime}`;
  } else if (!isOpen && openingTime) {
    return `Cerrado • Abre a las ${openingTime}`;
  } else if (!isOpen) {
    return 'Cerrado';
  }
  
  return 'Abierto';
}
