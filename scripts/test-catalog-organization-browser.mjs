// Run with PLAYWRIGHT_MODULE pointing to an installed Playwright package and a local server.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.join(process.env.PLAYWRIGHT_MODULE, 'index.mjs')).href : 'playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(() => {
      localStorage.setItem('mava-admin-key', 'test-only');
      localStorage.setItem('mava-catalog-notice-hidden', 'true');
    });
    const products = ['XG-001', 'XG-002', 'XG-003', 'XG-004', 'XG-005', 'XG-006', 'DNG-001'].map((code, index) => ({
      id: code.toLowerCase(), code, measureCode: code.startsWith('DNG') ? 'DNG' : 'XG',
      folderId: code.startsWith('DNG') ? 'medianos' : 'grandes', name: code, category: 'Abstracto',
      themeId: 'abstracto', available: true, size: '85 x 115', sortOrder: index,
      image: { src: '/mava-social.png', width: 850, height: 1150 },
      priceOptions: [{ id: 'blanco', label: 'Blanco', amountInThousands: 135 }],
    }));
    let organization = {};
    let orders = [];
    let ordersRequests = 0;
    let ordersDelay = 0;
    let unavailableProductIds = [];
    let uploadRequests = 0;
    let savedOrder = null;
    let rejectNextSave = false;
    const pageErrors = [];
    const apiHandler = async (route) => {
      const url = new URL(route.request().url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/products') return json({ products, highlights: { folderIds: [], measureCodes: [], productCodes: [] } });
      if (url.pathname === '/api/admin/session') return json({ authenticated: true });
      if (url.pathname === '/api/stock' || url.pathname === '/api/admin/stock') return json({ stockQuantities: {}, unavailableProductIds, deductedOrderIds: [] });
      if (url.pathname === '/api/admin/products') { uploadRequests += 1; return json({ error: 'Uploads are not allowed in this test' }, 500); }
      if (url.pathname === '/api/admin/orders') {
        ordersRequests += 1;
        if (ordersDelay) await new Promise((resolve) => setTimeout(resolve, ordersDelay));
        return json({ orders });
      }
      if (url.pathname === '/api/catalog-organization') return json({ organization });
      if (url.pathname === '/api/admin/catalog-organization') {
        if (rejectNextSave) { rejectNextSave = false; return json({ error: 'Error de prueba: cambios no guardados' }, 503); }
        const body = route.request().postDataJSON();
        organization[body.measureCode] = { ...body.organization, version: body.organization.version + 1 };
        return json({ organization: organization[body.measureCode] });
      }
      if (url.pathname === '/api/admin/product-order') {
        savedOrder = route.request().postDataJSON().codes;
        products.forEach((product) => { product.sortOrder = savedOrder.indexOf(product.code); });
        return json({ codes: savedOrder });
      }
      throw new Error(`Unexpected API request: ${url.pathname}`);
    };
    await context.route('**/api/**', apiHandler);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    page.on('console', (message) => { if (/same key/.test(message.text())) pageErrors.push(message.text()); });
    const base = process.env.TEST_URL || 'http://localhost:3000';
    await page.goto(`${base}/admin`);
    await page.waitForURL('**/admin/stock');
    await page.getByRole('heading', { name: 'Inventario', exact: true }).waitFor();
    assert.equal(ordersRequests, 0);
    const folders = page.getByRole('group', { name: 'Carpetas de stock', exact: true });
    assert.equal(await folders.getByRole('button').count(), 5);
    await folders.getByRole('button', { name: 'Medianos', exact: true }).click();
    await page.getByRole('img', { name: 'Vista previa de DNG-001', exact: true }).waitFor();
    assert.equal(await page.getByRole('img', { name: 'Vista previa de XG-001', exact: true }).count(), 0);
    await folders.getByRole('button', { name: 'Grandes', exact: true }).click();
    assert.equal(await folders.getByRole('button', { name: 'Grandes', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('img', { name: 'Vista previa de DNG-001', exact: true }).count(), 0);
    await folders.getByRole('button', { name: 'Todas las carpetas', exact: true }).click();
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-dashboard-stock.png') });
    await page.getByRole('button', { name: 'Organizar cuadros', exact: true }).click();
    const undo = page.getByRole('button', { name: 'Deshacer', exact: true });
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await folders.getByRole('button', { name: 'Grandes', exact: true }).isDisabled(), true);
    const toolbar = page.getByRole('region', { name: 'Organizacion del catalogo', exact: true });
    async function checkStickyToolbar() {
      await toolbar.evaluate((element) => window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top + 400));
      await page.waitForFunction(() => {
        const bar = document.querySelector('[aria-label="Organizacion del catalogo"]');
        return Math.abs(bar.getBoundingClientRect().top) < 2;
      });
      assert.equal(await toolbar.evaluate((element) => getComputedStyle(element).position), 'sticky');
    }
    await checkStickyToolbar();
    const xg = page.locator('section').filter({ has: page.locator('input[aria-label="Nueva tematica de XG"]') }).last();
    await xg.locator('summary').click();
    await page.getByRole('textbox', { name: 'Nueva tematica de XG', exact: true }).fill('Paisajes');
    await xg.getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByRole('textbox', { name: 'Nombre de Paisajes', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Seleccionar imagen XG-002', exact: true }).click();
    await page.getByRole('button', { name: 'Seleccionar imagen XG-004', exact: true }).click();
    assert.equal(await page.getByRole('checkbox', { name: 'Seleccionar XG-002', exact: true }).isChecked(), true);
    await xg.getByRole('combobox').selectOption({ label: 'Paisajes' });
    await xg.getByRole('button', { name: 'Aplicar tematica' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Aplicar tematica')?.disabled === false);
    assert.equal(Object.keys(organization.XG.assignments).length, 2);
    await xg.getByRole('spinbutton').fill('1');
    await xg.getByRole('button', { name: 'Mover grupo' }).click();
    const codes = async () => xg.getByRole('checkbox', { name: /^Seleccionar XG-/ }).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label').replace('Seleccionar ', '')));
    assert.deepEqual(await codes(), ['XG-002', 'XG-004', 'XG-001', 'XG-003', 'XG-005', 'XG-006']);
    const handle = page.getByRole('button', { name: 'Seleccionar imagen XG-002', exact: true });
    await handle.scrollIntoViewIfNeeded();
    const from = await handle.boundingBox();
    const to = await page.getByRole('button', { name: 'Mover XG-005', exact: true }).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 25 });
    const overlay = page.locator('[data-dragged-product-group]');
    assert.equal(await overlay.count(), 1);
    assert.match(await overlay.innerText(), /2 cuadros/);
    assert.equal(await overlay.getByRole('img', { name: /^Vista previa de/ }).count(), 2);
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-organization-drag.png') });
    await page.mouse.up();
    // dnd-kit suppresses document clicks for 50ms after dropping.
    await page.waitForTimeout(100);
    assert.equal(await overlay.count(), 0);
    assert.equal(await page.getByRole('checkbox', { name: 'Seleccionar XG-002', exact: true }).isChecked(), true);
    assert.deepEqual(await codes(), ['XG-001', 'XG-003', 'XG-002', 'XG-004', 'XG-005', 'XG-006']);
    await undo.click();
    assert.deepEqual(await codes(), ['XG-002', 'XG-004', 'XG-001', 'XG-003', 'XG-005', 'XG-006']);
    await undo.click();
    assert.deepEqual(await codes(), ['XG-001', 'XG-002', 'XG-003', 'XG-004', 'XG-005', 'XG-006']);
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await page.getByText('Orden pendiente de guardar', { exact: true }).count(), 0);
    assert.equal(Object.keys(organization.XG.assignments).length, 2);
    await xg.getByRole('button', { name: 'Mover grupo' }).click();
    // A move to the same position must not consume another undo step.
    await xg.getByRole('button', { name: 'Mover grupo' }).click();
    await undo.click();
    assert.equal(await undo.isDisabled(), true);
    await xg.getByRole('button', { name: 'Mover grupo' }).click();
    await xg.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-organization-desktop.png') });
    await page.getByRole('button', { name: 'Guardar orden', exact: true }).click();
    await page.getByRole('button', { name: 'Organizar cuadros', exact: true }).waitFor();
    const landscapeGroup = page.getByRole('region', { name: 'XG: Paisajes', exact: true });
    await landscapeGroup.getByRole('heading', { name: 'Paisajes', exact: true }).waitFor();
    assert.equal(await landscapeGroup.getByRole('img', { name: /^Vista previa de/ }).count(), 2);
    const unassignedGroup = page.getByRole('region', { name: 'XG: Sin tematica', exact: true });
    assert.equal(await unassignedGroup.getByRole('img', { name: /^Vista previa de/ }).count(), 4);
    await landscapeGroup.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-theme-dividers.png') });
    assert.notEqual(await toolbar.evaluate((element) => getComputedStyle(element).position), 'sticky');
    assert.deepEqual(savedOrder.filter((code) => code.startsWith('XG')), ['XG-002', 'XG-004', 'XG-001', 'XG-003', 'XG-005', 'XG-006']);
    assert.ok(savedOrder.includes('DNG-001'));

    await page.reload();
    await page.getByRole('button', { name: 'Organizar cuadros', exact: true }).click();
    assert.equal(await undo.isDisabled(), true);
    await xg.locator('summary').click();
    await page.getByRole('textbox', { name: 'Nombre de Paisajes', exact: true }).fill('Naturaleza');
    await page.getByRole('button', { name: 'Guardar nombre de Paisajes', exact: true }).click();
    await page.getByRole('textbox', { name: 'Nombre de Naturaleza', exact: true }).waitFor();
    assert.equal(Object.keys(organization.XG.assignments).length, 2);
    rejectNextSave = true;
    await page.getByRole('textbox', { name: 'Nueva tematica de XG', exact: true }).fill('Prueba fallida');
    await xg.getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Error de prueba' }).waitFor();
    assert.equal(organization.XG.themes.length, 1);

    await page.setViewportSize({ width: 390, height: 844 });
    await checkStickyToolbar();
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-organization-sticky-mobile.png') });
    await xg.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-organization-mobile.png') });
    const publicPage = await context.newPage();
    await publicPage.goto(`${base}/?tamano=grandes`);
    await publicPage.getByRole('heading', { name: 'Naturaleza', exact: true }).waitFor();
    assert.equal(await publicPage.getByRole('heading', { name: 'Sin tematica', exact: true }).count(), 1);

    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Borrar Naturaleza', exact: true }).click();
    await page.getByRole('textbox', { name: 'Nombre de Naturaleza', exact: true }).waitFor({ state: 'detached' });
    assert.equal(organization.XG.themes.length, 0);
    assert.deepEqual(organization.XG.assignments, {});
    assert.equal((await codes()).length, 6);
    await publicPage.reload();
    await publicPage.getByRole('img', { name: 'Vista previa de XG-002', exact: true }).waitFor();
    assert.equal(await publicPage.getByRole('heading', { name: 'Naturaleza', exact: true }).count(), 0);

    // Route changes retain the organization draft and filters in the shared layout.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('checkbox', { name: 'Seleccionar XG-001', exact: true }).check();
    await xg.getByRole('spinbutton').fill('1');
    await xg.getByRole('button', { name: 'Mover grupo' }).click();
    const draftCodes = await codes();
    orders = [
      { id: 'order-1', customerName: 'Ana Perez', businessName: 'Casa Norte', whatsapp: '123456', status: 'nuevo', total: 135, createdAt: '2026-11-08T14:00:00.000Z',
        items: [{ id: 'xg-001', code: 'XG-001', name: 'Abstracto', size: '85 x 115', background: 'blanco', backgroundLabel: 'Blanco', price: 135 }] },
      { id: 'order-2', customerName: 'Luis Diaz', businessName: 'Casa Sur', whatsapp: '654321', status: 'listo', total: 135, createdAt: '2026-11-08T15:00:00.000Z',
        items: [{ id: 'xg-002', code: 'XG-002', name: 'Paisaje', size: '85 x 115', background: 'blanco', backgroundLabel: 'Blanco', price: 135 }] },
    ];
    ordersDelay = 750;
    const nav = page.getByRole('navigation', { name: 'Secciones del admin' });
    await nav.getByRole('link', { name: 'Pedidos', exact: true }).click();
    await page.waitForURL('**/admin/pedidos');
    await page.getByRole('status').filter({ hasText: 'Cargando pedidos' }).waitFor();
    await page.getByText('Ana Perez', { exact: true }).waitFor();
    await nav.locator('.admin-spinner-small').waitFor({ state: 'detached' });
    ordersDelay = 0;
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-dashboard-orders.png') });
    await page.getByLabel('Buscar pedido', { exact: true }).fill('Casa Sur');
    assert.equal(await page.getByText('Ana Perez', { exact: true }).count(), 0);
    await page.getByLabel('Estado', { exact: true }).first().selectOption('nuevo');
    await page.getByText('No hay pedidos con esos filtros.', { exact: true }).waitFor();
    await page.getByLabel('Estado', { exact: true }).first().selectOption('todos');
    await nav.getByRole('link', { name: 'Catalogo', exact: true }).click();
    await page.waitForURL('**/admin/catalogo');
    await page.getByRole('heading', { name: 'Lo mas vendido', exact: true }).waitFor();
    await nav.locator('.admin-spinner-small').waitFor({ state: 'detached' });
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-dashboard-catalog.png') });
    await page.goBack();
    await page.waitForURL('**/admin/pedidos');
    assert.equal(await page.getByLabel('Buscar pedido', { exact: true }).inputValue(), 'Casa Sur');
    await page.goForward();
    await page.waitForURL('**/admin/catalogo');
    await nav.getByRole('link', { name: /^Stock/ }).click();
    await page.waitForURL('**/admin/stock');
    assert.deepEqual(await codes(), draftCodes);
    assert.equal(await undo.isDisabled(), false);
    await undo.click();
    await toolbar.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByLabel('Buscar cuadro', { exact: true }).fill('XG-003');
    await nav.getByRole('link', { name: 'Pedidos', exact: true }).click();
    await page.waitForURL('**/admin/pedidos');
    await nav.locator('.admin-spinner-small').waitFor({ state: 'detached' });
    await nav.getByRole('link', { name: /^Stock/ }).click();
    await page.waitForURL('**/admin/stock');
    await nav.locator('.admin-spinner-small').waitFor({ state: 'detached' });
    assert.equal(await page.getByLabel('Buscar cuadro', { exact: true }).inputValue(), 'XG-003');
    await page.getByLabel('Buscar cuadro', { exact: true }).fill('');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-dashboard-mobile.png') });
    await folders.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(process.env.TEMP, 'mava-folders-mobile.png') });
    await nav.getByRole('link', { name: 'Pedidos', exact: true }).click();
    await page.waitForURL('**/admin/pedidos');
    await nav.locator('.admin-spinner-small').waitFor({ state: 'detached' });
    await page.reload();
    await page.getByRole('heading', { name: 'Pedidos', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin/pedidos');
    await page.goto(`${base}/admin/catalogo`);
    await page.getByRole('heading', { name: 'Lo mas vendido', exact: true }).waitFor();
    const anonymous = await browser.newContext();
    await anonymous.route('**/api/**', apiHandler);
    const loginPage = await anonymous.newPage();
    await loginPage.goto(`${base}/admin/pedidos`);
    await loginPage.getByLabel('Clave', { exact: true }).waitFor();
    assert.equal(await loginPage.getByRole('navigation', { name: 'Secciones del admin' }).count(), 0);
    await anonymous.close();
    // Opening a duplicate must preserve the pending upload and include out-of-stock products.
    unavailableProductIds = products.map((product) => product.id);
    const uploadPage = await context.newPage();
    uploadPage.on('pageerror', (error) => pageErrors.push(String(error)));
    await uploadPage.goto(`${base}/admin/stock`);
    await uploadPage.getByRole('button', { name: 'Nuevo cuadro', exact: true }).click();
    const upload = uploadPage.locator('input[name="image"]');
    const file = await context.request.get(`${base}/mava-social.png`);
    await upload.setInputFiles({ name: 'duplicate-test.png', mimeType: 'image/png', buffer: await file.body() });
    await uploadPage.getByText(/^Revision lista: \d+ coincidencias\.$/).waitFor();
    assert.equal(uploadRequests, 0);
    await uploadPage.getByRole('button', { name: 'Guardar item', exact: true }).click();
    const comparison = uploadPage.getByRole('dialog', { name: 'Encontramos imagenes similares', exact: true });
    await comparison.waitFor();
    await comparison.getByRole('status').filter({ hasText: 'Sin stock' }).waitFor();
    await uploadPage.setViewportSize({ width: 390, height: 844 });
    await comparison.locator('img').evaluateAll((images) => Promise.all(images.map((image) => image.decode())));
    await uploadPage.screenshot({ path: path.join(process.env.TEMP, 'mava-duplicate-link-mobile.png'), animations: 'disabled' });
    const matchLink = comparison.getByRole('link', { name: /^Ir a la imagen/ });
    const targetCode = new URL(await matchLink.getAttribute('href'), base).searchParams.get('cuadro');
    const popup = uploadPage.waitForEvent('popup');
    await matchLink.getByRole('img').click();
    const productPage = await popup;
    await productPage.getByRole('img', { name: `Vista previa de ${targetCode}`, exact: true }).waitFor();
    assert.equal(await productPage.getByRole('img', { name: /^Vista previa de/ }).count(), 1);
    assert.equal(await productPage.getByRole('button', { name: 'Sin stock', exact: true }).last().isDisabled(), true);
    assert.equal(await comparison.isVisible(), true);
    assert.match(await upload.inputValue(), /duplicate-test.png$/);
    await productPage.getByRole('link', { name: 'Ver todo el stock', exact: true }).click();
    await productPage.waitForURL('**/admin/stock');
    assert.equal(await productPage.getByRole('img', { name: /^Vista previa de/ }).count(), products.length);
    await comparison.getByRole('button', { name: 'Cancelar', exact: true }).click();
    assert.equal(uploadRequests, 0);
    await productPage.close();
    await uploadPage.close();
    assert.deepEqual(pageErrors, []);
    console.log('PASS: organization, undo, themes, sticky toolbar, route navigation, drafts/filters preserved, order search/status, loading, login gate, mobile layout and unique keys.');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
