"use client";

import { OutletGallery } from "@/components/OutletGallery";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { AdminNavigation } from "./AdminNavigation";
import { useEffect, useRef, useState } from "react";
import { FramePreview } from "@/components/FramePreview";
import { AdminThemeControls } from "@/components/AdminThemeControls";
import { useCatalogOrganization } from "@/components/useCatalogOrganization";
import { emptyMeasureOrganization, groupProductsByTheme, moveProductBlock } from "@/data/catalog-organization";
import { BulkStockConfirmDialog } from "@/components/BulkStockConfirmDialog";
import { createImageReviewSession } from "@/components/imageReviewSession";
import { SimilarProductImageDialog } from "@/components/SimilarProductImageDialog";
import {
  notifyCatalogProductsChanged,
  useCatalogHighlights,
  useCatalogProducts,
} from "@/components/useCatalogProducts";
import {
  applyLocalStock,
  createAdminProduct,
  deleteAdminProduct,
  editAdminProduct,
  saveAdminProductOrder,
  setAdminCatalogHighlight,
  useAdminMode,
  useFinishedOrders,
  useLocalStock,
} from "@/components/useAdminStock";
import {
  orderStatuses,
  orderStatusLabels,
  getOrderPriceList,
  type CustomerOrder,
  type OrderStatus,
} from "@/data/orders";
import {
  getProductPriceOptions,
  orderProductsByManualOrder,
  productFolders,
  type Product,
  type ProductFolderId,
  type ProductMeasureCode,
} from "@/data/products";
import type { CatalogHighlightTargetType } from "@/lib/catalogHighlights";
import {
  BsArchive,
  BsArrowsMove,
  BsArrowCounterclockwise,
  BsCheckLg,
  BsFolder2Open,
  BsStar,
  BsStarFill,
  BsPlusLg,
} from "react-icons/bs";

const allStockStates = "todos";
const allFolders = "todas";
const adminScrollPositionKey = "mava-admin-scroll-position";
const recentlyAddedProductCodeKey = "mava-recently-added-product-code";
const recentlyAddedDurationMs = 24 * 60 * 60 * 1000;
type AdminView = "stock" | "pedidos" | "catalogo" | "outlet";
type NewProductPriceMode = "base" | "blanco" | "arpillera" | "ambos";
type BulkStockTarget =
  | `folder:${ProductFolderId}`
  | `measure:${ProductMeasureCode}`;

const defaultNewProductMeasureCode: ProductMeasureCode = "XG";
const defaultNewProductPriceMode: NewProductPriceMode = "ambos";
const newProductMeasureOptions = productFolders.flatMap((folder) =>
  folder.measures.map((measure) => ({
    ...measure,
    folderLabel: folder.label,
  })),
);
const bulkStockFolderOptions = productFolders.map((folder) => ({
  id: `folder:${folder.id}` as BulkStockTarget,
  label: `${folder.label} (${folder.description})`,
}));
const bulkStockMeasureOptions = productFolders.flatMap((folder) =>
  folder.measures.map((measure) => ({
    id: `measure:${measure.code}` as BulkStockTarget,
    label: `${measure.label} - ${measure.size}`,
  })),
);
const defaultPricesByMeasureCode: Record<
  ProductMeasureCode,
  {
    arpillera: string;
    base: string;
    blanco: string;
  }
> = {
  DNG: {
    arpillera: "97",
    base: "89",
    blanco: "89",
  },
  SG: {
    arpillera: "320",
    base: "320",
    blanco: "320",
  },
  SGF: {
    arpillera: "250",
    base: "250",
    blanco: "250",
  },
  TC: {
    arpillera: "45",
    base: "45",
    blanco: "45",
  },
  TEXTURADO: {
    arpillera: "165",
    base: "165",
    blanco: "165",
  },
  XG: {
    arpillera: "145",
    base: "135",
    blanco: "135",
  },
  XGM: {
    arpillera: "145",
    base: "135",
    blanco: "135",
  },
};

function getProductPriceMode(product: Product): NewProductPriceMode {
  const optionIds = new Set(
    getProductPriceOptions(product).map((option) => option.id),
  );

  if (optionIds.has("base")) {
    return "base";
  }

  if (optionIds.has("blanco") && optionIds.has("arpillera")) {
    return "ambos";
  }

  if (optionIds.has("arpillera")) {
    return "arpillera";
  }

  return "blanco";
}

function getProductPriceDefault(
  product: Product,
  priceId: "arpillera" | "base" | "blanco",
) {
  const option = getProductPriceOptions(product).find(
    (item) => item.id === priceId,
  );

  return String(option?.amountInThousands ?? "");
}

function readRecentlyAddedProductCode() {
  const value = window.localStorage.getItem(recentlyAddedProductCodeKey);

  if (!value) {
    return "";
  }

  try {
    const parsed = JSON.parse(value) as {
      code?: unknown;
      expiresAt?: unknown;
    };
    const code = typeof parsed.code === "string" ? parsed.code : "";
    const expiresAt =
      typeof parsed.expiresAt === "number" ? parsed.expiresAt : 0;

    if (!code || expiresAt <= Date.now()) {
      window.localStorage.removeItem(recentlyAddedProductCodeKey);
      return "";
    }

    return code;
  } catch {
    window.localStorage.removeItem(recentlyAddedProductCodeKey);
    return "";
  }
}

function writeRecentlyAddedProductCode(code: string) {
  window.localStorage.setItem(
    recentlyAddedProductCodeKey,
    JSON.stringify({
      code,
      expiresAt: Date.now() + recentlyAddedDurationMs,
    }),
  );
}

export function AdminClient({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const focusedProductCode = pathname === "/admin/stock" ? searchParams.get("cuadro")?.trim().toUpperCase() ?? "" : "";
  const adminView: AdminView = pathname === "/admin/outlet" ? "outlet" : pathname === "/admin/pedidos" ? "pedidos" : pathname === "/admin/catalogo" ? "catalogo" : "stock";
  const { checkingAdmin, isAdmin, loginAdmin, logoutAdmin } = useAdminMode();
  const {
    deductOrderStock,
    deductedOrderIds,
    markProductsUnavailable,
    setProductStockQuantity,
    stockQuantities,
    stockLoading,
    stockError,
    setProductAvailability,
    unavailableProductIds,
  } = useLocalStock({ admin: isAdmin });
  const {
    deleteOrder,
    deletingOrderId,
    orders,
    ordersError,
    ordersLoading,
    updateOrderStatus,
    updatingOrderId,
  } = useFinishedOrders(isAdmin && adminView === "pedidos");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [stockState, setStockState] = useState(allStockStates);
  const [folder, setFolder] = useState(allFolders);
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatus, setOrderStatus] = useState("todos");
  const [actionError, setActionError] = useState("");
  const [stockSaving, setStockSaving] = useState(false);
  const [stockingOrderId, setStockingOrderId] = useState("");
  const [bulkStockTarget, setBulkStockTarget] =
    useState<BulkStockTarget>("measure:XGM");
  const [bulkStockAction, setBulkStockAction] = useState<"" | "all" | "target">(
    "",
  );
  const [pendingBulkStock, setPendingBulkStock] = useState<{
    productIds: string[];
    label: string;
    action: "all" | "target";
  } | null>(null);
  const [addProductOpen, setAddProductOpen] = useState(false);
  const [addingProduct, setAddingProduct] = useState(false);
  const [imageCheckMessage, setImageCheckMessage] = useState("");
  const imageCheckController = useRef<AbortController | null>(null);
  const [imageReview] = useState(createImageReviewSession);
  useEffect(() => () => imageReview.cancel(), [imageReview, addProductOpen, adminView, isAdmin]);
  const resolveImageComparison = useRef<((confirmed: boolean) => void) | null>(null);
  const [imageComparison, setImageComparison] = useState<{
    file: File;
    matches: Product[];
    failed: number;
  } | null>(null);
  useEffect(() => () => imageCheckController.current?.abort(), []);
  const [addProductMessage, setAddProductMessage] = useState("");
  const [deletingProductCode, setDeletingProductCode] = useState("");
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingProductCode, setEditingProductCode] = useState("");
  const [orderMode, setOrderMode] = useState(false);
  const [selectedOrderCodes, setSelectedOrderCodes] = useState<string[]>([]);
  const [draggedProducts, setDraggedProducts] = useState<Product[]>([]);
  const themes = useCatalogOrganization(isAdmin);
  const [orderingProducts, setOrderingProducts] = useState<Product[]>([]);
  const [productOrderHistory, setProductOrderHistory] = useState<Product[][]>([]);
  const initialOrderCodes = useRef<string[]>([]);
  const [productOrderDirty, setProductOrderDirty] = useState(false);
  const [savingProductOrder, setSavingProductOrder] = useState(false);
  const [highlightOverrides, setHighlightOverrides] = useState<
    Record<string, boolean>
  >({});
  const [updatingHighlightKey, setUpdatingHighlightKey] = useState("");
  const [deletedProductCodes, setDeletedProductCodes] = useState<Set<string>>(
    () => new Set(),
  );
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [productSortOrderOverrides, setProductSortOrderOverrides] = useState<
    Record<string, number>
  >({});
  const [recentlyAddedProductCode, setRecentlyAddedProductCode] = useState("");
  const adminScrollRestored = useRef(false);
  const [newProductMeasureCode, setNewProductMeasureCode] =
    useState<ProductMeasureCode>(defaultNewProductMeasureCode);
  const [newProductPriceMode, setNewProductPriceMode] =
    useState<NewProductPriceMode>(defaultNewProductPriceMode);
  const catalogProducts = useCatalogProducts(adminProducts);
  const catalogHighlights = useCatalogHighlights();
  const visibleCatalogProducts = catalogProducts
    .filter((product) => !deletedProductCodes.has(product.code))
    .map((product) => {
      const sortOrder = productSortOrderOverrides[product.code];

      return typeof sortOrder === "number"
        ? { ...product, sortOrder }
        : product;
    });
  const productsWithLocalStock = applyLocalStock(
    visibleCatalogProducts,
    unavailableProductIds,
  );
  const normalizedSearch = search.trim().toLowerCase();
  const availableCount = productsWithLocalStock.filter(
    (product) => product.available,
  ).length;
  const unavailableCount = productsWithLocalStock.length - availableCount;
  const filteredOrders = orders.filter((order) => {
    const query = orderSearch.trim().toLowerCase();
    return (orderStatus === "todos" || order.status === orderStatus) &&
      [order.id, order.customerName, order.businessName, order.whatsapp, ...order.items.map((item) => item.code)]
        .some((value) => value.toLowerCase().includes(query));
  });
  const selectedBulkStockProducts = productsWithLocalStock.filter((product) => {
    if (!product.available) {
      return false;
    }

    const [targetType, targetId] = bulkStockTarget.split(":");

    return targetType === "folder"
      ? product.folderId === targetId
      : product.measureCode === targetId;
  });
  const filteredProducts = orderProductsByManualOrder(
    productsWithLocalStock.filter((product) => {
      if (focusedProductCode) return product.code.toUpperCase() === focusedProductCode;
      const matchesSearch =
        normalizedSearch.length === 0 ||
        product.code.toLowerCase().includes(normalizedSearch) ||
        product.name.toLowerCase().includes(normalizedSearch) ||
        product.category.toLowerCase().includes(normalizedSearch) ||
        product.size.toLowerCase().includes(normalizedSearch);
      const matchesStockState =
        stockState === allStockStates ||
        (stockState === "stock" && product.available) ||
        (stockState === "sin-stock" && !product.available);
      const matchesFolder =
        folder === allFolders || product.folderId === folder;

      return matchesSearch && matchesStockState && matchesFolder;
    }),
  );
  const visibleAdminProducts = orderMode ? orderingProducts : filteredProducts;
  const visibleAdminProductSections = productFolders.flatMap((folderOption) =>
    folderOption.measures
      .map((measure) => ({
        folderLabel: folderOption.label,
        measure,
        products: visibleAdminProducts.filter(
          (product) => product.measureCode === measure.code,
        ),
      }))
      .filter((section) => section.products.length > 0),
  );
  const dragSensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 150,
        tolerance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  useEffect(() => {
    if (!isAdmin || adminScrollRestored.current) {
      return;
    }

    adminScrollRestored.current = true;

    let storedPosition = 0;

    try {
      storedPosition = Number(
        window.sessionStorage.getItem(`${adminScrollPositionKey}:${pathname}`),
      );
    } catch {
      return;
    }

    if (!Number.isFinite(storedPosition) || storedPosition <= 0) {
      return;
    }

    let attempts = 0;
    let timeoutId: number | undefined;

    function restoreScrollPosition() {
      const maximumScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );

      window.scrollTo(0, Math.min(storedPosition, maximumScroll));
      attempts += 1;

      if (maximumScroll < storedPosition && attempts < 10) {
        timeoutId = window.setTimeout(restoreScrollPosition, 100);
      }
    }

    const frameId = window.requestAnimationFrame(restoreScrollPosition);

    return () => {
      window.cancelAnimationFrame(frameId);

      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [isAdmin, pathname]);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let frameId: number | undefined;

    function saveScrollPosition() {
      frameId = undefined;

      try {
        window.sessionStorage.setItem(
          `${adminScrollPositionKey}:${pathname}`,
          String(window.scrollY),
        );
      } catch {
        // Storage can be unavailable in restrictive browser modes.
      }
    }

    function queueScrollPositionSave() {
      if (frameId === undefined) {
        frameId = window.requestAnimationFrame(saveScrollPosition);
      }
    }

    window.addEventListener("scroll", queueScrollPositionSave, {
      passive: true,
    });
    window.addEventListener("pagehide", saveScrollPosition);

    return () => {
      window.removeEventListener("scroll", queueScrollPositionSave);
      window.removeEventListener("pagehide", saveScrollPosition);

      if (frameId !== undefined) {
        window.cancelAnimationFrame(frameId);
      }

      saveScrollPosition();
    };
  }, [isAdmin, pathname]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setRecentlyAddedProductCode(readRecentlyAddedProductCode());
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    if (!productOrderDirty) {
      return;
    }

    function confirmOrderReload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", confirmOrderReload);

    return () => {
      window.removeEventListener("beforeunload", confirmOrderReload);
    };
  }, [productOrderDirty]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const loggedIn = await loginAdmin(password.trim());

    if (!loggedIn) {
      setError("Clave incorrecta");
      return;
    }

    setPassword("");
    setError("");
  }

  async function runStockAction(action: () => Promise<unknown>) {
    setActionError("");
    setStockSaving(true);

    try {
      await action();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo actualizar stock",
      );
    } finally {
      setStockSaving(false);
    }
  }

  function getHighlightKey(
    targetType: CatalogHighlightTargetType,
    targetId: string,
  ) {
    return `${targetType}:${targetId}`;
  }

  function isCatalogHighlightActive(
    targetType: CatalogHighlightTargetType,
    targetId: string,
  ) {
    const key = getHighlightKey(targetType, targetId);

    if (key in highlightOverrides) {
      return highlightOverrides[key];
    }

    if (targetType === "folder") {
      return catalogHighlights.folderIds.some(
        (folderId) => folderId === targetId,
      );
    }

    if (targetType === "measure") {
      return catalogHighlights.measureCodes.some(
        (measureCode) => measureCode === targetId.toUpperCase(),
      );
    }

    return catalogHighlights.productCodes.some(
      (productCode) => productCode === targetId.toUpperCase(),
    );
  }

  async function handleCatalogHighlightChange(
    targetType: CatalogHighlightTargetType,
    targetId: string,
  ) {
    const key = getHighlightKey(targetType, targetId);
    const highlighted = !isCatalogHighlightActive(targetType, targetId);

    setActionError("");
    setUpdatingHighlightKey(key);

    try {
      await setAdminCatalogHighlight({ highlighted, targetId, targetType });
      setHighlightOverrides((current) => ({
        ...current,
        [key]: highlighted,
      }));
      notifyCatalogProductsChanged();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar Lo mas vendido",
      );
    } finally {
      setUpdatingHighlightKey("");
    }
  }

  async function removeOrderFromStock(order: CustomerOrder) {
    const productIds = Array.from(
      new Set(order.items.map((item) => item.id).filter(Boolean)),
    );

    if (productIds.length === 0) {
      return;
    }

    setStockingOrderId(order.id);

    try {
      await runStockAction(() => deductOrderStock(order.id));
    } finally {
      setStockingOrderId("");
    }
  }

  function prepareImageReview(file: File | null) {
    imageReview.cancel();
    setImageCheckMessage("");
    if (!file) return;
    setImageCheckMessage("Buscando imagenes similares...");
    void imageReview.review(file, visibleCatalogProducts, (checked, total) => {
      setImageCheckMessage(`Revisando imagenes: ${checked} de ${total}`);
    }).then((result) => {
      if (!imageReview.isCurrent(file) || imageCheckController.current) return;
      setImageCheckMessage(result.failed
        ? "Revision incompleta. Se volvera a revisar al guardar."
        : `Revision lista: ${result.matches.length} coincidencias.`);
    }).catch((error: unknown) => {
      if (!imageReview.isCurrent(file) || imageCheckController.current) return;
      setImageCheckMessage(error instanceof Error ? error.message : "No se pudo completar la revision.");
    });
  }

  async function handleAddProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (imageCheckController.current) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const controller = new AbortController();
    imageCheckController.current = controller;
    const cancelReview = () => imageReview.cancel();
    controller.signal.addEventListener("abort", cancelReview, { once: true });

    setActionError("");
    setAddProductMessage("");
    setAddingProduct(true);

    try {
      const imageInput = form.elements.namedItem("image");
      const file = imageInput instanceof HTMLInputElement ? imageInput.files?.[0] : formData.get("image");
      if (!(file instanceof File) || !file.size) {
        throw new Error("Selecciona una imagen para agregar el item.");
      }
      setImageCheckMessage("Buscando imagenes similares...");
      const { matches, failed } = await imageReview.review(
        file,
        visibleCatalogProducts,
        (checked, total) => setImageCheckMessage(`Revisando imagenes: ${checked} de ${total}`),
      );
      if (!form.isConnected || controller.signal.aborted) return;
      if (matches.length || failed || !visibleCatalogProducts.length) {
        const productsByCode = new Map(visibleCatalogProducts.map((product) => [product.code, product]));
        const confirmed = await new Promise<boolean>((resolve) => {
          const finish = (accepted: boolean) => {
            controller.signal.removeEventListener("abort", abort);
            resolveImageComparison.current = null;
            setImageComparison(null);
            resolve(accepted);
          };
          const abort = () => finish(false);
          controller.signal.addEventListener("abort", abort, { once: true });
          resolveImageComparison.current = finish;
          setImageComparison({
            file,
            failed,
            matches: matches.flatMap((match) => {
              const product = productsByCode.get(match.code);
              return product ? [product] : [];
            }),
          });
        });
        if (!confirmed || controller.signal.aborted || !form.isConnected) return;
      }
      setImageCheckMessage("Subiendo imagen...");
      const response = await createAdminProduct(formData);
      const addedProduct = response.product;
      const code = addedProduct?.code ?? "nuevo item";

      form.reset();
      setNewProductMeasureCode(defaultNewProductMeasureCode);
      setNewProductPriceMode(defaultNewProductPriceMode);
      if (addedProduct) {
        setDeletedProductCodes((current) => {
          const next = new Set(current);
          next.delete(addedProduct.code);

          return next;
        });
        setAdminProducts((current) => [
          ...current.filter((product) => product.code !== addedProduct.code),
          addedProduct,
        ]);
        notifyCatalogProductsChanged();
      }
      writeRecentlyAddedProductCode(code);
      setRecentlyAddedProductCode(code);
      setAddProductMessage(`Se agrego ${code}.`);
      setAddProductOpen(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      setActionError(
        error instanceof Error ? error.message : "No se pudo agregar el item",
      );
    } finally {
      controller.signal.removeEventListener("abort", cancelReview);
      imageCheckController.current = null;
      setImageCheckMessage("");
      setAddingProduct(false);
    }
  }

  async function handleDeleteProduct(product: Product) {
    const confirmed = window.confirm(
      `Vas a borrar ${product.code} del catalogo y del storage. Esta accion no se puede deshacer. Queres continuar?`,
    );

    if (!confirmed) {
      return;
    }

    setActionError("");
    setDeletingProductCode(product.code);

    try {
      await deleteAdminProduct(product.code);
      if (product.code === recentlyAddedProductCode) {
        window.localStorage.removeItem(recentlyAddedProductCodeKey);
        setRecentlyAddedProductCode("");
      }
      setAdminProducts((current) =>
        current.filter((item) => item.code !== product.code),
      );
      setDeletedProductCodes((current) => {
        const next = new Set(current);
        next.add(product.code);

        return next;
      });
      notifyCatalogProductsChanged();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo borrar el item",
      );
    } finally {
      setDeletingProductCode("");
    }
  }

  async function handleEditProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;

    setActionError("");
    setAddProductMessage("");
    setEditingProductCode(editingProduct?.code ?? "");

    try {
      const response = await editAdminProduct(new FormData(form));
      const updatedProduct = response.product;
      const previousCode = response.previousCode ?? editingProduct?.code;

      if (!updatedProduct) {
        throw new Error("No se pudo editar el item");
      }

      setDeletedProductCodes((current) => {
        const next = new Set(current);
        next.delete(updatedProduct.code);

        if (previousCode && previousCode !== updatedProduct.code) {
          next.add(previousCode);
        }

        return next;
      });
      setAdminProducts((current) => [
        ...current.filter(
          (product) =>
            product.code !== updatedProduct.code &&
            product.code !== previousCode,
        ),
        updatedProduct,
      ]);

      if (previousCode && previousCode === recentlyAddedProductCode) {
        writeRecentlyAddedProductCode(updatedProduct.code);
        setRecentlyAddedProductCode(updatedProduct.code);
      }

      notifyCatalogProductsChanged();
      setAddProductMessage(`Se edito ${updatedProduct.code}.`);
      setEditingProduct(null);
      form.reset();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo editar el item",
      );
    } finally {
      setEditingProductCode("");
    }
  }

  function startProductOrderMode() {
    const measureCodes = new Set(
      filteredProducts.map((product) => product.measureCode),
    );
    const completeMeasureProducts = orderProductsByManualOrder(
      productsWithLocalStock.filter((product) =>
        measureCodes.has(product.measureCode),
      ),
    );

    setOrderingProducts(completeMeasureProducts);
    setProductOrderHistory([]);
    initialOrderCodes.current = completeMeasureProducts.map((product) => product.code);
    setSelectedOrderCodes([]);
    themes.reload();
    setProductOrderDirty(false);
    setOrderMode(true);
    setActionError("");
    setAddProductMessage("");
  }

  async function markProductGroupUnavailable(
    productsToUpdate: Product[],
    label: string,
    action: "all" | "target",
  ) {
    if (stockLoading || stockSaving || stockError || bulkStockAction || orderMode) {
      return;
    }

    const productIds = Array.from(
      new Set(
        productsToUpdate
          .filter((product) => product.available)
          .map((product) => product.id),
      ),
    );

    if (productIds.length === 0) {
      setAddProductMessage(`${label} ya esta completamente sin stock.`);
      return;
    }

    setPendingBulkStock({ productIds, label, action });
  }

  async function confirmBulkStock() {
    if (!pendingBulkStock || !isAdmin || stockLoading || stockSaving || stockError || bulkStockAction || orderMode) {
      throw new Error("Espera a que termine de cargar el stock e intenta nuevamente.");
    }
    const { productIds, label, action } = pendingBulkStock;
    setActionError("");
    setAddProductMessage("");
    setBulkStockAction(action);

    try {
      await markProductsUnavailable(productIds);
      setAddProductMessage(
        `Se sacaron de stock ${productIds.length} cuadros de ${label}.`,
      );
      setPendingBulkStock(null);
    } finally {
      setBulkStockAction("");
    }
  }

  function handleMarkBulkTargetUnavailable() {
    const option = [...bulkStockFolderOptions, ...bulkStockMeasureOptions].find(
      (item) => item.id === bulkStockTarget,
    );

    void markProductGroupUnavailable(
      selectedBulkStockProducts,
      option?.label ?? "la seleccion",
      "target",
    );
  }

  function handleMarkAllUnavailable() {
    void markProductGroupUnavailable(
      productsWithLocalStock,
      "todo el catalogo",
      "all",
    );
  }

  function cancelProductOrderMode() {
    if (savingProductOrder || themes.saving) return;
    if (
      productOrderDirty &&
      !window.confirm(
        "Hay cambios de orden sin guardar. Queres descartarlos?",
      )
    ) {
      return;
    }

    setProductOrderDirty(false);
    setOrderMode(false);
    setOrderingProducts([]);
    setSelectedOrderCodes([]);
    setProductOrderHistory([]);
  }

  function applyProductOrder(next: Product[]) {
    if (savingProductOrder || next.every((product, index) => product.code === orderingProducts[index]?.code)) return;
    setProductOrderHistory((history) => [...history, orderingProducts]);
    setOrderingProducts(next);
    setProductOrderDirty(next.some((product, index) => product.code !== initialOrderCodes.current[index]));
  }

  function undoProductOrder() {
    const previous = productOrderHistory.at(-1);
    if (!previous || savingProductOrder || draggedProducts.length > 0) return;
    setOrderingProducts(previous);
    setProductOrderHistory((history) => history.slice(0, -1));
    setProductOrderDirty(previous.some((product, index) => product.code !== initialOrderCodes.current[index]));
  }

  function moveSelectedGroup(measure: ProductMeasureCode, position: number) {
    if (savingProductOrder) return;
    applyProductOrder(moveProductBlock(orderingProducts, measure, selectedOrderCodes, position));
  }

  function handleProductDragEnd(event: DragEndEvent) {
    setDraggedProducts([]);
    if (savingProductOrder) return;
    const { active, over } = event;
    const activeCode = String(active.id);
    const overCode = over ? String(over.id) : "";

    if (!overCode || activeCode === overCode) {
      return;
    }

    const activeProduct = orderingProducts.find(
      (product) => product.code === activeCode,
    );
    const overProduct = orderingProducts.find(
      (product) => product.code === overCode,
    );

    if (
      !activeProduct ||
      !overProduct ||
      activeProduct.measureCode !== overProduct.measureCode
    ) {
      return;
    }

    const oldIndex = orderingProducts.findIndex(
      (product) => product.code === activeCode,
    );
    const newIndex = orderingProducts.findIndex(
      (product) => product.code === overCode,
    );

    if (oldIndex < 0 || newIndex < 0) {
      return;
    }

    if (selectedOrderCodes.includes(activeCode)) {
      if (selectedOrderCodes.includes(overCode)) return;
      const remaining = orderingProducts.filter((product) => product.measureCode === activeProduct.measureCode && !selectedOrderCodes.includes(product.code));
      moveSelectedGroup(activeProduct.measureCode, remaining.findIndex((product) => product.code === overCode) + 1);
      return;
    }

    applyProductOrder(arrayMove(orderingProducts, oldIndex, newIndex));
  }

  async function handleSaveProductOrder() {
    setActionError("");
    setSavingProductOrder(true);

    try {
      const sortOrderByCode = new Map(
        orderingProducts.map((product, sortOrder) => [
          product.code,
          sortOrder,
        ]),
      );

      await saveAdminProductOrder(orderingProducts.map((product) => product.code));
      setProductSortOrderOverrides((current) => {
        const next = { ...current };

        sortOrderByCode.forEach((sortOrder, code) => {
          next[code] = sortOrder;
        });

        return next;
      });
      notifyCatalogProductsChanged();
      setAddProductMessage("Se guardo el orden del catalogo.");
      setProductOrderDirty(false);
      setOrderMode(false);
      setOrderingProducts([]);
      setProductOrderHistory([]);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "No se pudo guardar el orden",
      );
    } finally {
      setSavingProductOrder(false);
    }
  }

  function scrollAdminToTop() {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  function scrollAdminToBottom() {
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "smooth",
    });
  }

  return (
    <main className={`admin-dashboard ${isAdmin ? "admin-dashboard-layout" : "py-6"}`}>
      {imageComparison ? (
        <SimilarProductImageDialog
          file={imageComparison.file}
          matches={applyLocalStock(imageComparison.matches, unavailableProductIds)}
          stockStatus={stockError ? "error" : stockLoading ? "loading" : "ready"}
          failed={imageComparison.failed}
          onCancel={() => resolveImageComparison.current?.(false)}
          onConfirm={() => resolveImageComparison.current?.(true)}
        />
      ) : null}
      {isAdmin && pendingBulkStock ? (
        <BulkStockConfirmDialog
          count={pendingBulkStock.productIds.length}
          label={pendingBulkStock.label}
          onCancel={() => setPendingBulkStock(null)}
          onConfirm={confirmBulkStock}
        />
      ) : null}
      {isAdmin ? <AdminNavigation active={adminView} orderDirty={productOrderDirty} onLogout={() => {
        if (productOrderDirty && !window.confirm("Hay cambios de orden sin guardar. Queres cerrar sesion?")) return;
        logoutAdmin();
      }} /> : null}
      <section className={isAdmin ? "admin-content" : "admin-login"}>
        {!isAdmin ? <><Image src="/mava-logo.png" alt="MAVA Cuadros" width={861} height={610} className="admin-logo" priority /><h1>Acceso admin</h1></> : null}
        {checkingAdmin ? (
          <AdminLoadingState />
        ) : isAdmin ? (
          <div className="space-y-5">
            <header className="admin-page-heading">
              <div><p className="admin-eyebrow">MAVA / Administracion</p>
                <h1>{adminView === "stock" ? "Inventario" : adminView === "pedidos" ? "Pedidos" : adminView === "outlet" ? "Outlet" : "Catalogo"}</h1>
              </div>
              {adminView === "stock" ? <button type="button" className="admin-button admin-button-primary"
                disabled={orderMode || addingProduct} onClick={() => setAddProductOpen(true)}><BsPlusLg /> Nuevo cuadro</button> : null}
              {adminView === "catalogo" ? <Link href="/" target="_blank" className="admin-button">Ver catalogo publico</Link> : null}
              {adminView === "outlet" ? <Link href="/outlet" target="_blank" rel="noopener noreferrer" className="admin-button">Ver Outlet</Link> : null}
            </header>

            {actionError ? (
              <div className="border border-red-200 bg-red-50 p-3">
                <p className="text-sm font-semibold text-red-700">
                  {actionError}
                </p>
              </div>
            ) : null}

            {addProductMessage ? (
              <div
                className="flex flex-col gap-3 border border-[#7E5E35]/30 bg-[#7E5E35]/10 p-3 sm:flex-row sm:items-center sm:justify-between"
                role="status"
                aria-live="polite"
              >
                <p className="text-sm font-semibold text-[#5F4627]">
                  {addProductMessage}
                </p>
                <button
                  type="button"
                  onClick={() => setAddProductMessage("")}
                  className="h-9 border border-[#7E5E35]/30 bg-white px-3 text-xs font-semibold text-[#5F4627] transition hover:border-[#7E5E35]"
                >
                  Cerrar
                </button>
              </div>
            ) : null}

            {stockError && adminView === "stock" ? <p role="alert" className="admin-notice admin-notice-error">{stockError}</p> : null}
            {adminView === "stock" ? <div className="admin-summary">
              <SummaryBox label="Cuadros" value={productsWithLocalStock.length} />
              <SummaryBox label="En stock" value={availableCount} />
              <SummaryBox label="Sin stock" value={unavailableCount} />
              <SummaryBox label="Unidades" value={productsWithLocalStock.reduce((total, product) => total + (stockQuantities[product.id] ?? (product.available ? 1 : 0)), 0)} />
            </div> : null}
            <div className="admin-route-slot">{children}</div>
            <div className="admin-view space-y-5">

            {adminView === "stock" ? (
              <>
                <AddProductPanel
                  adding={addingProduct}
                  comparing={imageComparison !== null}
                  onCancelImageCheck={addingProduct && imageCheckMessage && imageCheckMessage !== "Subiendo imagen..."
                    ? () => imageCheckController.current?.abort()
                    : undefined}
                  message={imageCheckMessage || actionError || addProductMessage}
                  measureCode={newProductMeasureCode}
                  onMeasureCodeChange={setNewProductMeasureCode}
                  onOpenChange={setAddProductOpen}
                  onPriceModeChange={setNewProductPriceMode}
                  onSubmit={handleAddProduct}
                  onImageChange={prepareImageReview}
                  open={addProductOpen}
                  priceMode={newProductPriceMode}
                />

                {editingProduct ? (
                  <EditProductPanel
                    key={editingProduct.code}
                    editing={editingProductCode === editingProduct.code}
                    onClose={() => setEditingProduct(null)}
                    onSubmit={handleEditProduct}
                    product={editingProduct}
                  />
                ) : null}

                <details className="admin-bulk">
                  <summary>Acciones masivas de stock</summary>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)_auto] lg:items-end">
                    <div>
                      <p className="text-sm font-semibold text-red-950">
                        Stock masivo
                      </p>
                    </div>

                    <label className="space-y-1.5 text-xs font-semibold text-red-950">
                      Carpeta o medida
                      <select
                        value={bulkStockTarget}
                        onChange={(event) =>
                          setBulkStockTarget(
                            event.target.value as BulkStockTarget,
                          )
                        }
                        disabled={stockLoading || stockSaving || Boolean(stockError) || bulkStockAction !== "" || orderMode}
                        className="h-10 w-full border border-red-200 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-red-600 disabled:cursor-not-allowed disabled:bg-neutral-100"
                      >
                        <optgroup label="Carpetas">
                          {bulkStockFolderOptions.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Medidas">
                          {bulkStockMeasureOptions.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </label>

                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      <button
                        type="button"
                        onClick={handleMarkBulkTargetUnavailable}
                        disabled={
                          stockLoading || stockSaving || Boolean(stockError) ||
                          bulkStockAction !== "" ||
                          orderMode ||
                          selectedBulkStockProducts.length === 0
                        }
                        className="inline-flex h-10 items-center justify-center gap-2 border border-red-700 bg-white px-3 text-xs font-semibold text-red-800 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:text-neutral-400"
                      >
                        <BsFolder2Open className="text-base" />
                        {bulkStockAction === "target"
                          ? "Actualizando..."
                          : `Sacar seleccion (${selectedBulkStockProducts.length})`}
                      </button>
                      <button
                        type="button"
                        onClick={handleMarkAllUnavailable}
                        disabled={
                          stockLoading || stockSaving || Boolean(stockError) ||
                          bulkStockAction !== "" ||
                          orderMode ||
                          availableCount === 0
                        }
                        className="inline-flex h-10 items-center justify-center gap-2 bg-red-700 px-3 text-xs font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
                      >
                        <BsArchive className="text-base" />
                        {bulkStockAction === "all"
                          ? "Actualizando..."
                          : `Sacar todo (${availableCount})`}
                      </button>
                    </div>
                  </div>
                </details>

                {focusedProductCode ? <div className="admin-notice" role="status">
                  <span>Cuadro {focusedProductCode}</span>
                  <Link href="/admin/stock" className="font-semibold underline">Ver todo el stock</Link>
                </div> : null}
                <div className="admin-tools">
                  <label className="admin-field admin-field-search">Buscar cuadro
                    <input value={focusedProductCode || search} disabled={orderMode || Boolean(focusedProductCode)} onChange={(event) => setSearch(event.target.value)}
                      placeholder="Codigo, nombre o medida" />
                  </label>
                  <div className="admin-segmented" role="group" aria-label="Filtrar por stock">
                    {[[allStockStates, "Todos"], ["stock", "En stock"], ["sin-stock", "Sin stock"]].map(([id, label]) =>
                      <button key={id} type="button" disabled={orderMode || Boolean(focusedProductCode)} aria-pressed={stockState === id} onClick={() => setStockState(id)}>{label}</button>)}
                  </div>
                </div>

                <div className="admin-folder-grid" role="group" aria-label="Carpetas de stock">
                  <button type="button" className="admin-folder-button admin-folder-all" aria-label="Todas las carpetas"
                    aria-pressed={folder === allFolders} disabled={orderMode || Boolean(focusedProductCode)} onClick={() => setFolder(allFolders)}>
                    <span className="admin-folder-title"><BsArchive aria-hidden="true" />Todas las carpetas</span>
                    <span className="admin-folder-measures">Todo el catalogo</span>
                    <span className="admin-folder-count">{productsWithLocalStock.length} cuadros</span>
                  </button>
                  {productFolders.map((item) => (
                    <button key={item.id} type="button" className="admin-folder-button" aria-label={item.label}
                      aria-pressed={folder === item.id} disabled={orderMode || Boolean(focusedProductCode)} onClick={() => setFolder(item.id)}>
                      <span className="admin-folder-title"><BsFolder2Open aria-hidden="true" />{item.label}</span>
                      <span className="admin-folder-measures">{item.measures.map((measure) => measure.label).join(" / ")}</span>
                      <span className="admin-folder-count">{productsWithLocalStock.filter((product) => product.folderId === item.id).length} cuadros</span>
                    </button>
                  ))}
                </div>

                <div
                  role="region"
                  aria-label="Organizacion del catalogo"
                  className={`flex flex-col gap-3 border border-neutral-200 bg-neutral-50 p-3 sm:flex-row sm:items-center sm:justify-between ${orderMode ? "sticky top-0 z-40 shadow-md" : ""}`}
                >
                  <div>
                    <p className="text-sm font-semibold text-neutral-950">
                      Organizacion del catalogo
                    </p>
                    <p className="mt-1 text-xs leading-5 text-neutral-500">
                      {productOrderDirty ? "Orden pendiente de guardar" : "Orden y tematicas por medida"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {orderMode ? (
                      <>
                        <button
                          type="button"
                          onClick={undoProductOrder}
                          disabled={productOrderHistory.length === 0 || savingProductOrder || draggedProducts.length > 0}
                          title="Deshacer el ultimo movimiento"
                          className="inline-flex h-10 items-center gap-2 border border-[#7E5E35] bg-white px-4 text-sm font-semibold text-[#5F4627] transition hover:bg-[#7E5E35]/10 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <BsArrowCounterclockwise /> Deshacer
                        </button>
                        <button
                          type="button"
                          onClick={cancelProductOrderMode}
                          disabled={savingProductOrder || themes.saving}
                          className="h-10 border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-700 transition hover:border-neutral-950 disabled:cursor-not-allowed disabled:text-neutral-300"
                        >
                          {productOrderDirty ? "Descartar orden" : "Cerrar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleSaveProductOrder();
                          }}
                          disabled={savingProductOrder || themes.saving}
                          className="h-10 bg-neutral-950 px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
                        >
                          {savingProductOrder ? "Guardando..." : "Guardar orden"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={startProductOrderMode}
                        disabled={filteredProducts.length === 0 || Boolean(focusedProductCode)}
                        className="h-10 border border-neutral-950 bg-white px-4 text-sm font-semibold text-neutral-950 transition hover:bg-neutral-950 hover:text-white disabled:cursor-not-allowed disabled:border-neutral-300 disabled:text-neutral-300"
                      >
                        Organizar cuadros
                      </button>
                    )}
                  </div>
                </div>

                {themes.loading ? <p role="status" className="py-3 text-sm">Cargando tematicas...</p> : null}
                {themes.error ? <div role="alert" className="flex flex-wrap items-center gap-3 border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                  <span>{themes.error}</span><button type="button" className="underline" disabled={themes.saving} onClick={themes.reload}>Recargar tematicas</button>
                </div> : null}
                {orderMode ? (
                  <DndContext
                    sensors={dragSensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleProductDragEnd}
                    onDragStart={({ active }) => {
                      const product = orderingProducts.find((item) => item.code === String(active.id));
                      if (!product) return;
                      setDraggedProducts(selectedOrderCodes.includes(product.code)
                        ? orderingProducts.filter((item) => item.measureCode === product.measureCode && selectedOrderCodes.includes(item.code))
                        : [product]);
                    }}
                    onDragCancel={() => setDraggedProducts([])}
                  >
                    <div className="grid gap-8">
                      {visibleAdminProductSections.map((section) => (
                        <section key={section.measure.code}>
                          <AdminMeasureHeader
                            count={section.products.length}
                            folderLabel={section.folderLabel}
                            label={section.measure.label}
                            size={section.measure.size}
                          />
                          <AdminThemeControls
                            products={section.products}
                            selectedCodes={selectedOrderCodes.filter((code) => section.products.some((product) => product.code === code))}
                            onSelect={(codes) => setSelectedOrderCodes((current) => [
                              ...current.filter((code) => !section.products.some((product) => product.code === code)), ...codes,
                            ])}
                            onMove={(position) => moveSelectedGroup(section.measure.code, position)}
                            data={themes.organization[section.measure.code] ?? emptyMeasureOrganization}
                            onSave={(next) => themes.save(section.measure.code, next)}
                            disabled={themes.loading || themes.saving || savingProductOrder}
                          />
                          <SortableContext
                            items={section.products.map(
                              (product) => product.code,
                            )}
                            strategy={rectSortingStrategy}
                          >
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                              {section.products.map((product) => (
                                <SortableAdminProductCard
                                  key={product.id}
                                  product={product}
                                  selected={selectedOrderCodes.includes(product.code)}
                                  inDraggedGroup={draggedProducts.some((item) => item.code === product.code)}
                                  onSelect={() => setSelectedOrderCodes((current) => current.includes(product.code)
                                    ? current.filter((code) => code !== product.code) : [...current, product.code])}
                                  organizationDisabled={savingProductOrder || themes.saving}
                                  themeName={themes.organization[product.measureCode]?.themes.find((theme) => theme.id === themes.organization[product.measureCode]?.assignments[product.code])?.name}
                                  stockQuantity={stockQuantities[product.id] ?? (product.available ? 1 : 0)}
                                  stockDisabled={stockLoading || stockSaving || Boolean(stockError) || bulkStockAction !== ""}
                                  onStockQuantityChange={(quantity) => runStockAction(() => setProductStockQuantity(product.id, quantity))}
                                  deleting={
                                    deletingProductCode === product.code
                                  }
                                  recentlyAdded={
                                    product.code === recentlyAddedProductCode
                                  }
                                  bestSeller={isCatalogHighlightActive(
                                    "product",
                                    product.code,
                                  )}
                                  highlighting={
                                    updatingHighlightKey ===
                                    getHighlightKey("product", product.code)
                                  }
                                  onBestSellerChange={() =>
                                    handleCatalogHighlightChange(
                                      "product",
                                      product.code,
                                    )
                                  }
                                  onAvailabilityChange={(available) =>
                                    runStockAction(() =>
                                      setProductAvailability(
                                        product.id,
                                        available,
                                      ),
                                    )
                                  }
                                  onDelete={() =>
                                    handleDeleteProduct(product)
                                  }
                                  onEdit={
                                    product.dynamic
                                      ? () => setEditingProduct(product)
                                      : undefined
                                  }
                                />
                              ))}
                            </div>
                          </SortableContext>
                        </section>
                      ))}
                    </div>
                    <DragOverlay dropAnimation={null}>
                      {draggedProducts.length > 0 ? (
                        <div data-dragged-product-group className="pointer-events-none relative w-full max-w-52 pt-3 pr-3">
                          {draggedProducts.length > 2 ? <div className="absolute inset-0 bottom-5 left-5 rounded border-2 border-[#7E5E35] bg-[#ded2c2]" /> : null}
                          {draggedProducts.length > 1 ? <div className="absolute inset-0 top-1 right-1 bottom-2 left-2 rounded border-2 border-[#7E5E35] bg-[#eee7dc]" /> : null}
                          <div className="relative rounded border-2 border-[#7E5E35] bg-white p-2 shadow-xl">
                            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#5F4627]"><BsArrowsMove />{draggedProducts.length} {draggedProducts.length === 1 ? "cuadro" : "cuadros"}</div>
                            <div className="grid grid-cols-2 gap-1">
                              {draggedProducts.slice(0, 4).map((product) => (
                                <div key={product.code} className="min-w-0"><FramePreview product={product} /></div>
                              ))}
                            </div>
                            {draggedProducts.length > 4 ? <p className="mt-1 text-center text-sm">+{draggedProducts.length - 4}</p> : null}
                          </div>
                        </div>
                      ) : null}
                    </DragOverlay>
                  </DndContext>
                ) : (
                  <div className="grid gap-8">
                    {visibleAdminProductSections.map((section) => (
                      <section key={section.measure.code}>
                        <AdminMeasureHeader
                          count={section.products.length}
                          folderLabel={section.folderLabel}
                          label={section.measure.label}
                          size={section.measure.size}
                        />
                        {groupProductsByTheme(section.products, themes.organization[section.measure.code]).map((group) => (
                          <section key={group.id} className="admin-theme-section" aria-label={`${section.measure.label}: ${group.name}`}>
                            {!themes.loading && !themes.error ? <div className="admin-theme-divider">
                              <h3>{group.name}</h3><span>{group.products.length} cuadros</span>
                            </div> : null}
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                          {group.products.map((product) => (
                            <AdminProductCard
                              key={product.id}
                              product={product}
                              stockQuantity={stockQuantities[product.id] ?? (product.available ? 1 : 0)}
                              stockDisabled={stockLoading || stockSaving || Boolean(stockError) || bulkStockAction !== ""}
                              onStockQuantityChange={(quantity) => runStockAction(() => setProductStockQuantity(product.id, quantity))}
                              deleting={deletingProductCode === product.code}
                              recentlyAdded={
                                product.code === recentlyAddedProductCode
                              }
                              bestSeller={isCatalogHighlightActive(
                                "product",
                                product.code,
                              )}
                              highlighting={
                                updatingHighlightKey ===
                                getHighlightKey("product", product.code)
                              }
                              onBestSellerChange={() =>
                                handleCatalogHighlightChange(
                                  "product",
                                  product.code,
                                )
                              }
                              onAvailabilityChange={(available) =>
                                runStockAction(() =>
                                  setProductAvailability(
                                    product.id,
                                    available,
                                  ),
                                )
                              }
                              onDelete={() => handleDeleteProduct(product)}
                              onEdit={
                                product.dynamic
                                  ? () => setEditingProduct(product)
                                  : undefined
                              }
                            />
                          ))}
                            </div>
                          </section>
                        ))}
                      </section>
                    ))}
                  </div>
                )}

                {visibleAdminProducts.length === 0 ? (
                  <div className="border border-dashed border-neutral-300 px-6 py-10 text-center">
                    <p className="text-sm font-medium text-neutral-500">
                      {focusedProductCode ? "Este cuadro ya no figura en el catalogo." : "No hay cuadros con esos filtros."}
                    </p>
                  </div>
                ) : null}
              </>
            ) : adminView === "outlet" ? <OutletGallery admin /> : adminView === "catalogo" ? (
              <section>
                <div className="admin-catalog-heading"><h2>Lo mas vendido</h2><BsStar className="text-[#76583b]" aria-hidden="true" /></div>
                {productFolders.map((item) => (
                  <div key={item.id} className="admin-highlight-row">
                    <div><h3>{item.label}</h3>
                      <label className="admin-check"><input type="checkbox"
                        checked={isCatalogHighlightActive("folder", item.id)}
                        disabled={updatingHighlightKey !== ""}
                        onChange={() => void handleCatalogHighlightChange("folder", item.id)} />Destacar carpeta</label>
                    </div>
                    <div className="admin-highlight-measures">
                      {item.measures.map((measure) => <label key={measure.code} className="admin-check"><input type="checkbox"
                        checked={isCatalogHighlightActive("measure", measure.code)}
                        disabled={updatingHighlightKey !== ""}
                        onChange={() => void handleCatalogHighlightChange("measure", measure.code)} />
                        <span>{measure.label} <small>{measure.size}</small></span>
                      </label>)}
                    </div>
                  </div>
                ))}
              </section>
            ) : (
              <section className="space-y-5">
                <div className="admin-tools">
                  <label className="admin-field admin-field-search">Buscar pedido
                    <input value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Cliente, empresa, telefono o codigo" />
                  </label>
                  <label className="admin-field">Estado
                    <select aria-label="Estado" value={orderStatus} onChange={(event) => setOrderStatus(event.target.value)}>
                      <option value="todos">Todos los estados</option>
                      {orderStatuses.map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
                    </select>
                  </label>
                  <span className="pb-3 text-sm text-neutral-500">{filteredOrders.length} pedidos</span>
                </div>

                {ordersError ? (
                  <div className="mb-3 border border-red-200 bg-red-50 p-3">
                    <p className="text-sm font-semibold text-red-700">
                      {ordersError}
                    </p>
                  </div>
                ) : null}

                {ordersLoading ? <div className="admin-section-loading" role="status"><span className="admin-spinner" aria-hidden="true" />Cargando pedidos...</div> : filteredOrders.length > 0 ? (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {filteredOrders.map((order) => (
                      <AdminOrderCard
                        key={order.id}
                        order={order}
                        stockDeducted={deductedOrderIds.includes(order.id)}
                        deleting={deletingOrderId === order.id}
                        removingFromStock={stockingOrderId === order.id || stockSaving || stockLoading || Boolean(stockError)}
                        updating={updatingOrderId === order.id}
                        onDelete={() => deleteOrder(order.id)}
                        onRemoveFromStock={() => removeOrderFromStock(order)}
                        onStatusChange={(status) =>
                          updateOrderStatus(order.id, status)
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="border border-dashed border-neutral-300 px-6 py-8 text-center">
                    <p className="text-sm font-medium text-neutral-500">
                      {orders.length ? "No hay pedidos con esos filtros." : "Todavia no hay pedidos recibidos."}
                    </p>
                  </div>
                )}
              </section>
            )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <label className="block space-y-2 text-sm font-semibold text-neutral-700">
              Clave
              <input
                type="password"
                inputMode="numeric"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError("");
                }}
                className="h-12 w-full border border-neutral-300 px-3 text-base text-neutral-950 outline-none transition focus:border-neutral-950"
                autoFocus
              />
            </label>

            {error ? (
              <p className="text-sm font-medium text-red-600">{error}</p>
            ) : null}

            <button
              type="submit"
              className="h-11 w-full bg-neutral-950 px-4 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              Activar admin
            </button>
          </form>
        )}
      </section>

      {isAdmin ? (
        <div className="fixed bottom-5 right-4 z-70 grid gap-2 sm:bottom-6 sm:right-6">
          <button
            type="button"
            onClick={scrollAdminToTop}
            aria-label="Subir al inicio"
            title="Subir al inicio"
            className="flex h-11 w-11 items-center justify-center border border-neutral-950 bg-white text-xl font-semibold leading-none text-neutral-950 shadow-[0_10px_28px_rgba(0,0,0,0.18)] transition hover:bg-neutral-950 hover:text-white active:translate-y-0.5"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={scrollAdminToBottom}
            aria-label="Bajar al final"
            title="Bajar al final"
            className="flex h-11 w-11 items-center justify-center border border-neutral-950 bg-white text-xl font-semibold leading-none text-neutral-950 shadow-[0_10px_28px_rgba(0,0,0,0.18)] transition hover:bg-neutral-950 hover:text-white active:translate-y-0.5"
          >
            ↓
          </button>
        </div>
      ) : null}
    </main>
  );
}

type AddProductPanelProps = {
  onImageChange: (file: File | null) => void;
  adding: boolean;
  comparing: boolean;
  onCancelImageCheck?: () => void;
  measureCode: ProductMeasureCode;
  message: string;
  onMeasureCodeChange: (measureCode: ProductMeasureCode) => void;
  onOpenChange: (open: boolean) => void;
  onPriceModeChange: (priceMode: NewProductPriceMode) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  open: boolean;
  priceMode: NewProductPriceMode;
};

function AddProductPanel({
  onImageChange,
  adding,
  comparing,
  onCancelImageCheck,
  measureCode,
  message,
  onMeasureCodeChange,
  onOpenChange,
  onPriceModeChange,
  onSubmit,
  open,
  priceMode,
}: AddProductPanelProps) {
  const defaultPrices = defaultPricesByMeasureCode[measureCode];

  return (
    <>

      {open ? (
        <div
          className="admin-modal-overlay fixed inset-0 z-80 flex items-center justify-center bg-neutral-950/55 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-product-title"
        >
          <form
            onSubmit={onSubmit}
            data-covered={comparing || undefined}
            className="admin-modal-panel max-h-[calc(100vh-3rem)] w-full max-w-3xl overflow-y-auto border border-neutral-200 bg-white p-4 shadow-[0_24px_80px_rgba(0,0,0,0.28)] sm:p-5"
          >
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-neutral-200 pb-3">
              <div>
                <p className="text-xs font-semibold uppercase text-[#7E5E35]">
                  Catalogo
                </p>
                <h3
                  id="add-product-title"
                  className="mt-1 text-xl font-semibold"
                >
                  Agregar item
                </h3>
                <p className="mt-1 text-sm text-neutral-500">
                  Subi la imagen, elegi la medida y defini el precio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={adding}
                className="h-10 shrink-0 border border-neutral-300 bg-white px-3 text-sm font-semibold text-neutral-700 transition hover:border-neutral-950 hover:text-neutral-950"
              >
                Cerrar
              </button>
            </div>

            <fieldset disabled={adding} className="min-w-0 space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="space-y-2 text-sm font-semibold text-neutral-700">
                  Imagen
                  <input
                    name="image"
                    type="file"
                    onChange={(event) => onImageChange(event.target.files?.[0] ?? null)}
                    accept="image/jpeg,image/png,image/webp"
                    required
                    className="block w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 file:mr-3 file:border-0 file:bg-neutral-950 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white"
                  />
                </label>

                <label className="space-y-2 text-sm font-semibold text-neutral-700">
                  Medida
                  <select
                    name="measureCode"
                    value={measureCode}
                    onChange={(event) =>
                      onMeasureCodeChange(
                        event.target.value as ProductMeasureCode,
                      )
                    }
                    className="h-11 w-full border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-950"
                  >
                    {newProductMeasureOptions.map((measure) => (
                      <option key={measure.code} value={measure.code}>
                        {measure.label} {measure.size} - {measure.folderLabel}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <label className="space-y-2 text-sm font-semibold text-neutral-700">
                  Fondo / precio
                  <select
                    name="priceMode"
                    value={priceMode}
                    onChange={(event) =>
                      onPriceModeChange(
                        event.target.value as NewProductPriceMode,
                      )
                    }
                    className="h-11 w-full border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-950"
                  >
                    <option value="ambos">Blanco y arpillera</option>
                    <option value="blanco">Solo blanco</option>
                    <option value="arpillera">Solo arpillera</option>
                    <option value="base">Precio unico</option>
                  </select>
                </label>

                <div
                  className={`grid gap-3 ${
                    priceMode === "ambos" ? "sm:grid-cols-2" : ""
                  }`}
                >
                  {priceMode === "base" ? (
                    <PriceInput
                      key={`${measureCode}-base`}
                      defaultValue={defaultPrices.base}
                      label="Precio unico"
                      name="basePrice"
                    />
                  ) : null}

                  {priceMode === "blanco" || priceMode === "ambos" ? (
                    <PriceInput
                      key={`${measureCode}-blanco`}
                      defaultValue={defaultPrices.blanco}
                      label="Precio blanco"
                      name="blancoPrice"
                    />
                  ) : null}

                  {priceMode === "arpillera" || priceMode === "ambos" ? (
                    <PriceInput
                      key={`${measureCode}-arpillera`}
                      defaultValue={defaultPrices.arpillera}
                      label="Precio arpillera"
                      name="arpilleraPrice"
                    />
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-neutral-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-5 text-neutral-500">
                  El codigo se asigna automatico segun la medida elegida.
                </p>
                <button
                  type="submit"
                  disabled={adding}
                  className="h-11 bg-neutral-950 px-5 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
                >
                  {adding ? "Agregando..." : "Guardar item"}
                </button>
              </div>

              {message ? (
                <p role="status" className="border border-[#7E5E35]/20 bg-[#7E5E35]/10 p-3 text-sm font-semibold text-[#5F4627]">
                  {message}
                </p>
              ) : null}
            </fieldset>
            {adding && onCancelImageCheck ? (
              <button
                type="button"
                onClick={onCancelImageCheck}
                className="mt-3 min-h-11 border border-neutral-300 px-4 text-sm font-semibold hover:bg-neutral-100"
              >
                Cancelar revision
              </button>
            ) : null}
          </form>
        </div>
      ) : null}
    </>
  );
}

type EditProductPanelProps = {
  editing: boolean;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  product: Product;
};

function EditProductPanel({
  editing,
  onClose,
  onSubmit,
  product,
}: EditProductPanelProps) {
  const [measureCode, setMeasureCode] = useState<ProductMeasureCode>(
    product.measureCode,
  );
  const [priceMode, setPriceMode] = useState<NewProductPriceMode>(() =>
    getProductPriceMode(product),
  );
  const defaultPrices = defaultPricesByMeasureCode[measureCode];
  const sameMeasure = measureCode === product.measureCode;
  const basePrice = sameMeasure ? getProductPriceDefault(product, "base") : "";
  const blancoPrice = sameMeasure ? getProductPriceDefault(product, "blanco") : "";
  const arpilleraPrice = sameMeasure ? getProductPriceDefault(product, "arpillera") : "";

  return (
    <div
      className="admin-modal-overlay fixed inset-0 z-80 flex items-center justify-center bg-neutral-950/55 px-4 py-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-product-title"
    >
      <form
        onSubmit={onSubmit}
        className="admin-modal-panel max-h-[calc(100vh-3rem)] w-full max-w-2xl overflow-y-auto border border-neutral-200 bg-white p-4 shadow-[0_24px_80px_rgba(0,0,0,0.28)] sm:p-5"
      >
        <input name="code" type="hidden" value={product.code} readOnly />

        <div className="mb-4 flex items-start justify-between gap-3 border-b border-neutral-200 pb-3">
          <div>
            <p className="text-xs font-semibold uppercase text-[#7E5E35]">
              Catalogo
            </p>
            <h3 id="edit-product-title" className="mt-1 text-xl font-semibold">
              Editar {product.code}
            </h3>
            <p className="mt-1 text-sm text-neutral-500">
              Cambia la medida o los precios sin volver a subir la imagen.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 shrink-0 border border-neutral-300 bg-white px-3 text-sm font-semibold text-neutral-700 transition hover:border-neutral-950 hover:text-neutral-950"
          >
            Cerrar
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-2 text-sm font-semibold text-neutral-700">
            Medida
            <select
              name="measureCode"
              value={measureCode}
              onChange={(event) =>
                setMeasureCode(event.target.value as ProductMeasureCode)
              }
              className="h-11 w-full border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-950"
            >
              {newProductMeasureOptions.map((measure) => (
                <option key={measure.code} value={measure.code}>
                  {measure.label} {measure.size} - {measure.folderLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-2 text-sm font-semibold text-neutral-700">
            Fondo / precio
            <select
              name="priceMode"
              value={priceMode}
              onChange={(event) =>
                setPriceMode(event.target.value as NewProductPriceMode)
              }
              className="h-11 w-full border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-950"
            >
              <option value="ambos">Blanco y arpillera</option>
              <option value="blanco">Solo blanco</option>
              <option value="arpillera">Solo arpillera</option>
              <option value="base">Precio unico</option>
            </select>
          </label>
        </div>

        <div
          className={`mt-4 grid gap-3 ${
            priceMode === "ambos" ? "sm:grid-cols-2" : ""
          }`}
        >
          {priceMode === "base" ? (
            <PriceInput
              key={`${product.code}-${measureCode}-base`}
              defaultValue={basePrice || defaultPrices.base}
              label="Precio unico"
              name="basePrice"
            />
          ) : null}

          {priceMode === "blanco" || priceMode === "ambos" ? (
            <PriceInput
              key={`${product.code}-${measureCode}-blanco`}
              defaultValue={blancoPrice || defaultPrices.blanco}
              label="Precio blanco"
              name="blancoPrice"
            />
          ) : null}

          {priceMode === "arpillera" || priceMode === "ambos" ? (
            <PriceInput
              key={`${product.code}-${measureCode}-arpillera`}
              defaultValue={arpilleraPrice || defaultPrices.arpillera}
              label="Precio arpillera"
              name="arpilleraPrice"
            />
          ) : null}
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-neutral-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-neutral-500">
            Si cambias la medida, se mueve en storage y se reasigna el codigo.
          </p>
          <button
            type="submit"
            disabled={editing}
            className="h-11 bg-neutral-950 px-5 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
          >
            {editing ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </form>
    </div>
  );
}

type PriceInputProps = {
  defaultValue: string;
  label: string;
  name: string;
};

function PriceInput({ defaultValue, label, name }: PriceInputProps) {
  return (
    <label className="space-y-2 text-sm font-semibold text-neutral-700">
      {label}
      <div className="grid grid-cols-[auto_1fr_auto] border border-neutral-300 bg-white focus-within:border-neutral-950">
        <span className="flex h-11 items-center px-3 text-sm font-semibold text-neutral-500">
          $
        </span>
        <input
          name={name}
          type="number"
          min="1"
          step="1"
          defaultValue={defaultValue}
          required
          className="h-11 min-w-0 bg-transparent text-sm font-semibold text-neutral-950 outline-none"
        />
        <span className="flex h-11 items-center px-3 text-sm font-semibold text-neutral-500">
          k
        </span>
      </div>
    </label>
  );
}

function AdminLoadingState() {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3">
      <span
        aria-hidden="true"
        className="h-7 w-7 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-950"
      />
      <p className="text-sm font-semibold text-neutral-500">
        Verificando acceso...
      </p>
    </div>
  );
}

type AdminMeasureHeaderProps = {
  count: number;
  folderLabel: string;
  label: string;
  size: string;
};

function AdminMeasureHeader({
  count,
  folderLabel,
  label,
  size,
}: AdminMeasureHeaderProps) {
  return (
    <div className="mb-3 grid grid-cols-[1fr_auto_1fr] items-end border-b border-neutral-400 py-2">
      <p className="hidden text-xs font-semibold uppercase text-neutral-400 sm:block">
        {folderLabel}
      </p>
      <div className="text-center">
        <h2 className="text-lg font-bold uppercase leading-4 text-neutral-950">
          {label}
        </h2>
        <p className="mt-1 text-xs font-semibold text-neutral-600">{size}</p>
      </div>
      <p className="justify-self-end text-xs font-semibold text-neutral-500">
        {count} {count === 1 ? "cuadro" : "cuadros"}
      </p>
    </div>
  );
}

type SummaryBoxProps = {
  label: string;
  value: number;
};

type AdminOrderCardProps = {
  deleting: boolean;
  order: CustomerOrder;
  onDelete: () => Promise<unknown>;
  onRemoveFromStock: () => Promise<unknown>;
  stockDeducted: boolean;
  removingFromStock: boolean;
  updating: boolean;
  onStatusChange: (status: OrderStatus) => Promise<unknown>;
};

const orderDateFormatter = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short",
  timeStyle: "short",
});

function formatOrderDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Sin fecha";
  }

  return orderDateFormatter.format(date);
}

function formatMoney(value: number) {
  return `$${value.toLocaleString("es-AR")}`;
}

function getShortOrderId(id: string) {
  return id.slice(0, 8).toUpperCase();
}

function getWhatsappHref(value: string) {
  const phone = value.replace(/\D/g, "");

  return phone ? `https://wa.me/${phone}` : "";
}

function AdminOrderCard({
  deleting,
  order,
  onDelete,
  onRemoveFromStock,
  stockDeducted,
  removingFromStock,
  updating,
  onStatusChange,
}: AdminOrderCardProps) {
  const whatsappHref = getWhatsappHref(order.whatsapp);
  const visibleItems = order.items.slice(0, 3);
  const hiddenItemCount = order.items.length - visibleItems.length;

  function handleDelete() {
    const confirmed = window.confirm(
      `Vas a borrar el pedido #${getShortOrderId(order.id)}. Esta accion no se puede deshacer. Queres continuar?`,
    );

    if (confirmed) {
      void onDelete();
    }
  }

  function handleRemoveFromStock() {
    const confirmed = window.confirm(
      `Vas a descontar una unidad de cada cuadro del pedido #${getShortOrderId(order.id)}. Queres continuar?`,
    );

    if (confirmed) {
      void onRemoveFromStock();
    }
  }

  return (
    <article className="flex h-95 flex-col overflow-hidden border border-neutral-200 bg-white p-3 shadow-sm">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-neutral-500">
            #{getShortOrderId(order.id)} - {formatOrderDate(order.createdAt)}
            {getOrderPriceList(order) === "minorista" ? " - Minorista" : ""}
          </p>
          <h3 className="mt-1 truncate text-base font-semibold">
            {order.customerName || "Sin nombre"}
          </h3>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
            {whatsappHref ? (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#7E5E35] underline-offset-4 hover:underline"
              >
                {order.whatsapp}
              </a>
            ) : (
              <span>{order.whatsapp || "Sin WhatsApp"}</span>
            )}
            {order.businessName ? <span>{order.businessName}</span> : null}
          </div>
        </div>

        <div className="shrink-0 text-right">
          <span className="inline-flex border border-[#7E5E35]/30 bg-[#7E5E35]/10 px-2 py-1 text-xs font-semibold text-[#5F4627]">
            {orderStatusLabels[order.status]}
          </span>
          <p className="mt-2 text-sm font-semibold">
            {formatMoney(order.total)}
          </p>
          <p className="text-xs text-neutral-500">
            {order.items.length} cuadros
          </p>
        </div>
      </div>

      <div className="mt-3 shrink-0 space-y-1 border-t border-neutral-100 pt-3">
        {visibleItems.map((item, index) => (
          <div
            key={`${item.id}-${index}`}
            className="grid grid-cols-[1fr_auto] gap-2 border border-neutral-100 px-2 py-1.5 text-xs"
          >
            <div className="min-w-0">
              <p className="truncate font-mono font-semibold uppercase">
                {item.code}
              </p>
              <p className="truncate text-neutral-500">
                {item.size} - {item.backgroundLabel}
              </p>
            </div>
            <span className="font-semibold">{formatMoney(item.price)}</span>
          </div>
        ))}
        {hiddenItemCount > 0 ? (
          <div className="border border-dashed border-neutral-200 bg-neutral-50 px-2 py-1.5 text-xs font-semibold text-neutral-500">
            +{hiddenItemCount} items
          </div>
        ) : null}
      </div>

      <div className="mt-auto space-y-3 pt-3">
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/compartir?pedido=${encodeURIComponent(order.id)}`}
            target="_blank"
            className="border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-700 transition hover:border-neutral-950"
          >
            Abrir pedido
          </Link>
          <Link
            href={`/planilla?pedido=${encodeURIComponent(order.id)}&from=admin`}
            target="_blank"
            className="bg-neutral-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800"
          >
            Planilla
          </Link>
          <button
            type="button"
            onClick={handleRemoveFromStock}
            disabled={deleting || updating || removingFromStock || stockDeducted}
            className="border border-neutral-950 bg-neutral-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:border-neutral-300 disabled:bg-neutral-300"
          >
            {stockDeducted ? "Stock descontado" : removingFromStock ? "Actualizando..." : "Descontar stock"}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting || updating || removingFromStock}
            className="border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition hover:border-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-300"
          >
            {deleting ? "Borrando..." : "Borrar pedido"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
          {orderStatuses.map((status) => {
            const active = order.status === status.id;

            return (
              <button
                key={status.id}
                type="button"
                onClick={() => {
                  void onStatusChange(status.id);
                }}
                disabled={active || updating}
                className={`min-h-9 border px-2 text-[11px] font-semibold transition ${
                  active
                    ? "border-neutral-950 bg-neutral-950 text-white"
                    : "border-neutral-300 bg-white text-neutral-700 hover:border-neutral-950"
                } disabled:cursor-not-allowed`}
              >
                {status.label}
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );
}

function SummaryBox({ label, value }: SummaryBoxProps) {
  return (
    <div className="admin-stat">
      <p>{label}</p>
      <strong>{value}</strong>
    </div>
  );
}

function AdminStockQuantity({ code, quantity, disabled, onSave }: {
  code: string;
  quantity: number;
  disabled: boolean;
  onSave: (quantity: number) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState(String(quantity));
  const [saving, setSaving] = useState(false);
  const changed = draft !== "" && Number(draft) !== quantity;

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!changed || saving || disabled) return;
        setSaving(true);
        try {
          await onSave(Number(draft));
        } finally {
          setSaving(false);
        }
      }}
      className="space-y-1"
    >
      <label htmlFor={`stock-${code}`} className="block text-xs font-semibold text-neutral-700">
        Stock interno
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_2.25rem] gap-1">
        <input
          id={`stock-${code}`}
          type="number"
          inputMode="numeric"
          min={0}
          max={9999}
          step={1}
          required
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={disabled || saving}
          className="h-9 w-full min-w-0 border border-neutral-400 bg-white px-2 text-sm tabular-nums disabled:opacity-50"
        />
        <button
          type="submit"
          title={`Guardar stock de ${code}`}
          aria-label={`Guardar stock de ${code}`}
          disabled={disabled || saving || !changed}
          className="flex h-9 w-9 items-center justify-center border border-neutral-950 bg-neutral-950 text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <BsCheckLg aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}

type AdminProductCardProps = {
  stockQuantity: number;
  stockDisabled: boolean;
  onStockQuantityChange: (quantity: number) => Promise<unknown>;
  bestSeller: boolean;
  deleting: boolean;
  dragging?: boolean;
  highlighting: boolean;
  product: Product;
  recentlyAdded: boolean;
  onAvailabilityChange: (available: boolean) => Promise<unknown>;
  onBestSellerChange: () => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  onEdit?: () => void;
  dragCardProps?: React.HTMLAttributes<HTMLElement>;
};

function SortableAdminProductCard(props: AdminProductCardProps & {
  selected: boolean;
  inDraggedGroup: boolean;
  onSelect: () => void;
  organizationDisabled: boolean;
  themeName?: string;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.product.code,
    disabled: props.organizationDisabled,
  });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} className={`min-w-0 overflow-hidden rounded border-2 bg-white ${props.selected ? "border-[#7E5E35] ring-2 ring-[#7E5E35]/20" : "border-neutral-200"} ${isDragging ? "opacity-0" : props.inDraggedGroup ? "opacity-20" : ""}`}>
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-2 py-1">
        <label className="flex min-w-0 cursor-pointer items-center gap-2 py-2 text-sm font-semibold">
          <input type="checkbox" checked={props.selected} onChange={props.onSelect} disabled={props.organizationDisabled}
            aria-label={`Seleccionar ${props.product.code}`} className="h-4 w-4 shrink-0 accent-[#7E5E35]" />
          <span className="break-all">{props.product.code}</span>
        </label>
        <button type="button" {...attributes} {...listeners} disabled={props.organizationDisabled}
          title={props.selected ? "Arrastrar seleccion de esta medida" : "Arrastrar cuadro"} aria-label={`Mover ${props.product.code}`}
          className="grid h-10 w-10 shrink-0 touch-none place-items-center rounded border border-neutral-300 text-[#5F4627]"><BsArrowsMove /></button>
      </div>
      <button type="button" {...attributes} {...listeners} className="block w-full cursor-grab p-2 active:cursor-grabbing" onClick={props.onSelect} disabled={props.organizationDisabled}
        aria-label={`Seleccionar imagen ${props.product.code}`} aria-pressed={props.selected}>
        <FramePreview product={props.product} />
      </button>
      <p className="break-words px-3 pb-3 text-sm text-neutral-600">{props.themeName ?? "Sin tematica"}</p>
    </div>
  );
}

function AdminProductCard({
  stockQuantity,
  stockDisabled,
  onStockQuantityChange,
  bestSeller,
  deleting,
  dragging = false,
  highlighting,
  product,
  recentlyAdded,
  onAvailabilityChange,
  onBestSellerChange,
  onDelete,
  onEdit,
  dragCardProps,
}: AdminProductCardProps) {
  const isUnavailable = !product.available;

  return (
    <article
      {...dragCardProps}
      className={`relative transition ${
        isUnavailable
          ? "border-5 border-[#7E5E35]/50 bg-white shadow-none"
          : bestSeller
            ? "border-5 border-[#9A6D32] bg-neutral-200 shadow-[0_0_0_2px_rgba(126,94,53,0.18),0_10px_28px_rgba(126,94,53,0.16)]"
            : "border-5 border-neutral-950 bg-[#7E5E35]/20 shadow-sm"
      } ${
        dragCardProps
          ? "group/order cursor-grab select-none touch-none overflow-hidden hover:border-[#7E5E35] hover:shadow-md active:cursor-grabbing"
          : ""
      } ${
        dragging ? "scale-[0.98] border-[#7E5E35] opacity-55" : ""
      }`}
    >
      <div
        className={`relative p-2 ${
          isUnavailable ? "bg-white" : "bg-neutral-200"
        }`}
      >
        <FramePreview product={product} />
        {product.available ? (
          <span className="absolute left-3 top-3 z-30 bg-[#7E5E35] px-2 py-1 text-[11px] font-semibold text-white">
            Stock
          </span>
        ) : (
          <span className="absolute left-3 top-3 z-30 border border-neutral-950 bg-white/95 px-2 py-1 text-[11px] font-semibold text-neutral-950">
            Sin stock
          </span>
        )}
        {bestSeller ? (
          <span className="absolute right-3 top-3 z-30 border border-[#7E5E35]/30 bg-white/95 px-2 py-1 text-[10px] font-semibold uppercase text-[#7E5E35] shadow-sm">
            Lo mas vendido
          </span>
        ) : null}
      </div>

      <div className="space-y-2 p-3">
        <div>
          <div className="flex items-start justify-between gap-2">
            <h2 className="flex flex-col font-mono text-sm font-semibold uppercase">
              {product.code}
              {recentlyAdded ? (
                <span className="text-[10px] font-bold uppercase text-[#5F4627]">
                  Nuevo
                </span>
              ) : null}
            </h2>
            {dragCardProps ? (
              <span className="shrink-0 border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-neutral-600">
                Mover
              </span>
            ) : null}
          </div>
        </div>
        <div className="space-y-1 border-t border-neutral-200 pt-3 text-xs">
          <p className="leading-tight text-neutral-500">{product.size}</p>
        </div>
        <AdminStockQuantity
          key={stockQuantity}
          code={product.code}
          quantity={stockQuantity}
          disabled={stockDisabled || Boolean(dragCardProps)}
          onSave={onStockQuantityChange}
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              void onAvailabilityChange(true);
            }}
            disabled={stockDisabled || product.available}
            className="h-10 border border-[#7E5E35] bg-white px-2 text-xs font-semibold text-[#5F4627] transition hover:bg-[#7E5E35] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            Con stock
          </button>
          <button
            type="button"
            onClick={() => {
              void onAvailabilityChange(false);
            }}
            disabled={stockDisabled || !product.available}
            className="h-10 border border-neutral-950 bg-white px-2 text-xs font-semibold text-neutral-950 transition hover:bg-neutral-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            Sin stock
          </button>
        </div>
        <button
          type="button"
          aria-pressed={bestSeller}
          onClick={() => {
            void onBestSellerChange();
          }}
          disabled={highlighting}
          className={`flex h-8 w-full items-center justify-center gap-1.5 border px-2 text-[10px] font-semibold uppercase transition disabled:cursor-wait disabled:opacity-60 ${
            bestSeller
              ? "border-[#7E5E35] bg-[#7E5E35] text-white"
              : "border-neutral-300 bg-white text-neutral-700 hover:border-[#7E5E35] hover:text-[#5F4627]"
          }`}
        >
          {bestSeller ? <BsStarFill /> : <BsStar />}
          {highlighting ? "Guardando..." : "Lo mas vendido"}
        </button>
        {onDelete ? (
          <div className={onEdit ? "grid grid-cols-2 gap-2" : ""}>
            {onEdit ? (
              <button
                type="button"
                onClick={onEdit}
                className="h-8 border border-neutral-300 bg-white px-2 text-xs font-semibold text-neutral-800 transition hover:border-neutral-950 hover:bg-neutral-950 hover:text-white"
              >
                Editar
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void onDelete();
              }}
              disabled={deleting}
              className={`h-8 border border-red-800 bg-red-800/20 px-2 text-xs font-semibold text-red-800 transition hover:border-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-400 ${
                onEdit ? "" : "w-full"
              }`}
            >
              {deleting ? "Borrando..." : "Borrar"}
            </button>
          </div>
        ) : null}
      </div>

      {dragCardProps ? (
        <div
          className={`pointer-events-none absolute inset-0 z-40 grid place-items-center bg-neutral-950/55 transition ${
            dragging ? "opacity-100" : "opacity-0 group-hover/order:opacity-100"
          }`}
          aria-hidden="true"
        >
          <div className="grid place-items-center border border-white/40 bg-neutral-950/70 px-4 py-3 text-white shadow-[0_18px_50px_rgba(0,0,0,0.28)]">
            <BsArrowsMove></BsArrowsMove>
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">
              Mover
            </span>
          </div>
        </div>
      ) : null}
    </article>
  );
}
