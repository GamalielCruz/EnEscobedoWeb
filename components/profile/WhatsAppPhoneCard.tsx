"use client";

import { useState } from "react";
import { useUser } from "@clerk/nextjs";
import { Loader2 } from "lucide-react";

/**
 * Número de WhatsApp del cliente.
 *
 * La fuente de verdad es Clerk (publicMetadata.phone + whatsappConsent), igual
 * que en el checkout. Al guardar se escribe también en localStorage para que
 * el siguiente checkout lo precargue sin esperar a la sesión.
 */

const lastTenDigits = (value: string) => value.replace(/\D/g, "").slice(-10);

const formatPhone = (digits: string) =>
  `+52 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;

export function WhatsAppPhoneCard() {
  const { user, isLoaded } = useUser();
  const savedPhone = lastTenDigits(String(user?.publicMetadata?.phone ?? ""));
  const hasConfirmedPhone =
    savedPhone.length === 10 && user?.publicMetadata?.whatsappConsent === true;

  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const startEditing = () => {
    setPhone(savedPhone);
    setConsent(true);
    setError("");
    setEditing(true);
  };

  const save = async () => {
    const digits = lastTenDigits(phone);
    if (digits.length !== 10) {
      setError("Ingresa un número de 10 dígitos.");
      return;
    }
    if (!consent) {
      setError("Acepta recibir notificaciones por WhatsApp.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/user/save-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits, whatsappConsent: true }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "No pudimos guardar tu número.");
      }
      localStorage.setItem("customerPhone", digits);
      await user?.reload();
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "No pudimos guardar tu número.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (
      !window.confirm(
        "¿Eliminar tu número de WhatsApp? Dejarás de recibir notificaciones de tus pedidos."
      )
    ) {
      return;
    }

    setDeleting(true);
    setError("");
    try {
      const response = await fetch("/api/user/save-phone", { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || "No pudimos eliminar tu número.");
      }
      localStorage.removeItem("customerPhone");
      await user?.reload();
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : "No pudimos eliminar tu número."
      );
    } finally {
      setDeleting(false);
    }
  };

  // Evita mostrar "sin número" mientras Clerk termina de hidratar la sesión.
  if (!isLoaded) {
    return (
      <div className="flex items-center gap-3 border-2 border-gray-200 bg-white px-4 py-3">
        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
        <span className="text-sm text-gray-500">Cargando tu WhatsApp…</span>
      </div>
    );
  }

  if (editing) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="space-y-3 border-2 border-gray-200 bg-white p-4"
      >
        <label
          htmlFor="profile-whatsapp"
          className="block text-sm font-semibold text-gray-800"
        >
          Número de WhatsApp
        </label>
        <div className="flex items-center gap-2 border-2 border-gray-200 bg-gray-50 px-3 py-2.5 transition-all focus-within:border-[#EB1902] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#EB1902]/20">
          <span className="select-none whitespace-nowrap text-sm font-semibold text-gray-600">
            🇲🇽 +52
          </span>
          <div className="mx-1 h-4 w-px bg-gray-300" />
          <input
            id="profile-whatsapp"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={10}
            placeholder="4461234567"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value.replace(/\D/g, "").slice(0, 10));
              if (error) setError("");
            }}
            disabled={saving}
            className="flex-1 bg-transparent text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none disabled:opacity-50"
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => {
              setConsent(event.target.checked);
              if (error) setError("");
            }}
            className="mt-0.5 h-4 w-4 cursor-pointer accent-[#EB1902]"
          />
          <span className="text-xs leading-relaxed text-gray-600">
            Acepto recibir notificaciones de mis pedidos por WhatsApp.
          </span>
        </label>

        {error && <p className="text-xs font-medium text-[#EB1902]">{error}</p>}

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex flex-1 items-center justify-center gap-2 bg-[#09193B] px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white transition-colors hover:bg-[#0d2352] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError("");
            }}
            disabled={saving}
            className="border-2 border-gray-200 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      </form>
    );
  }

  if (!hasConfirmedPhone) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-dashed border-gray-300 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-lg" aria-hidden>
            📱
          </span>
          <p className="text-sm font-semibold text-gray-800">Sin WhatsApp registrado</p>
        </div>
        <button
          type="button"
          onClick={startEditing}
          className="text-xs font-black uppercase tracking-wide text-[#EB1902] underline underline-offset-4"
        >
          Agregar
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-emerald-200 bg-emerald-50 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-lg" aria-hidden>
            📱
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
              WhatsApp confirmado
            </p>
            <p className="text-sm font-bold tracking-wide text-emerald-900">
              {formatPhone(savedPhone)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={startEditing}
            disabled={deleting}
            className="text-xs font-semibold text-emerald-700 underline underline-offset-2 transition-colors hover:text-emerald-900 disabled:opacity-50"
          >
            Cambiar
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            disabled={deleting}
            className="flex items-center gap-1 text-xs font-semibold text-[#EB1902] underline underline-offset-2 transition-colors hover:text-[#c11300] disabled:opacity-50"
          >
            {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
            Eliminar
          </button>
        </div>
      </div>
      {error && <p className="text-xs font-medium text-[#EB1902]">{error}</p>}
    </div>
  );
}
