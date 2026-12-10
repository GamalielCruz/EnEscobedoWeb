import { ChefHat, ReceiptText, ShoppingBag } from "lucide-react";

const NAVY = "#09193B";
const BRAND = "#EB1902";

type PickupPrepState = "received" | "preparing" | "ready" | "picked_up";

const BOX = {
  active: "border-[#EB1902] bg-[#EB1902] text-white",
  done: "border-[#09193B] bg-[#09193B] text-white",
  pending: "border-gray-200 bg-white text-gray-300",
} as const;

/**
 * Diagrama vectorial del pedido para recoger: pedido → preparando → listo.
 * Sustituye la frase de espera; el estado se lee de un vistazo en el carril.
 */
export function PickupPreparationDiagram({ state }: { state: PickupPrepState }) {
  const received = state === "received";
  const preparing = state === "preparing";
  const ready = state === "ready" || state === "picked_up";

  const box = {
    order: received ? BOX.active : BOX.done,
    preparing: received ? BOX.pending : preparing ? BOX.active : BOX.done,
    ready: ready ? BOX.active : BOX.pending,
  };

  const label = {
    order: received ? "text-[#EB1902]" : "text-gray-500",
    preparing: received ? "text-gray-400" : preparing ? "text-[#EB1902]" : "text-gray-500",
    ready: ready ? "text-[#EB1902]" : "text-gray-400",
  };

  const progress = ready ? "66.6666%" : preparing ? "33.3333%" : "0%";

  return (
    <div
      role="img"
      aria-label={
        ready
          ? "Tu pedido está listo para recoger."
          : "Tu pedido se está preparando en la tienda."
      }
      className="ui-enter mx-auto w-full max-w-xs"
    >
      <div className="relative flex items-start">
        <span
          className="absolute top-[21px] h-0.5 bg-gray-200"
          style={{ left: "16.6667%", right: "16.6667%" }}
          aria-hidden
        />
        <span
          className="absolute top-[21px] h-0.5 bg-[#EB1902] transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ left: "16.6667%", width: progress }}
          aria-hidden
        />

        <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
          <span
            className={`relative flex h-11 w-11 items-center justify-center border-2 ${box.order}`}
          >
            {received ? (
              <span
                className="absolute -inset-1 animate-pulse border-2 border-[#EB1902]/30 motion-reduce:animate-none"
                aria-hidden
              />
            ) : null}
            <ReceiptText className="h-5 w-5" aria-hidden />
          </span>
          <span className={`text-[9px] font-black uppercase tracking-[0.14em] ${label.order}`}>
            Pedido
          </span>
        </div>

        <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
          <span
            className={`relative flex h-11 w-11 items-center justify-center border-2 ${box.preparing}`}
          >
            {preparing ? (
              <span
                className="absolute -inset-1 animate-pulse border-2 border-[#EB1902]/30 motion-reduce:animate-none"
                aria-hidden
              />
            ) : null}
            <ChefHat className="h-5 w-5" aria-hidden />
          </span>
          <span
            className={`text-[9px] font-black uppercase tracking-[0.14em] ${label.preparing}`}
          >
            Preparando
          </span>
        </div>

        <div className="relative z-10 flex flex-1 flex-col items-center gap-2">
          <span
            className={`relative flex h-11 w-11 items-center justify-center border-2 ${box.ready}`}
          >
            {ready ? (
              <span
                className="absolute -inset-1 animate-pulse border-2 border-[#EB1902]/30 motion-reduce:animate-none"
                aria-hidden
              />
            ) : null}
            <ShoppingBag className="h-5 w-5" aria-hidden />
          </span>
          <span className={`text-[9px] font-black uppercase tracking-[0.14em] ${label.ready}`}>
            Listo
          </span>
        </div>
      </div>
    </div>
  );
}
