"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { BsPencil, BsPlusLg, BsTrash } from "react-icons/bs";
import { formatOutletPrice, type OutletProduct } from "@/data/outlet";

function OutletPhoto({ product }: { product: OutletProduct }) {
  const [failed, setFailed] = useState(false);
  return <div className="relative grid aspect-[4/5] place-items-center bg-neutral-100">
    {failed ? <span className="p-4 text-center text-sm text-neutral-500">Foto no disponible</span> :
      <Image src={product.imageUrl} alt={product.title} fill unoptimized sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
        className="object-contain" onError={() => setFailed(true)} />}
  </div>;
}

export function OutletGallery({ admin = false }: { admin?: boolean }) {
  const [products, setProducts] = useState<OutletProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<OutletProduct | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [message, setMessage] = useState("");
  const submitting = useRef(false);
  const endpoint = admin ? "/api/admin/outlet" : "/api/outlet";
  function headers(): Record<string, string> {
    return admin ? { "x-mava-admin-key": localStorage.getItem("mava-admin-key") ?? "" } : {};
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(admin ? "/api/admin/outlet" : "/api/outlet", {
      cache: "no-store", signal: controller.signal,
      headers: admin ? { "x-mava-admin-key": localStorage.getItem("mava-admin-key") ?? "" } : {},
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (!controller.signal.aborted) { setProducts(data.products); setError(""); }
    }).catch((error) => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "No se pudo cargar Outlet.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [admin, revision]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !editing) return;
    const form = new FormData(event.currentTarget);
    submitting.current = true;
    setBusy(true); setSaveError(""); setMessage("");
    try {
      const creating = editing === "new";
      const response = await fetch(endpoint, {
        method: creating ? "POST" : "PATCH",
        headers: { ...headers(), ...(creating ? {} : { "Content-Type": "application/json" }) },
        body: creating ? form : JSON.stringify({ id: editing.id, title: form.get("title"), price: Number(form.get("price")) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setProducts((current) => creating ? [data.product, ...current] : current.map((product) => product.id === data.product.id ? data.product : product));
      setEditing(null); setMessage(creating ? "Producto publicado en Outlet." : "Producto actualizado.");
    } catch (error) { setSaveError(error instanceof Error ? error.message : "No se pudo guardar."); }
    finally { setBusy(false); submitting.current = false; }
  }

  async function remove(product: OutletProduct) {
    if (submitting.current || !window.confirm(`Retirar "${product.title}" del Outlet?`)) return;
    submitting.current = true; setBusy(true); setSaveError(""); setMessage("");
    try {
      const response = await fetch(endpoint, { method: "DELETE", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify({ id: product.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setMessage("Producto retirado del Outlet.");
    } catch (error) { setSaveError(error instanceof Error ? error.message : "No se pudo retirar."); }
    finally { setBusy(false); submitting.current = false; }
  }

  return <section aria-label="Productos outlet">
    {admin ? <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-base text-neutral-600">{products.length} productos publicados</p>
      <button type="button" disabled={busy || loading || Boolean(error)} onClick={() => { setEditing("new"); setSaveError(""); setMessage(""); }} className="admin-button admin-button-primary"><BsPlusLg /> Nuevo producto</button>
    </div> : null}
    {editing ? <form key={editing === "new" ? "new" : editing.id} onSubmit={save} className="mb-6 grid gap-4 border-y border-neutral-300 py-5 sm:grid-cols-2">
      <h2 className="text-lg font-semibold sm:col-span-2">{editing === "new" ? "Nuevo producto Outlet" : "Editar producto Outlet"}</h2>
      <label className="admin-field">Título<input name="title" required maxLength={120} defaultValue={editing === "new" ? "" : editing.title} disabled={busy} /></label>
      <label className="admin-field">Precio (ARS)<input name="price" type="number" inputMode="numeric" required min={1} max={1000000000} step={1} defaultValue={editing === "new" ? "" : editing.price} disabled={busy} /></label>
      {editing === "new" ? <label className="admin-field sm:col-span-2">Foto (JPG, PNG o WebP, hasta 4 MB)<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required disabled={busy} /></label> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button className="admin-button admin-button-primary" disabled={busy}>{busy ? "Guardando..." : "Guardar"}</button>
        <button type="button" className="admin-button" disabled={busy} onClick={() => { setEditing(null); setSaveError(""); }}>Cancelar</button>
      </div>
    </form> : null}
    {saveError ? <p role="alert" className="mb-4 text-base text-red-800">{saveError}</p> : null}
    {message ? <p role="status" className="mb-4 text-base text-emerald-800">{message}</p> : null}
    {loading ? <p role="status" className="flex items-center gap-3 py-10 text-neutral-600"><span className="h-5 w-5 animate-spin rounded-full border-2 border-neutral-300 border-t-[#7E5E35] motion-reduce:animate-none" />Cargando Outlet...</p>
      : error ? <div role="alert" className="py-8"><p>{error}</p><button type="button" className="mt-3 font-semibold underline" onClick={() => { setLoading(true); setRevision((value) => value + 1); }}>Reintentar</button></div>
      : products.length ? <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-3 xl:grid-cols-4">
        {products.map((product) => <article key={product.id} className="min-w-0 overflow-hidden rounded border border-neutral-200 bg-white">
          <OutletPhoto key={product.imageUrl} product={product} />
          <div className="space-y-2 p-3 sm:p-4">
            <h2 className="break-words text-base font-medium leading-snug sm:text-lg">{product.title}</h2>
            <p className="break-words text-lg font-semibold text-[#654b32]">{formatOutletPrice(product.price)}</p>
            {admin ? <div className="flex gap-2 border-t border-neutral-200 pt-3">
              <button type="button" title="Editar producto" aria-label={`Editar ${product.title}`} disabled={busy || editing !== null} className="admin-button" onClick={() => { setEditing(product); setSaveError(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}><BsPencil /></button>
              <button type="button" title="Retirar del Outlet" aria-label={`Retirar ${product.title}`} disabled={busy || editing !== null} className="admin-button" onClick={() => void remove(product)}><BsTrash /></button>
            </div> : null}
          </div>
        </article>)}
      </div> : <p className="py-12 text-center text-base text-neutral-600">{admin ? "Todavía no hay productos publicados en Outlet." : "Por ahora no hay productos en Outlet."}</p>}
  </section>;
}
