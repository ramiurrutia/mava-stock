import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.join(process.env.PLAYWRIGHT_MODULE, "index.mjs")).href : "playwright");
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => localStorage.setItem("mava-catalog-notice-hidden", "true"));
  await context.addInitScript(() => {
    window.catalogAnimations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (this.hasAttribute("data-catalog-results")) window.catalogAnimations.push(options);
      return animate.call(this, frames, options);
    };
  });
  const products = ["XG-001", "XG-002", "XG-003", "XGM-001", "DNG-001", "XG-004"].map((code, index) => ({
    id: code.toLowerCase(), code, name: code, measureCode: code.split("-")[0],
    folderId: code.startsWith("DNG") ? "medianos" : "grandes", category: "Abstracto", available: true,
    size: "85 x 115", sortOrder: index, image: { src: "/mava-social.png", width: 850, height: 1150 },
    priceOptions: [{ id: "blanco", label: "Blanco", amountInThousands: 135 }],
  }));
  let failThemes = false;
  await context.route("**/api/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/products") return json({ products, highlights: { folderIds: [], measureCodes: [], productCodes: [] } });
    if (pathname === "/api/stock") return json({ unavailableProductIds: ["xg-004"], stockQuantities: {} });
    if (pathname === "/api/admin/session") return json({ authenticated: false });
    if (pathname === "/api/catalog-organization") return failThemes ? json({ error: "Test failure" }, 503) : json({ organization: {
      XG: { themes: [{ id: "paisajes", name: "Paisajes" }, { id: "abstractos", name: "Abstractos" }], assignments: { "XG-001": "paisajes", "XG-002": "abstractos", "XG-004": "paisajes" }, version: 1 },
      XGM: { themes: [{ id: "paisajes", name: "Paisajes" }], assignments: { "XGM-001": "paisajes" }, version: 1 },
    } });
    throw new Error(`Unexpected API: ${pathname}`);
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const base = process.env.TEST_URL || "http://localhost:3000";
  await page.goto(base);
  await page.getByRole("button", { name: /^Grandes/ }).click();
  const badges = page.getByRole("group", { name: "Temáticas", exact: true });
  const landscape = badges.getByRole("button", { name: "Paisajes · XG 1", exact: true });
  await landscape.waitFor();
  await page.getByRole("region", { name: "XG: Abstractos", exact: true }).waitFor();
  await page.getByRole("region", { name: "XG: Sin tematica", exact: true }).waitFor();
  const animationCount = await page.evaluate(() => window.catalogAnimations.length);
  await landscape.click();
  await page.waitForFunction((count) => window.catalogAnimations.length > count, animationCount);
  assert.equal(await page.evaluate(() => window.catalogAnimations.at(-1).duration), 240);
  await page.waitForURL(/tematica=XG%3Apaisajes/);
  assert.equal(await page.getByRole("region", { name: "Cuadros disponibles", exact: true }).count(), 1);
  assert.equal(await page.getByRole("region", { name: "XGM: Paisajes", exact: true }).count(), 0);
  assert.equal(await landscape.getAttribute("aria-pressed"), "true");
  await page.getByRole("region", { name: "Cuadros disponibles", exact: true }).getByRole("button").first().click();
  await badges.getByRole("button", { name: "Abstractos · XG 1", exact: true }).click();
  await page.getByRole("region", { name: "XG: Abstractos", exact: true }).waitFor();
  await page.goBack();
  await page.getByRole("region", { name: "XG: Paisajes", exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedCount = await page.evaluate(() => window.catalogAnimations.length);
  await badges.getByRole("button", { name: /^Todas/ }).click();
  await page.getByRole("region", { name: "XG: Abstractos", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.catalogAnimations.length), reducedCount);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await landscape.click();
  assert.equal(await page.getByRole("region", { name: "Cuadros disponibles", exact: true }).getByRole("button").first().getAttribute("aria-pressed"), "true");
  await page.reload();
  await landscape.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cuadros disponibles"]').length === 1);
  await page.getByRole("searchbox", { name: "Buscar cuadros" }).fill("inexistente");
  await page.getByRole("heading", { name: "No hay cuadros para mostrar" }).waitFor();
  await page.getByRole("searchbox", { name: "Buscar cuadros" }).fill("");
  await badges.getByRole("button", { name: /^Todas/ }).click();
  await page.getByRole("region", { name: "XG: Abstractos", exact: true }).waitFor();
  await page.screenshot({ path: path.join(process.env.TEMP, "mava-catalog-themes-desktop.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await landscape.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Temáticas"] button[aria-pressed="true"]')?.textContent.includes("Paisajes · XG"));
  await page.screenshot({ path: path.join(process.env.TEMP, "mava-catalog-themes-mobile.png"), animations: "disabled" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("button", { name: /Volver a tama/ }).click();
  await page.getByRole("button", { name: /^Medianos/ }).click();
  await page.getByRole("region", { name: "DNG: Sin tematica", exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.has("tematica"), false);
  failThemes = true;
  await page.reload();
  await page.getByRole("alert").filter({ hasText: "No se pudieron cargar" }).waitFor();
  failThemes = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Temáticas"] button')?.disabled);
  await page.goto(`${base}/minorista?tamano=grandes&tematica=XG%3Apaisajes`);
  await landscape.waitFor();
  await page.getByRole("region", { name: "XG: Paisajes", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: theme badges, groups, stock, search, history, reload, selection, folders, retry, retail and mobile layout.");
} finally {
  await browser.close();
}
