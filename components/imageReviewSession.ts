import type { Product } from "@/data/products";
import { checkSimilarProductImage } from "./checkSimilarProductImage";

type Progress = (checked: number, total: number) => void;
type ReviewResult = Awaited<ReturnType<typeof checkSimilarProductImage>>;
type Review = {
  file: File;
  signature: string;
  controller: AbortController;
  promise: Promise<ReviewResult>;
  progress: [number, number];
  onProgress: Progress;
  failed: boolean;
};

// Reuse a selected file's review only while the catalog snapshot still matches.
export function createImageReviewSession() {
  let active: Review | null = null;

  function cancel() {
    active?.controller.abort();
    active = null;
  }

  function review(file: File, products: Product[], onProgress: Progress) {
    const signature = JSON.stringify(products.map((product) => [product.code, product.image.src]));
    if (active?.file === file && active.signature === signature && !active.failed && !active.controller.signal.aborted) {
      active.onProgress = onProgress;
      onProgress(...active.progress);
      return active.promise;
    }
    cancel();
    const controller = new AbortController();
    const next: Review = {
      file, signature, controller, onProgress, failed: false, progress: [0, products.length],
      promise: Promise.resolve({ matches: [], failed: 0 }),
    };
    active = next;
    next.promise = checkSimilarProductImage(file, products, controller.signal, (checked, total) => {
      next.progress = [checked, total];
      if (active === next) next.onProgress(checked, total);
    }).then((result) => {
      // Retry incomplete reviews on submit; never silently reuse a network failure.
      next.failed = result.failed > 0;
      return result;
    }).catch((error) => {
      next.failed = true;
      throw error;
    });
    // Prechecks may be cancelled before a submit handler awaits their result.
    void next.promise.catch(() => undefined);
    return next.promise;
  }

  return { review, cancel, isCurrent: (file: File) => active?.file === file };
}
