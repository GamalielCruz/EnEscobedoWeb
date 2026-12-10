"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, UserRound } from "lucide-react";
import { RatingSummaryCard } from "@/components/ratings/RatingSummaryCard";
import type { ReputationSummary } from "@/lib/order-ratings";

/**
 * MI PERFIL DEL CLIENTE.
 *
 * Identidad: Clerk (nombre) — el cliente no vive en Sanity.
 * Reputación: promedio ANÓNIMO de las evaluaciones RECIBIDAS de los
 * repartidores sobre una ventana móvil de las últimas 50. Reutiliza lo que ya
 * existe: no requiere campos nuevos.
 */

type Profile = {
  name: string;
  summary: ReputationSummary;
};

export function CustomerProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/customer/profile", { signal, cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok || !body?.profile) {
        throw new Error(body?.error || "No pudimos cargar tu perfil.");
      }
      setProfile(body.profile as Profile);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error && err.message ? err.message : "No pudimos cargar tu perfil.");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  const run = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    void load(controller.signal);
  }, [load]);

  useEffect(() => {
    run();
    return () => abortRef.current?.abort();
  }, [run]);

  if (loading && !profile) {
    return (
      <div className="flex items-center gap-3 border-2 border-gray-200 bg-white px-4 py-6">
        <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-hidden />
        <span className="text-sm text-gray-500">Cargando tu reputación…</span>
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-dashed border-gray-300 bg-white px-4 py-5">
        <div className="flex min-w-0 items-start gap-3">
          <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-black text-[#09193B]">No pudimos cargar tu perfil</p>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={run}
          className="flex shrink-0 items-center gap-2 border-2 border-gray-200 px-3 py-2 text-[11px] font-black uppercase tracking-wide text-[#09193B] transition-colors hover:bg-gray-50"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          Reintentar
        </button>
      </div>
    );
  }

  if (!profile) return null;

  return (
    <RatingSummaryCard
      name={profile.name}
      subtitle="Cliente de ElMenu"
      summary={profile.summary}
    />
  );
}
