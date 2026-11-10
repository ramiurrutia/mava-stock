import type { Product, ProductMeasureCode } from "./products";

export type CatalogTheme = { id: string; name: string };
export type MeasureOrganization = {
  themes: CatalogTheme[];
  assignments: Record<string, string>;
  version: number;
};
export type CatalogOrganization = Partial<Record<ProductMeasureCode, MeasureOrganization>>;
export const emptyMeasureOrganization: MeasureOrganization = {
  themes: [], assignments: {}, version: 0,
};
export const organizationMeasures: ProductMeasureCode[] = ["XGM", "XG", "DNG", "TC", "SG", "SGF", "TEXTURADO"];

export function validateMeasureOrganization(value: unknown): MeasureOrganization {
  if (!value || typeof value !== "object") throw new Error("Faltan las tematicas.");
  const data = value as MeasureOrganization;
  if (!Array.isArray(data.themes) || data.themes.length > 100 ||
      !data.assignments || typeof data.assignments !== "object" || Array.isArray(data.assignments) ||
      !Number.isSafeInteger(data.version) || data.version < 0 || data.version >= 2147483647) {
    throw new Error("La organizacion no es valida.");
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  const themes = data.themes.map((theme) => {
    if (!theme || typeof theme.id !== "string" || theme.id === "unassigned" || !/^[a-zA-Z0-9-]{1,80}$/.test(theme.id) ||
        typeof theme.name !== "string" || !theme.name.trim() || theme.name.trim().length > 80) {
      throw new Error("Cada tematica necesita un nombre de hasta 80 caracteres.");
    }
    const name = theme.name.trim();
    if (ids.has(theme.id) || names.has(name.toLocaleLowerCase("es"))) {
      throw new Error("Ya existe esa tematica en esta medida.");
    }
    ids.add(theme.id);
    names.add(name.toLocaleLowerCase("es"));
    return { id: theme.id, name };
  });
  const entries = Object.entries(data.assignments);
  if (entries.length > 20000 || entries.some(([code, id]) =>
    !/^[A-Z0-9][A-Z0-9_-]{0,99}$/.test(code) || !ids.has(id))) {
    throw new Error("Hay cuadros asignados a una tematica inexistente.");
  }
  return { themes, assignments: Object.fromEntries(entries), version: data.version };
}

export function removeCatalogTheme(data: MeasureOrganization, id: string): MeasureOrganization {
  return { ...data, themes: data.themes.filter((theme) => theme.id !== id),
    assignments: Object.fromEntries(Object.entries(data.assignments).filter(([, themeId]) => themeId !== id)) };
}

export function groupProductsByTheme(products: Product[], data = emptyMeasureOrganization) {
  const assigned = new Set(data.themes.map((theme) => theme.id));
  return [
    ...data.themes.map((theme) => ({ ...theme, products: products.filter((product) => data.assignments[product.code] === theme.id) })),
    { id: "unassigned", name: "Sin tematica", products: products.filter((product) => !assigned.has(data.assignments[product.code])) },
  ].filter((group) => group.products.length > 0);
}

// Replace only the slots of this measure; other measures never move with the selection.
export function moveProductBlock<T extends Pick<Product, "code" | "measureCode">>(
  products: T[], measure: ProductMeasureCode, codes: string[], position: number,
): T[] {
  const selected = new Set(codes);
  const siblings = products.filter((product) => product.measureCode === measure);
  const block = siblings.filter((product) => selected.has(product.code));
  if (!block.length || !Number.isSafeInteger(position)) return products;
  const remaining = siblings.filter((product) => !selected.has(product.code));
  const target = Math.max(0, Math.min(position - 1, remaining.length));
  const reordered = [...remaining.slice(0, target), ...block, ...remaining.slice(target)];
  let index = 0;
  return products.map((product) => product.measureCode === measure ? reordered[index++] : product);
}
