"use client";

// AddressManager: gestor completo de la libreta de direcciones.
//
// Responsabilidad: listar, crear, editar, eliminar, activar y visualizar
// direcciones. Usado por la página /direcciones y por el diálogo del Header
// (AddressPicker). No duplica la lógica: ambos usan el hook useUserAddresses.

import { CustomerAddress } from "@/lib/customer-address";
import { useUserAddresses } from "@/hooks/useUserAddresses";
import { Loader2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { AddressForm } from "./AddressForm";

export function AddressManager({
  userId,
  onSelect,
  autoOpenForm = false,
  hideListTitle = false,
  variant = "default",
}: {
  userId: string;
  /** Se llama después de marcar una dirección como actual (checkout). */
  onSelect?: (address: CustomerAddress) => void;
  /** Checkout: abre el formulario de alta y sugiere la zona aproximada. */
  autoOpenForm?: boolean;
  /** El contenedor ya rotula la sección (p. ej. /mi-perfil). */
  hideListTitle?: boolean;
  /** Presentación plana, sin cajas anidadas (p. ej. /mi-perfil). */
  variant?: "default" | "flat";
}) {
  const { addresses, active, loading, error, choose, save, remove, activate } = useUserAddresses(userId);
  const [editing, setEditing] = useState<CustomerAddress | null | "new">(
    autoOpenForm ? "new" : null
  );
  const [busy, setBusy] = useState(false);

  const handleSave = async (address: CustomerAddress) => {
    setBusy(true);
    const saved = await save(address);
    setBusy(false);
    if (!saved) return;
    setEditing(null);
    // Checkout: la dirección recién confirmada se usa de inmediato, sin
    // obligar a buscarla otra vez en la libreta.
    if (autoOpenForm) onSelect?.(saved);
  };

  const handleChoose = async (address: CustomerAddress) => {
    await choose(address);
    setEditing(null);
    onSelect?.(address);
  };

  const handleRemove = async (address: CustomerAddress) => {
    if (!window.confirm(`¿Eliminar "${address.label}"?`)) return;
    await remove(address.id);
    if (editing === address) setEditing(null);
  };

  const renderList = () => (
    <div className={variant === "flat" ? "divide-y divide-gray-100" : "divide-y divide-gray-200 border-2 border-gray-200"}>
      {addresses.map((address) => {
        const isActive = active?.id === address.id;
        return (
          <div key={address.id} className={`flex items-center gap-3 ${variant === "flat" ? "py-3" : "p-3"} ${isActive && variant !== "flat" ? "bg-rose-50" : variant === "flat" ? "" : "bg-white"}`}>
            <MapPin className={`h-5 w-5 shrink-0 ${isActive ? "text-[#eb1901]" : "text-gray-400"}`} />
            <button className="min-w-0 flex-1 text-left" onClick={() => void handleChoose(address)}>
              <span className="block truncate text-sm font-semibold text-gray-900">
                {address.label}
                {isActive && <span className="ml-2 text-[10px] font-bold uppercase text-[#eb1901]">Actual</span>}
              </span>
              <span className="block truncate text-xs text-gray-500">{address.formattedAddress}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditing(address)}
              className="p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              aria-label={`Editar ${address.label}`}
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleRemove(address)}
              className="p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-[#EB1902]"
              aria-label={`Eliminar ${address.label}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="border-2 border-[#EB1902] bg-[#fff3f0] px-3 py-2 text-xs font-medium text-[#EB1902]">
          {error}
        </p>
      )}

      {!autoOpenForm && (
        <button
          type="button"
          onClick={() => setEditing(editing === "new" ? null : "new")}
          className={`flex items-center gap-2 text-xs font-bold text-[#09193B] transition-colors hover:text-[#EB1902] ${variant === "flat" ? "py-2.5" : "w-full border-2 border-dashed border-gray-300 bg-white px-3 py-2.5 text-[11px] uppercase tracking-wide hover:border-[#EB1902] hover:bg-[#fff8f7]"}`}
        >
          <Plus className="h-4 w-4 text-[#EB1902]" />
          {editing === "new" ? "Cancelar" : "Agregar dirección"}
        </button>
      )}

      {editing === "new" && (
        <AddressForm
          onSave={(address) => void handleSave(address)}
          busy={busy}
          title={autoOpenForm ? "¿A dónde te lo entregamos?" : undefined}
          fixedConfirm={autoOpenForm}
        />
      )}
      {editing && editing !== "new" && (
        <AddressForm
          initial={editing}
          onSave={(address) => void handleSave(address)}
          busy={busy}
          fixedConfirm={autoOpenForm}
        />
      )}

      {loading && addresses.length === 0 ? (
        <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-gray-400" />
      ) : (
        <section>
          {!hideListTitle && (
            <h3 className="mb-2 text-sm font-bold text-gray-900">Mis direcciones</h3>
          )}
          {addresses.length > 0 ? (
            renderList()
          ) : (
            <p className={variant === "flat" ? "py-4 text-sm text-gray-500" : "border-2 border-dashed border-gray-300 bg-white p-5 text-center text-xs text-gray-500"}>
              Aún no has agregado una dirección.
            </p>
          )}
          {addresses.length > 0 && (
            <p className="mt-2 text-xs text-gray-500">
              Selecciona una dirección para usarla en tu próximo pedido.
            </p>
          )}
        </section>
      )}

      {active && !addresses.some((item) => item.id === active.id) && (
        <button
          type="button"
          onClick={() => activate(active)}
          className="w-full border-2 border-[#EB1902] bg-white px-4 py-2.5 text-[11px] font-black uppercase tracking-wide text-[#EB1902] transition-colors hover:bg-[#fff3f0]"
        >
          Usar “{active.label}” como dirección actual
        </button>
      )}
    </div>
  );
}
