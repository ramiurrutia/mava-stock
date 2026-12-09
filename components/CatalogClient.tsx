"use client";

import Image from "next/image";
import Link from "next/link";
import { BsArrowRight, BsTag } from "react-icons/bs";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ProductGrid } from "@/components/ProductGrid";
import { useCatalogOrganization } from "@/components/useCatalogOrganization";
import { groupProductsByTheme } from "@/data/catalog-organization";
import { SelectedBar } from "@/components/SelectedBar";
import {
  useCatalogHighlights,
  useCatalogProducts,
} from "@/components/useCatalogProducts";
import {
  applyLocalStock,
  useAdminMode,
  useLocalStock,
} from "@/components/useAdminStock";
import {
  applyProductPriceList,
  getProductDefaultPriceId,
  orderProductsByManualOrder,
  productFolders,
  type PriceOptionId,
  type PriceList,
  type ProductFolderId,
  type ProductMeasureCode,
  type SelectedPriceIds,
} from "@/data/products";

const folderUrlParam = "tamano";
const catalogNoticeStorageKey = "mava-catalog-notice-hidden";
const catalogNoticeChangeEvent = "mava-catalog-notice-change";

function subscribeCatalogNotice(callback: () => void) {
  if (typeof window === "undefined") {
    return () => {};
  }

  window.addEventListener("storage", callback);
  window.addEventListener(catalogNoticeChangeEvent, callback);

  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(catalogNoticeChangeEvent, callback);
  };
}

function getCatalogNoticeSnapshot() {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(catalogNoticeStorageKey) !== "true";
}

function getCatalogNoticeServerSnapshot() {
  return false;
}

function getMeasureSectionId(measureCode: ProductMeasureCode) {
  return `catalog-section-${measureCode.toLowerCase()}`;
}

function getMeasureUrlValue(
  folderId: ProductFolderId,
  measureCode: ProductMeasureCode,
) {
  return `${folderId}-${measureCode.toLowerCase()}`;
}

function getCatalogUrl(
  folderId: ProductFolderId | null,
  measureCode: ProductMeasureCode | null = null,
  themeKey = "",
) {
  const url = new URL(window.location.href);

  if (folderId) {
    url.searchParams.set(
      folderUrlParam,
      measureCode ? getMeasureUrlValue(folderId, measureCode) : folderId,
    );
  } else {
    url.searchParams.delete(folderUrlParam);
  }
  if (folderId && themeKey) url.searchParams.set("tematica", themeKey);
  else url.searchParams.delete("tematica");

  return `${url.pathname}${url.search}${url.hash}`;
}

function getCatalogRouteFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const value = params.get(folderUrlParam);
  const exactFolder = productFolders.find((folder) => folder.id === value);

  if (exactFolder) {
    return {
      folderId: exactFolder.id,
      measureCode: null,
    };
  }

  for (const folder of productFolders) {
    const prefix = `${folder.id}-`;

    if (!value?.startsWith(prefix)) {
      continue;
    }

    const measureSlug = value.slice(prefix.length);
    const measure = folder.measures.find(
      (item) => item.code.toLowerCase() === measureSlug,
    );

    if (measure) {
      return {
        folderId: folder.id,
        measureCode: measure.code,
      };
    }
  }

  return {
    folderId: null,
    measureCode: null,
  };
}

export function CatalogClient({
  priceList,
}: {
  priceList: PriceList;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedFolderId, setSelectedFolderId] =
    useState<ProductFolderId | null>(null);
  const [selectedMeasureCode, setSelectedMeasureCode] =
    useState<ProductMeasureCode | null>(null);
  const [selectedPriceIds, setSelectedPriceIds] = useState<SelectedPriceIds>(
    {},
  );
  const [search, setSearch] = useState("");
  const [selectedThemeKey, setSelectedThemeKey] = useState("");
  const resultsRef = useRef<HTMLDivElement>(null);
  const [dismissedCatalogNotice, setDismissedCatalogNotice] = useState(false);
  const shouldShowCatalogNotice = useSyncExternalStore(
    subscribeCatalogNotice,
    getCatalogNoticeSnapshot,
    getCatalogNoticeServerSnapshot,
  );
  const showCatalogNotice = shouldShowCatalogNotice && !dismissedCatalogNotice;
  const { isAdmin } = useAdminMode();
  const { unavailableProductIds } = useLocalStock();
  const catalogProducts = useCatalogProducts();
  const { organization, loading: themesLoading, error: themesError, reload: reloadThemes } = useCatalogOrganization();
  const catalogHighlights = useCatalogHighlights();
  const highlightedFolderIds = new Set(catalogHighlights.folderIds);
  const highlightedMeasureCodes = new Set(catalogHighlights.measureCodes);
  const highlightedProductCodes = new Set(catalogHighlights.productCodes);

  const activeFolder = productFolders.find(
    (item) => item.id === selectedFolderId,
  );
  const productsWithLocalStock = applyLocalStock(
    catalogProducts.map((product) => applyProductPriceList(product, priceList)),
    unavailableProductIds,
  );
  const catalogVisibleProducts = productsWithLocalStock.filter(
    (product) => product.available,
  );
  const catalogVisibleProductIds = new Set(
    catalogVisibleProducts.map((product) => product.id),
  );
  const visibleSelectedIds = selectedIds.filter((id) =>
    catalogVisibleProductIds.has(id),
  );
  const visibleSelectedPriceIds = Object.fromEntries(
    Object.entries(selectedPriceIds).filter(([id]) =>
      catalogVisibleProductIds.has(id),
    ),
  );
  const normalizedSearch = search.trim().toLowerCase();
  const themeSections = activeFolder?.measures.map((measure) => ({
    measure,
    groups: groupProductsByTheme(
      catalogVisibleProducts.filter((product) => product.folderId === activeFolder.id && product.measureCode === measure.code),
      organization[measure.code],
    ),
  })) ?? [];
  const activeThemeKey = themeSections.some((section) => section.groups.some(
    (group) => `${section.measure.code}:${group.id}` === selectedThemeKey,
  )) ? selectedThemeKey : "";

  const filteredProductSections = activeFolder
    ? activeFolder.measures
        .map((measure) => {
          const measureProducts = orderProductsByManualOrder(
            catalogVisibleProducts.filter((product) => {
              const matchesFolder = product.folderId === activeFolder.id;
              const matchesMeasure = product.measureCode === measure.code;
              const matchesSearch =
                normalizedSearch.length === 0 ||
                product.code.toLowerCase().includes(normalizedSearch) ||
                product.name.toLowerCase().includes(normalizedSearch) ||
                product.category.toLowerCase().includes(normalizedSearch) ||
                Boolean(organization[measure.code]?.themes.some((theme) =>
                  theme.id === organization[measure.code]?.assignments[product.code] &&
                  theme.name.toLowerCase().includes(normalizedSearch)));

              return matchesFolder && matchesMeasure && matchesSearch;
            }),
          );
          const groups = groupProductsByTheme(measureProducts, organization[measure.code])
            .filter((group) => !activeThemeKey || `${measure.code}:${group.id}` === activeThemeKey);

          return {
            measure,
            groups,
            products: groups.flatMap((group) => group.products),
          };
        })
        .filter((section) => section.products.length > 0)
    : [];
  const filteredProductCount = filteredProductSections.reduce(
    (total, section) => total + section.products.length,
    0,
  );

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Animate the existing grid without remounting cards or reloading their images.
    const animation = resultsRef.current?.animate(
      [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 240, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
    );
    return () => animation?.cancel();
  }, [activeThemeKey, selectedFolderId]);

  useEffect(() => {
    function syncFolderFromUrl() {
      const route = getCatalogRouteFromUrl();

      setSelectedFolderId(route.folderId);
      setSelectedMeasureCode(route.measureCode);
      setSelectedThemeKey(route.folderId ? new URLSearchParams(window.location.search).get("tematica") ?? "" : "");
      setSearch("");
    }

    syncFolderFromUrl();
    window.addEventListener("popstate", syncFolderFromUrl);

    return () => {
      window.removeEventListener("popstate", syncFolderFromUrl);
    };
  }, []);

  useEffect(() => {
    if (!selectedMeasureCode || filteredProductCount === 0) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(getMeasureSectionId(selectedMeasureCode))
        ?.scrollIntoView({
          block: "start",
        });
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [filteredProductCount, selectedMeasureCode]);

  function getFolderProductCount(folderId: ProductFolderId) {
    return catalogVisibleProducts.filter(
      (product) => product.folderId === folderId,
    ).length;
  }

  function toggleProduct(id: string) {
    const product = productsWithLocalStock.find((item) => item.id === id);

    if (!product?.available) {
      return;
    }

    const isSelected = selectedIds.includes(id);

    setSelectedIds(
      isSelected
        ? selectedIds.filter((selectedId) => selectedId !== id)
        : [...selectedIds, id],
    );

    if (isSelected) {
      setSelectedPriceIds((current) => {
        const next = { ...current };
        delete next[id];

        return next;
      });
    } else {
      const defaultPriceId = getProductDefaultPriceId(product);

      setSelectedPriceIds((current) => ({
        ...current,
        [id]: defaultPriceId,
      }));
    }
  }

  function toggleProductPrice(id: string, priceId: PriceOptionId) {
    const product = productsWithLocalStock.find((item) => item.id === id);

    if (!product?.available) {
      return;
    }

    const shouldDeselectProduct = selectedPriceIds[id] === priceId;

    setSelectedIds((current) =>
      shouldDeselectProduct
        ? current.filter((selectedId) => selectedId !== id)
        : current.includes(id)
          ? current
          : [...current, id],
    );
    setSelectedPriceIds((current) => {
      if (shouldDeselectProduct) {
        const next = { ...current };
        delete next[id];

        return next;
      }

      return {
        ...current,
        [id]: priceId,
      };
    });
  }

  function selectFolder(folderId: ProductFolderId) {
    setSelectedThemeKey("");
    setSelectedFolderId(folderId);
    setSelectedMeasureCode(null);
    setSearch("");
    window.history.pushState(null, "", getCatalogUrl(folderId));
  }

  function selectMeasure(
    folderId: ProductFolderId,
    measureCode: ProductMeasureCode,
  ) {
    setSelectedThemeKey("");
    setSelectedFolderId(folderId);
    setSelectedMeasureCode(measureCode);
    setSearch("");
    window.history.pushState(null, "", getCatalogUrl(folderId, measureCode));
  }

  function returnToSizes() {
    setSelectedThemeKey("");
    setSelectedFolderId(null);
    setSelectedMeasureCode(null);
    setSearch("");
    window.history.replaceState(null, "", getCatalogUrl(null));
  }

  function selectTheme(themeKey: string) {
    setSelectedThemeKey(themeKey);
    setSelectedMeasureCode(null);
    window.history.pushState(null, "", getCatalogUrl(selectedFolderId, null, themeKey));
    document.getElementById("catalog-filters")?.scrollIntoView({ block: "start" });
  }

  function closeCatalogNotice() {
    setDismissedCatalogNotice(true);
  }

  function hideCatalogNoticePermanently() {
    window.localStorage.setItem(catalogNoticeStorageKey, "true");
    window.dispatchEvent(new Event(catalogNoticeChangeEvent));
    setDismissedCatalogNotice(true);
  }

  return (
    <main className="min-h-screen bg-[#f6f5f2] text-neutral-950">
      {showCatalogNotice ? (
        <div
          className="fixed inset-0 z-80 grid place-items-center bg-neutral-950/45 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="catalog-notice-title"
        >
          <div className="w-full max-w-md border border-neutral-200 bg-white p-5 shadow-[0_24px_70px_rgba(0,0,0,0.26)]">
            <Image
              src="/mava-logo.png"
              alt="MAVA Cuadros"
              width={861}
              height={610}
              priority
              className="mx-auto h-auto w-40 object-contain sm:w-42 p-4"
            />
            <p className="text-base font-semibold text-neutral-950 uppercase">
              - Las imágenes están impresas en tela y montadas sobre bastidor.
            </p>
            <p className="mt-2 text-base font-semibold text-neutral-950 uppercase">
              - Los cuadros están armados con el color de marco y fondo que
              creemos más conveniente, pero podemos charlar al respecto sobre
              modificaciones.
            </p>

            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={closeCatalogNotice}
                className="h-11 border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-800 transition hover:border-neutral-950 hover:bg-neutral-100"
              >
                Entendido
              </button>
              <button
                type="button"
                onClick={hideCatalogNoticePermanently}
                className="h-11 bg-neutral-950 px-4 text-sm font-semibold text-white transition hover:bg-neutral-700"
              >
                No volver a mostrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div className="mx-auto w-full max-w-7xl px-2.5 pb-24 pt-3 sm:px-4 lg:px-6">
        <header className="mb-4 border-b border-neutral-300 pb-4">
          <div className="relative text-center">
            <div>
              <Image
                src="/mava-logo.png"
                alt="MAVA Cuadros"
                width={861}
                height={610}
                priority
                className="mx-auto h-auto w-42 object-contain sm:w-60 p-4"
              />
              <h1 className="sr-only">MAVA CUADROS</h1>
              <p className="text-sm font-semibold uppercase text-neutral-600">
                {priceList === "minorista" ? "Catálogo minorista" : "Catálogo mayorista"}
              </p>
              {priceList === "minorista" ? (
                <div className="mt-2 space-y-1 text-sm">
                  <p className="font-semibold text-neutral-950">
                    3 cuotas sin interés
                  </p>
                  <p className="font-medium text-[#7E5E35]">
                    10% de descuento con transferencia
                  </p>
                </div>
              ) : null}
              <p className="mt-2 text-base font-semibold text-[#7E5E35]">
                {activeFolder
                  ? "Clickea las imagenes para realizar tu pedido"
                  : "Elegi un tamaño para ver los cuadros disponibles"}
              </p>
            </div>

            {isAdmin ? (
              <div className="mt-3 flex justify-center gap-2 sm:absolute sm:right-0 sm:top-0 sm:mt-0">
                <Link
                  href="/admin"
                  className="border border-[#7E5E35] bg-[#7E5E35] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#5F4627] sm:px-4 sm:text-sm"
                >
                  Panel admin
                </Link>
                <Link
                  href="/stock"
                  target="_blank"
                  className="hidden border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-700 transition hover:border-neutral-950 hover:text-neutral-950 sm:block"
                >
                  Imprimir stock
                </Link>
              </div>
            ) : null}
          </div>
        </header>

        {!activeFolder ? (
          <section
            key="size-menu"
            className="catalog-panel"
            aria-label="Elegir tamaño del cuadro"
          >
            <div
              role="group"
              aria-label="Tamaños disponibles"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              {productFolders.map((item) => {
                const folderHighlighted = highlightedFolderIds.has(item.id);

                return (
                  <article
                    key={item.id}
                    className={`group min-h-29 border bg-white p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                      folderHighlighted
                        ? "border-[#9A6D32] border-2 shadow-[0_0_0_4px_rgba(194,139,50,0.34),0_16px_40px_rgba(126,94,53,0.34)]"
                        : "border-neutral-300 shadow-sm hover:border-neutral-950"
                    }`}
                  >
                    {folderHighlighted ? (
                      <div className="mb-2 text-center">
                        <span className="inline-flex bg-[#7E5E35] px-2.5 py-1 text-[10px] font-semibold uppercase text-white">
                          Nuestro tamaño más vendido
                        </span>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => selectFolder(item.id)}
                      className="block w-full text-left"
                    >
                      <span className="block text-center text-lg font-semibold leading-tight">
                        {item.label}
                      </span>
                      <span className="block text-center text-xs font-semibold text-neutral-500 transition group-hover:text-[#7E5E35]">
                        {getFolderProductCount(item.id)} cuadros disponibles
                      </span>
                    </button>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                      {item.measures.map((measure) => {
                        const measureHighlighted = highlightedMeasureCodes.has(
                          measure.code,
                        );

                        return (
                          <button
                            key={measure.code}
                            type="button"
                            onClick={() =>
                              selectMeasure(item.id, measure.code)
                            }
                            className={`group/measure inline-flex border px-2.5 py-1.5 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 ${
                              measureHighlighted
                                ? "flex-col items-center border-[#9A6D32]/70 border-3 bg-[#7E5E35]/10 text-[#5F4627] shadow-[0_0_0_4px_rgba(194,139,50,0.36),0_12px_30px_rgba(126,94,53,0.34)]"
                                : "items-center gap-1.5 border-neutral-300 bg-white text-neutral-800 hover:border-[#7E5E35] group-hover:border-[#7E5E35]/50"
                            }`}
                          >
                            {measureHighlighted ? (
                              <span className="text-center text-[9px] font-bold uppercase leading-tight text-[#7E5E35]">
                                Nuestro tamaño más vendido
                              </span>
                            ) : null}
                            <span className="inline-flex items-center gap-1.5">
                              <span className="text-neutral-950 transition group-hover/measure:text-current">
                                {measure.label}
                              </span>{" "}
                              <span className="font-medium text-neutral-500 transition group-hover/measure:text-current">
                                {measure.size}
                              </span>
                              <span aria-hidden="true" className="text-xs">
                                →
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
              <Link
                href="/outlet"
                className="group grid min-h-24 grid-cols-[1.5rem_1fr_1.5rem] items-center gap-3 border border-neutral-300 bg-white px-5 py-6 text-[#654b32] shadow-sm transition duration-200 hover:border-[#7E5E35] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7E5E35] sm:col-span-2 sm:px-8"
              >
                <BsTag aria-hidden="true" className="h-6 w-6" />
                <span className="text-center text-lg font-semibold text-neutral-950">Outlet</span>
                <BsArrowRight aria-hidden="true" className="h-5 w-5 transition-transform group-hover:translate-x-1 motion-reduce:transform-none" />
              </Link>
            </div>
          </section>
        ) : (
          <section
            key={activeFolder.id}
            className="catalog-panel"
            aria-label={`Cuadros ${activeFolder.label}`}
          >
            <header id="catalog-filters" aria-label="Filtros del catalogo" className="sticky top-0 z-30 mb-5 grid gap-3 border-b border-neutral-300 bg-[#f6f5f2] py-3 sm:grid-cols-[auto_1fr] sm:items-end">
              <button
                type="button"
                onClick={returnToSizes}
                className="flex h-11 items-center justify-center border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-800 transition hover:border-neutral-950 hover:text-neutral-950 sm:justify-start"
              >
                ← Volver a tamaños
              </button>
              <div className="min-w-0">
                <label className="grid min-w-0 gap-1 text-sm font-semibold text-neutral-700">
                  Buscar cuadros
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                    placeholder="Nombre, código o temática"
                    className="h-11 w-full min-w-0 rounded border border-neutral-300 bg-white px-3 text-base font-normal text-neutral-950 focus:border-[#7E5E35] focus:outline-2 focus:outline-[#7E5E35]" />
                </label>
              </div>
              <div role="group" aria-label="Temáticas" className="flex min-w-0 gap-2 overflow-x-auto pb-1 sm:col-span-2">
                {[{ key: "", name: "Todas", count: themeSections.reduce((sum, section) => sum + section.groups.reduce((total, group) => total + group.products.length, 0), 0) },
                  ...themeSections.flatMap((section) => section.groups.map((group) => ({
                    key: `${section.measure.code}:${group.id}`,
                    name: `${group.name}${activeFolder.measures.length > 1 ? ` · ${section.measure.label}` : ""}`,
                    count: group.products.length,
                  }))),
                ].map((theme) => (
                  <button key={theme.key} type="button" aria-pressed={activeThemeKey === theme.key}
                    disabled={themesLoading || Boolean(themesError)}
                    onClick={() => selectTheme(theme.key)}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7E5E35] disabled:opacity-60 ${activeThemeKey === theme.key ? "border-[#7E5E35] bg-[#7E5E35] text-white" : "border-neutral-300 bg-white text-neutral-700 hover:border-[#7E5E35] hover:text-[#5F4627]"}`}>
                    {theme.name}<span className="font-normal opacity-75">{theme.count}</span>
                  </button>
                ))}
              </div>
              <p role="status" className="text-sm text-neutral-600 sm:col-span-2">{themesLoading ? "Cargando temáticas..." : `${filteredProductCount} cuadros disponibles`}</p>
              {themesError ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800 sm:col-span-2">
                  <span>No se pudieron cargar las temáticas.</span>
                  <button type="button" onClick={reloadThemes} className="font-semibold underline">Reintentar</button>
                </div>
              ) : null}
            </header>

            <div ref={resultsRef} data-catalog-results>
            {filteredProductCount > 0 ? (
              <div className="grid gap-8 pb-24">
                {filteredProductSections.map((section) => (
                  <section
                    key={section.measure.code}
                    id={getMeasureSectionId(section.measure.code)}
                    className="scroll-mt-72 pt-2 first:pt-0 sm:scroll-mt-40"
                    aria-labelledby={`${section.measure.code.toLowerCase()}-section-title`}
                  >
                    {activeFolder.measures.length > 1 ? (
                      <div
                        className={`mb-3 flex flex-col items-center justify-center border-b py-2 ${
                          highlightedMeasureCodes.has(section.measure.code)
                            ? "border-[#9A6D32] bg-[#7E5E35]/5"
                            : "border-neutral-400"
                        }`}
                      >
                        <h2
                          id={`${section.measure.code.toLowerCase()}-section-title`}
                          className="text-lg font-bold tracking-wider uppercase text-neutral-950 leading-4"
                        >
                          {section.measure.label}
                        </h2>
                        <p className="text-xs font-semibold text-neutral-600 tracking-wide">
                          {section.measure.size}
                        </p>
                        {highlightedMeasureCodes.has(section.measure.code) ? (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-[#5F4627]">
                            Nuestro tamaño más vendido
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {section.groups.map((group) => (
                      <section key={group.id} aria-label={`${section.measure.label}: ${group.name}`} className="mb-6 last:mb-0">
                        <div className="mb-3 flex items-center gap-3 border-b border-neutral-300 pb-2">
                          <h3 className="min-w-0 break-words text-lg font-semibold text-[#5F4627]">{group.name}</h3>
                          <span className="shrink-0 text-sm text-neutral-500">{group.products.length}</span>
                        </div>
                        <ProductGrid
                          products={group.products}
                          bestSellerCodes={highlightedProductCodes}
                          selectedIds={visibleSelectedIds}
                          selectedPriceIds={visibleSelectedPriceIds}
                          onToggle={toggleProduct}
                          onPriceToggle={toggleProductPrice}
                        />
                      </section>
                    ))}
                  </section>
                ))}
              </div>
            ) : (
              <section className="border border-dashed border-neutral-300 bg-white px-5 py-10 text-center">
                <h2 className="text-lg font-semibold">
                  No hay cuadros para mostrar
                </h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-neutral-500">
                  Proba limpiando la busqueda o volviendo a elegir otro tamaño.
                </p>
                {search.trim().length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="mt-6 bg-neutral-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800"
                  >
                    Limpiar busqueda
                  </button>
                ) : null}
              </section>
            )}
            </div>
          </section>
        )}

        {isAdmin ? (
          <div className="mt-6 flex justify-center gap-4 sm:hidden">
            <Link
              href="/stock"
              target="_blank"
              className="text-sm font-medium text-neutral-500 underline-offset-4 transition hover:text-neutral-950 hover:underline"
            >
              Imprimir todo el stock
            </Link>
          </div>
        ) : null}
        <SelectedBar
          priceList={priceList}
          products={productsWithLocalStock}
          selectedIds={visibleSelectedIds}
          selectedPriceIds={visibleSelectedPriceIds}
          onClear={() => {
            setSelectedIds([]);
            setSelectedPriceIds({});
          }}
        />
      </div>
    </main>
  );
}
