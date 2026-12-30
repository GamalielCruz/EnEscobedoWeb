"use client";

import { useEffect, useState } from "react";

export type StoreMessageLine = {
  id: string;
  text: string;
  kind?: "status" | "action" | "meta" | "city" | "high-demand";
  onClick?: () => void;
};

const MESSAGE_CYCLE_MS = 7000;
const MESSAGE_ROLL_MS = 420;

// Texto que sube letra por letra y queda flotando, como en las tarjetas de
// restaurantes de la página de inicio.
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

function lineClassName(line: StoreMessageLine) {
  switch (line.kind) {
    case "status":
      return "flex items-center gap-2 text-sm font-medium text-black";
    case "action":
      return "text-left text-sm font-semibold text-[#EB1901] underline-offset-4 hover:underline";
    case "city":
      return "text-xs font-medium text-black";
    case "high-demand":
      return "text-xs font-medium text-amber-700";
    default:
      return "text-sm text-gray-600";
  }
}

interface StoreMessageTickerProps {
  lines: StoreMessageLine[];
}

export function StoreMessageTicker({ lines }: StoreMessageTickerProps) {
  const count = lines.length;
  // `phase`: quieta (entrando) o saliendo. Nunca hay dos frases visibles.
  const [ticker, setTicker] = useState<{ index: number; phase: "in" | "out" }>({
    index: 0,
    phase: "in",
  });
  const [tick, setTick] = useState(0);

  useEffect(() => {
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

  if (count === 0) return null;

  const current = lines[ticker.index % count];
  const motion = ticker.phase === "out" ? "store-line-out" : "store-line-in";
  const lineClass = lineClassName(current);

  if (current.onClick) {
    return (
      <div className="flex min-h-8 items-center overflow-hidden">
        <button
          key={`${tick}-${current.id}`}
          type="button"
          onClick={current.onClick}
          className={`${motion} ${lineClass}`}
        >
          <FloatingText text={current.text} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-8 items-center overflow-hidden">
      <p key={`${tick}-${current.id}`} className={`${motion} ${lineClass}`}>
        {current.kind === "status" ? (
          <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
        ) : null}
        <FloatingText text={current.text} />
      </p>
    </div>
  );
}

export default StoreMessageTicker;
