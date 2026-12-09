import { randomUUID } from "node:crypto";
import type { OutletProduct } from "@/data/outlet";

export class OutletError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function config() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new OutletError("Falta configurar Supabase para Outlet.", 503);
  const bucket = process.env.SUPABASE_SOURCES_BUCKET ?? process.env.NEXT_PUBLIC_SUPABASE_SOURCES_BUCKET ?? "sources";
  return { url: url.replace(/\/$/, ""), key, bucket };
}

async function request(path: string, init: RequestInit = {}) {
  const { url, key } = config();
  const response = await fetch(`${url}${path}`, { ...init, cache: "no-store", headers: {
    apikey: key, ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
    ...init.headers,
  } });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (body?.code === "PGRST205" || body?.code === "42P01") {
      throw new OutletError("Falta crear la tabla Outlet. Ejecuta supabase/outlet.sql en Supabase.", 503);
    }
    throw new OutletError("No se pudo guardar o cargar Outlet. Intenta nuevamente.", 502);
  }
  return response;
}

type Row = { id: string; title: string; price: number; storage_path: string };
function product(row: Row): OutletProduct {
  const { url, bucket } = config();
  return { id: row.id, title: row.title, price: row.price,
    imageUrl: `${url}/storage/v1/object/public/${encodeURIComponent(bucket)}/${row.storage_path.split("/").map(encodeURIComponent).join("/")}` };
}

export async function listOutlet() {
  const response = await request("/rest/v1/outlet_products?select=id,title,price,storage_path&active=eq.true&order=created_at.desc,id.asc");
  const rows: Row[] = await response.json();
  return rows.map(product);
}

export function validateOutletDetails(title: unknown, price: unknown) {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120) {
    throw new OutletError("Escribi un titulo de hasta 120 caracteres.");
  }
  const amount = typeof price === "string" && /^\d+$/.test(price) ? Number(price) : price;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000000) {
    throw new OutletError("Ingresa un precio en pesos, sin centavos, mayor a cero.");
  }
  return { title: title.trim(), price: amount };
}

export async function createOutlet(form: FormData) {
  const details = validateOutletDetails(form.get("title"), form.get("price"));
  const image = form.get("image");
  if (!(image instanceof File) || image.size === 0 || image.size > 4 * 1024 * 1024) {
    throw new OutletError("Selecciona una foto JPG, PNG o WebP de hasta 4 MB.");
  }
  const bytes = new Uint8Array(await image.arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = Buffer.from(bytes.slice(0, 4)).toString() === "RIFF" && Buffer.from(bytes.slice(8, 12)).toString() === "WEBP";
  const extension = png ? "png" : jpeg ? "jpg" : webp ? "webp" : null;
  if (!extension) throw new OutletError("La foto debe ser JPG, PNG o WebP.");
  const id = randomUUID();
  const storagePath = `outlet/${id}.${extension}`;
  const { bucket } = config();
  const storageUrl = `/storage/v1/object/${encodeURIComponent(bucket)}/${storagePath}`;
  await request(storageUrl, { method: "POST", headers: { "Content-Type": `image/${jpeg ? "jpeg" : extension}`, "Cache-Control": "public, max-age=31536000, immutable" }, body: bytes });
  try {
    const response = await request("/rest/v1/outlet_products", { method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ id, ...details, storage_path: storagePath }) });
    const rows: Row[] = await response.json();
    return product(rows[0]);
  } catch (error) {
    await request(storageUrl, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}

export async function updateOutlet(id: unknown, changes: { title: string; price: number } | { active: false }) {
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new OutletError("El producto no es valido.");
  }
  const response = await request(`/rest/v1/outlet_products?id=eq.${id}&active=eq.true`, {
    method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(changes),
  });
  const rows: Row[] = await response.json();
  if (!rows.length) throw new OutletError("El producto ya no esta disponible.", 404);
  return product(rows[0]);
}
