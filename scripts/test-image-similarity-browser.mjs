import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const playwrightPath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = playwrightPath
  ? await import(pathToFileURL(path.join(playwrightPath, "index.mjs")).href)
  : await import("playwright");
const root = path.resolve("app/sources/images");
function filesIn(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : /\.(png|jpe?g|webp)$/i.test(file) ? [file] : [];
  });
}
function dataUrl(file) {
  const extension = path.extname(file).slice(1).replace("jpg", "jpeg");
  return `data:image/${extension};base64,${readFileSync(file).toString("base64")}`;
}
function compile(file) {
  return ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
}
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const catalog = filesIn(root).map((file) => ({ code: path.basename(file, path.extname(file)), image: { src: dataUrl(file) } }));
  const result = await page.evaluate(async ({ catalog, uploaded, algorithmSource, checkerSource }) => {
    const algorithm = new Function("exports", `${algorithmSource};return exports;`)({});
    const checker = new Function("exports", "require", `${checkerSource};return exports;`)({}, () => algorithm);
    let blob;
    if (uploaded) {
      blob = await (await fetch(uploaded)).blob();
    } else {
      const image = new Image();
      image.src = catalog.find((product) => product.code === "SGF-003").image.src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 132;
      canvas.height = 326;
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    }
    const file = new File([blob], "upload.png", { type: "image/png" });
    const start = performance.now();
    const review = await checker.checkSimilarProductImage(file, catalog, new AbortController().signal, () => {});
    return { ...review, checked: catalog.length, elapsedMs: Math.round(performance.now() - start) };
  }, {
    catalog,
    uploaded: process.argv[2] ? dataUrl(process.argv[2]) : null,
    algorithmSource: compile("lib/imageSimilarity.ts"),
    checkerSource: compile("components/checkSimilarProductImage.ts"),
  });
  console.log(JSON.stringify(result, null, 2));
  assert.equal(result.failed, 0);
  assert.ok(result.matches.some((match) => match.code === "SGF-003"), "Resized SGF-003 must be detected");
  assert.ok(result.matches.length < 10, "Must not match broad groups of unrelated artworks");
} finally {
  await browser.close();
}
