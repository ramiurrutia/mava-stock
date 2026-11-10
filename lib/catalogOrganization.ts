import {
  organizationMeasures, validateMeasureOrganization,
  type CatalogOrganization, type MeasureOrganization,
} from "@/data/catalog-organization";
import type { ProductMeasureCode } from "@/data/products";

export class OrganizationConflictError extends Error {}

async function requestOrganization(query = "", init: RequestInit = {}) {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Falta configurar Supabase para guardar tematicas.");
  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/catalog_measure_organization${query}`, {
    cache: "no-store", ...init,
    headers: { apikey: key, ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json", ...Object.fromEntries(new Headers(init.headers).entries()) },
  });
  if (response.status === 409) throw new OrganizationConflictError("Otra persona modifico esta medida. Recarga las tematicas antes de guardar.");
  if (!response.ok) throw new Error(response.status === 404
    ? "Falta crear catalog_measure_organization en Supabase. Ejecuta supabase/catalog-organization.sql."
    : "No se pudieron guardar o leer las tematicas. Intenta nuevamente.");
  return response;
}

export async function getCatalogOrganization(): Promise<CatalogOrganization> {
  const response = await requestOrganization("?select=measure_code,themes,assignments,version");
  const rows = await response.json() as (MeasureOrganization & { measure_code: ProductMeasureCode })[];
  return Object.fromEntries(rows.filter((row) => organizationMeasures.includes(row.measure_code))
    .map((row) => [row.measure_code, validateMeasureOrganization(row)]));
}

export async function saveMeasureOrganization(measure: ProductMeasureCode, data: MeasureOrganization) {
  const query = data.version === 0 ? "" : `?measure_code=eq.${measure}&version=eq.${data.version}`;
  const response = await requestOrganization(query, {
    method: data.version === 0 ? "POST" : "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ measure_code: measure, themes: data.themes, assignments: data.assignments,
      version: data.version + 1, updated_at: new Date().toISOString() }),
  });
  const rows = await response.json() as MeasureOrganization[];
  if (rows.length !== 1) throw new OrganizationConflictError("Otra persona modifico esta medida. Recarga las tematicas antes de guardar.");
  return validateMeasureOrganization(rows[0]);
}
