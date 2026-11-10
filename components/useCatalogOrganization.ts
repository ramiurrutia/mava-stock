"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CatalogOrganization, MeasureOrganization } from "@/data/catalog-organization";
import type { ProductMeasureCode } from "@/data/products";

export function useCatalogOrganization(enabled = true) {
  const [organization, setOrganization] = useState<CatalogOrganization>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch("/api/catalog-organization", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar las tematicas.");
        if (!controller.signal.aborted) { setOrganization(data.organization); setError(""); }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "No se pudieron cargar las tematicas.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled, revision]);

  const reload = useCallback(() => { setLoading(true); setRevision((value) => value + 1); }, []);
  async function save(measure: ProductMeasureCode, next: MeasureOrganization) {
    if (busy.current || loading) return false;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/catalog-organization", {
        method: "PUT", headers: { "Content-Type": "application/json", "x-mava-admin-key": window.localStorage.getItem("mava-admin-key") ?? "" },
        body: JSON.stringify({ measureCode: measure, organization: next }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "No se pudieron guardar las tematicas.");
      setOrganization((current) => ({ ...current, [measure]: data.organization }));
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudieron guardar las tematicas.");
      return false;
    } finally { busy.current = false; setSaving(false); }
  }
  return { organization, loading, saving, error, reload, save };
}
