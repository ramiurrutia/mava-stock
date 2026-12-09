import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_MODULE, "index.mjs")).href : "playwright");
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => localStorage.setItem("mava-admin-key", "test-only"));
  let products = [];
  let failSave = false;
  await context.route("**/api/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname.endsWith("/outlet")) {
      if (method === "GET") return json({ products });
      assert.equal(route.request().headers()["x-mava-admin-key"], "test-only");
      if (failSave) return json({ error: "No se pudo guardar. Prueba otra vez." }, 503);
      if (method === "POST") {
        assert.match(route.request().postDataBuffer().toString(), /45000/);
        const product = { id: "outlet-test", title: "Cuadro de prueba", price: 45000, imageUrl: "/mava-social.png" };
        products.push(product); return json({ product });
      }
      if (method === "PATCH") { products[0] = { ...products[0], ...route.request().postDataJSON() }; return json({ product: products[0] }); }
      if (method === "DELETE") { products = []; return json({ ok: true }); }
    }
    if (pathname === "/api/admin/session") return json({ authenticated: true });
    if (pathname === "/api/products") return json({ products: [], highlights: { folderIds: [], measureCodes: [], productCodes: [] } });
    if (pathname === "/api/catalog-organization") return json({ organization: {} });
    if (pathname.includes("stock")) return json({ unavailableProductIds: [], stockQuantities: {}, deductedOrderIds: [] });
    throw new Error(`Unexpected API ${pathname}`);
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const base = process.env.TEST_URL || "http://localhost:3000";
  await page.goto(`${base}/admin/outlet`);
  await page.getByText("Todavía no hay productos publicados en Outlet.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Nuevo producto", exact: true }).click();
  await page.getByLabel("Título", { exact: true }).fill("Cuadro de prueba");
  await page.getByLabel("Precio (ARS)", { exact: true }).fill("45000");
  await page.locator('input[type="file"]').setInputFiles("public/mava-social.png");
  failSave = true;
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "No se pudo guardar" }).waitFor();
  assert.equal(await page.getByLabel("Título", { exact: true }).inputValue(), "Cuadro de prueba");
  failSave = false;
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await page.getByRole("heading", { name: "Cuadro de prueba", exact: true }).waitFor();
  await page.getByRole("button", { name: "Editar Cuadro de prueba", exact: true }).click();
  await page.getByLabel("Precio (ARS)", { exact: true }).fill("40000");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await page.getByText("Producto actualizado.", { exact: true }).waitFor();
  await page.screenshot({ path: path.join(process.env.TEMP, "mava-outlet-admin.png") });
  await page.goto(`${base}/outlet`);
  await page.getByRole("heading", { name: "Cuadro de prueba", exact: true }).waitFor();
  assert.equal(await page.locator("article button").count(), 0);
  assert.equal(await page.locator(".frame-art").count(), 0);
  assert.match(await page.locator("article").innerText(), /40.000/);
  await page.getByRole("img", { name: "Cuadro de prueba", exact: true }).evaluate((img) => img.decode());
  await page.screenshot({ path: path.join(process.env.TEMP, "mava-outlet-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(process.env.TEMP, "mava-outlet-mobile.png") });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(`${base}/admin/outlet`);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Retirar Cuadro de prueba", exact: true }).click();
  await page.getByText("Todavía no hay productos publicados en Outlet.", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: admin create/edit/retire, failed-save preservation, public cards, photos and mobile.");
} finally { await browser.close(); }
