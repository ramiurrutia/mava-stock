"use client";

import { useState } from "react";
import { BsArrowDown, BsArrowUp, BsArrowsMove, BsCheckLg, BsPlusLg, BsTrash } from "react-icons/bs";
import { removeCatalogTheme, type MeasureOrganization } from "@/data/catalog-organization";
import type { Product } from "@/data/products";

const control = "min-h-10 min-w-0 rounded border border-neutral-300 bg-white px-3 py-2 text-sm disabled:opacity-40";
const action = `${control} inline-flex items-center justify-center gap-2 font-semibold hover:border-[#7E5E35]`;

export function AdminThemeControls({ products, selectedCodes, onSelect, onMove, data, onSave, disabled }: {
  products: Product[];
  selectedCodes: string[];
  onSelect: (codes: string[]) => void;
  onMove: (position: number) => void;
  data: MeasureOrganization;
  onSave: (next: MeasureOrganization) => Promise<boolean>;
  disabled: boolean;
}) {
  const [position, setPosition] = useState("1");
  const [targetTheme, setTargetTheme] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const count = selectedCodes.length;
  const maxPosition = products.length - count + 1;

  async function save(next: MeasureOrganization) {
    setMessage("");
    const saved = await onSave(next);
    if (saved) setMessage("Tematicas guardadas");
    return saved;
  }

  return (
    <div className="mb-4 space-y-3 border-y border-neutral-200 bg-white py-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-4 w-4 accent-[#7E5E35]" checked={count === products.length && count > 0}
            onChange={(event) => onSelect(event.target.checked ? products.map((product) => product.code) : [])} />
          Todos ({products.length})
        </label>
        <span className="text-sm text-neutral-600" role="status">{count} seleccionados</span>
        {count > 0 && <button type="button" className="text-sm underline" onClick={() => onSelect([])}>Limpiar seleccion</button>}
        <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); onMove(Number(position)); }}>
          <label className="flex items-center gap-2 text-sm">Posicion
            <input aria-label={`Posicion del grupo ${products[0]?.measureCode}`} type="number" min={1} max={maxPosition}
              value={position} onChange={(event) => setPosition(event.target.value)} className={`${control} w-20`} required />
          </label>
          <button className={action} disabled={!count || disabled}><BsArrowsMove /> Mover grupo</button>
        </form>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 max-w-full gap-1 text-sm">Tematica de la seleccion
          <select className={`${control} max-w-full`} value={targetTheme} onChange={(event) => setTargetTheme(event.target.value)}>
            <option value="">Sin tematica</option>
            {data.themes.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
          </select>
        </label>
        <button type="button" className={action} disabled={!count || disabled} onClick={async () => {
          const assignments = { ...data.assignments };
          for (const code of selectedCodes) {
            if (targetTheme) assignments[code] = targetTheme;
            else delete assignments[code];
          }
          await save({ ...data, assignments });
        }}><BsCheckLg /> Aplicar tematica</button>
      </div>
      <details className="border-t border-neutral-200 pt-3">
        <summary className="cursor-pointer text-base font-semibold text-[#5F4627]">Tematicas de {products[0]?.measureCode} ({data.themes.length})</summary>
        <div className="mt-3 grid max-w-2xl gap-2">
          {data.themes.map((theme, index) => (
            <div key={theme.id} className="flex min-w-0 flex-wrap items-center gap-2">
              <form className="flex min-w-0 basis-full gap-2 sm:flex-1 sm:basis-0" onSubmit={async (event) => {
                event.preventDefault();
                const nextName = String(new FormData(event.currentTarget).get("name") ?? "").trim();
                await save({ ...data, themes: data.themes.map((item) => item.id === theme.id ? { ...item, name: nextName } : item) });
              }}>
                <input key={theme.name} name="name" aria-label={`Nombre de ${theme.name}`} defaultValue={theme.name} maxLength={80} required className={`${control} w-full`} />
                <button className={action} disabled={disabled} aria-label={`Guardar nombre de ${theme.name}`} title="Guardar nombre"><BsCheckLg /></button>
              </form>
              <button type="button" className={action} disabled={disabled || index === 0} title="Subir tematica" aria-label={`Subir ${theme.name}`} onClick={() => {
                const themes = [...data.themes]; [themes[index - 1], themes[index]] = [themes[index], themes[index - 1]];
                void save({ ...data, themes });
              }}><BsArrowUp /></button>
              <button type="button" className={action} disabled={disabled || index === data.themes.length - 1} title="Bajar tematica" aria-label={`Bajar ${theme.name}`} onClick={() => {
                const themes = [...data.themes]; [themes[index + 1], themes[index]] = [themes[index], themes[index + 1]];
                void save({ ...data, themes });
              }}><BsArrowDown /></button>
              <button type="button" className={`${action} text-red-800`} disabled={disabled} title="Borrar tematica" aria-label={`Borrar ${theme.name}`} onClick={async () => {
                if (!window.confirm(`Borrar "${theme.name}"? Sus cuadros quedaran sin tematica. No se borrara ningun cuadro.`)) return;
                if (await save(removeCatalogTheme(data, theme.id)) && targetTheme === theme.id) setTargetTheme("");
              }}><BsTrash /></button>
              <button type="button" className="text-sm underline" onClick={() => onSelect(products.filter((product) => data.assignments[product.code] === theme.id).map((product) => product.code))}>
                Seleccionar ({products.filter((product) => data.assignments[product.code] === theme.id).length})
              </button>
            </div>
          ))}
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={async (event) => {
            event.preventDefault();
            if (await save({ ...data, themes: [...data.themes, { id: crypto.randomUUID(), name: name.trim() }] })) setName("");
          }}>
            <input aria-label={`Nueva tematica de ${products[0]?.measureCode}`} placeholder="Nueva tematica" className={`${control} flex-1`} value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
            <button className={action} disabled={disabled || !name.trim()}><BsPlusLg /> Agregar</button>
          </form>
        </div>
      </details>
      {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
    </div>
  );
}
