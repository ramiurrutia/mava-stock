import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function loadModule(file, context = {}) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  runInNewContext(outputText, { exports, ...context });
  return exports;
}

const algorithm = loadModule("lib/imageSimilarity.ts");
const fingerprint = String.fromCharCode(...Array.from({ length: algorithm.fingerprintLength }, (_, i) => 40 + i % 160));

test("identical composition matches regardless of filename; small encoding changes match", () => {
  assert.equal(algorithm.imageDifference(fingerprint, fingerprint), 0);
  const recompressed = Array.from(fingerprint, (value) => String.fromCharCode(value.charCodeAt(0) + 3)).join("");
  assert.ok(algorithm.imageDifference(fingerprint, recompressed) < algorithm.similarImageThreshold);
});

test("different compositions and malformed fingerprints do not match", () => {
  const different = Array.from(fingerprint, (value) => String.fromCharCode(255 - value.charCodeAt(0))).join("");
  assert.ok(algorithm.imageDifference(fingerprint, different) > algorithm.similarImageThreshold);
  assert.equal(algorithm.imageDifference("", fingerprint), Infinity);
});

test("SGF-003 upload with a different border and resolution is still a candidate", () => {
  const fixture = JSON.parse(readFileSync(new URL("./fixtures/sgf-003-fingerprints.json", import.meta.url), "utf8"));
  const decode = (hex) => Buffer.from(hex, "hex").toString("latin1");
  const original = decode(fixture.original);
  const uploaded = decode(fixture.uploaded);
  const rawDifference = Math.sqrt(Array.from(original, (value, index) =>
    (value.charCodeAt(0) - uploaded.charCodeAt(index)) ** 2).reduce((sum, value) => sum + value, 0) / original.length) / 255;
  assert.ok(rawDifference > algorithm.similarImageThreshold, "Regression must fail with the old comparison");
  const difference = algorithm.imageDifference(original, uploaded);
  assert.ok(difference <= algorithm.similarImageThreshold);
  assert.equal(difference, algorithm.imageDifference(uploaded, original));

  const mirrored = [];
  for (let y = 0; y < 16; y++) for (let x = 15; x >= 0; x--) {
    mirrored.push(original.slice((y * 16 + x) * 3, (y * 16 + x + 1) * 3));
  }
  assert.ok(algorithm.imageDifference(uploaded, mirrored.join("")) > algorithm.similarImageThreshold,
    "Same palette with a different spatial composition must not match");
});

test("softening does not accept unrelated fine patterns with the same average color", () => {
  const pattern = (vertical) => String.fromCharCode(...Array.from({ length: algorithm.fingerprintLength }, (_, i) => {
    const pixel = Math.floor(i / 3);
    const coordinate = vertical ? pixel % 16 : Math.floor(pixel / 16);
    return coordinate % 2 ? 140 : 100;
  }));
  assert.ok(algorithm.imageDifference(pattern(true), pattern(false)) > algorithm.similarImageThreshold);
  assert.ok(algorithm.imageDifference(String.fromCharCode(100).repeat(768), String.fromCharCode(130).repeat(768)) > algorithm.similarImageThreshold);
});

function browserHarness(storage = new Map()) {
  const loads = [];
  const released = [];
  class MockImage {
    set src(url) {
      this.url = url;
      if (!url) return;
      loads.push(url);
      queueMicrotask(() => url.includes("broken") ? this.onerror?.() : this.onload?.());
    }
  }
  const checker = loadModule("components/checkSimilarProductImage.ts", {
    require: () => algorithm,
    Image: MockImage,
    DOMException,
    setTimeout, clearTimeout,
    URL: {
      createObjectURL: () => "blob:uploaded",
      revokeObjectURL: (url) => released.push(url),
    },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    document: {
      createElement: () => {
        let url;
        return { getContext: () => ({
          fillRect() {},
          drawImage(img) { url = img.url; },
          getImageData: () => ({ data: Array.from({ length: 16 * 16 * 4 }, (_, i) => i % 4 === 3 ? 255 : url.includes("different") ? 230 : 40) }),
        }) };
      },
    },
  });
  return { checker, loads, released, storage };
}

const products = [
  { code: "XGM-001", image: { src: "/same.webp" } },
  { code: "TC-002", image: { src: "/different.jpg" } },
  { code: "DNG-003", image: { src: "/broken.png" } },
];

test("compares across measures and reports failed images instead of silently declaring no duplicate", async () => {
  const { checker, released } = browserHarness();
  let progress;
  const result = await checker.checkSimilarProductImage({}, products, new AbortController().signal,
    (checked, total) => { progress = [checked, total]; });
  assert.deepEqual(Array.from(result.matches, (match) => match.code), ["XGM-001"]);
  assert.equal(result.failed, 1);
  assert.deepEqual(progress, [3, 3]);
  assert.deepEqual(released, ["blob:uploaded"]);
});

test("reuse fingerprints in memory and after a page reload, retry failed images", async () => {
  const first = browserHarness();
  const run = (checker) => checker.checkSimilarProductImage({}, products, new AbortController().signal, () => {});
  await run(first.checker);
  first.loads.length = 0;
  await run(first.checker);
  assert.deepEqual(first.loads, ["blob:uploaded", "/broken.png"]);
  const reloaded = browserHarness(first.storage);
  await run(reloaded.checker);
  assert.deepEqual(reloaded.loads, ["blob:uploaded", "/broken.png"]);
});

test("cancellation aborts review and releases the local file URL", async () => {
  const { checker, loads, released } = browserHarness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(checker.checkSimilarProductImage({}, products, controller.signal, () => {}),
    (error) => error.name === "AbortError");
  assert.deepEqual(loads, []);
  assert.deepEqual(released, ["blob:uploaded"]);
});

test("broken local cache does not prevent comparison", async () => {
  const { checker } = browserHarness(new Map([["mava-image-fingerprints-v1", "not JSON"]]));
  const result = await checker.checkSimilarProductImage({}, products.slice(0, 1), new AbortController().signal, () => {});
  assert.equal(result.matches.length, 1);
});

test("one image used by many products is decoded once and still returns every code", async (t) => {
  const { checker, loads } = browserHarness();
  const repeated = Array.from({ length: 60 }, (_, index) => ({ code: `XG-${index}`, image: { src: "/same.webp" } }));
  const result = await checker.checkSimilarProductImage({}, repeated, new AbortController().signal, () => {});
  assert.equal(result.matches.length, 60);
  assert.equal(loads.filter((url) => url === "/same.webp").length, 1);
  loads.length = 0;
  await checker.checkSimilarProductImage({}, repeated, new AbortController().signal, () => {});
  assert.deepEqual(loads, ["blob:uploaded"]);
  t.diagnostic("60 products sharing an image: 1 catalog decode on the first review, 0 on the next.");
});

test("shared failed images count every affected product", async () => {
  const { checker, loads } = browserHarness();
  const repeated = Array.from({ length: 8 }, (_, index) => ({ code: `TC-${index}`, image: { src: "/broken.png" } }));
  const result = await checker.checkSimilarProductImage({}, repeated, new AbortController().signal, () => {});
  assert.equal(result.failed, 8);
  assert.equal(loads.filter((url) => url === "/broken.png").length, 1);
});

function reviewSessionHarness() {
  const calls = [];
  const { createImageReviewSession } = loadModule("components/imageReviewSession.ts", {
    AbortController,
    require: () => ({ checkSimilarProductImage(file, products, signal, onProgress) {
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
        calls.push({ file, products, signal, resolve, reject, onProgress });
      });
    } }),
  });
  return { session: createImageReviewSession(), calls };
}

test("file selection and submit share both a running and a completed review", async () => {
  const { session, calls } = reviewSessionHarness();
  assert.equal(calls.length, 0);
  const file = {};
  const selected = session.review(file, products, () => {});
  const submitted = session.review(file, products, () => {});
  assert.equal(selected, submitted);
  calls[0].resolve({ matches: [{ code: "XGM-001", difference: 0 }], failed: 0 });
  await selected;
  assert.equal(session.review(file, products, () => {}), selected);
  assert.equal(calls.length, 1);
});

test("new file, changed catalog and cancellation invalidate a review without leaking old progress", async () => {
  const { session, calls } = reviewSessionHarness();
  let oldProgress = 0;
  const first = session.review({}, products, () => oldProgress++);
  const secondFile = {};
  const second = session.review(secondFile, products, () => {});
  await assert.rejects(first, (error) => error.name === "AbortError");
  calls[0].onProgress(2, 3);
  assert.equal(oldProgress, 0);
  const third = session.review(secondFile, [...products, { code: "NEW", image: { src: "/new.jpg" } }], () => {});
  await assert.rejects(second, (error) => error.name === "AbortError");
  session.cancel();
  await assert.rejects(third, (error) => error.name === "AbortError");
  assert.equal(session.isCurrent(secondFile), false);
});

test("incomplete or failed prechecks are retried on submit", async () => {
  const { session, calls } = reviewSessionHarness();
  const file = {};
  const first = session.review(file, products, () => {});
  calls[0].resolve({ matches: [], failed: 1 });
  await first;
  const second = session.review(file, products, () => {});
  assert.notEqual(first, second);
  calls[1].reject(new Error("Network error"));
  await assert.rejects(second);
  const third = session.review(file, products, () => {});
  calls[2].resolve({ matches: [], failed: 0 });
  await third;
  assert.equal(calls.length, 3);
});
