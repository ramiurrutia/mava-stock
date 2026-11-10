import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(filename, aliases = {}, context = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(`../${filename}`, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: (id) => aliases[id] ?? require(id),
    Response, Request, Headers, console, ...context });
  return exports;
}
const model = load("data/catalog-organization.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));
const data = { themes: [{ id: "landscape", name: "Paisajes" }, { id: "flowers", name: "Flores" }],
  assignments: { "XG-001": "landscape", "XG-002": "flowers" }, version: 0 };
const products = ["XG-001", "DNG-001", "XG-002", "XG-003", "DNG-002", "XG-004"].map((code) => ({ code, measureCode: code.split("-")[0] }));

test("bulk moves preserve selection order, identities and slots of other measures", () => {
  const result = model.moveProductBlock(products, "XG", ["XG-004", "XG-002", "DNG-002"], 1);
  assert.deepEqual(plain(result.map((p) => p.code)), ["XG-002", "DNG-001", "XG-004", "XG-001", "DNG-002", "XG-003"]);
  assert.equal(result[0], products[2]);
  assert.equal(result[1], products[1]);
  assert.deepEqual(plain(model.moveProductBlock(products, "XG", ["XG-001", "XG-003"], 999).filter((p) => p.measureCode === "XG").map((p) => p.code)),
    ["XG-002", "XG-004", "XG-001", "XG-003"]);
  assert.equal(model.moveProductBlock(products, "XG", [], 1), products);
  assert.equal(model.moveProductBlock(products, "XG", ["XG-001"], NaN), products);
  assert.deepEqual(plain(model.moveProductBlock(products, "XG", products.map((p) => p.code), 3)), products);
});

test("renaming and deleting themes never changes product identities", () => {
  const renamed = model.validateMeasureOrganization({ ...data, themes: [{ id: "landscape", name: " Mar y campo " }, data.themes[1]] });
  assert.equal(renamed.themes[0].name, "Mar y campo");
  assert.deepEqual(plain(renamed.assignments), data.assignments);
  const removed = model.removeCatalogTheme(renamed, "landscape");
  assert.deepEqual(plain(removed.assignments), { "XG-002": "flowers" });
  const grouped = model.groupProductsByTheme(products.filter((p) => p.measureCode === "XG"), removed);
  assert.deepEqual(plain(grouped.map((g) => [g.name, g.products.map((p) => p.code)])),
    [["Flores", ["XG-002"]], ["Sin tematica", ["XG-001", "XG-003", "XG-004"]]]);
  assert.equal(model.groupProductsByTheme(products)[0].products[0], products[0]);
});

test("validation rejects duplicate names, orphan assignments, empty names and invalid versions", () => {
  for (const value of [null, {}, { ...data, version: -1 }, { ...data, themes: [{ id: "one", name: " " }] },
    { ...data, themes: [...data.themes, { id: "third", name: " paisajes " }] },
    { ...data, assignments: { "XG-001": "missing" } },
    { ...data, themes: [{ id: "same", name: "Uno" }, { id: "same", name: "Dos" }] }]) {
    assert.throws(() => model.validateMeasureOrganization(value));
  }
});

function remoteHarness() {
  let row;
  const store = load("lib/catalogOrganization.ts", { "@/data/catalog-organization": model }, {
    process: { env: { SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "test" } },
    fetch: async (url, init) => {
      if (!init.method) return Response.json(row ? [row] : []);
      if (init.method === "POST" && row) return Response.json({}, { status: 409 });
      if (init.method === "PATCH" && new URL(url).searchParams.get("version") !== `eq.${row?.version}`) return Response.json([]);
      row = JSON.parse(init.body);
      return Response.json([row]);
    },
  });
  return store;
}

test("Supabase persistence confirms writes and refuses stale versions", async () => {
  const store = remoteHarness();
  const saved = await store.saveMeasureOrganization("XG", data);
  assert.equal(saved.version, 1);
  assert.deepEqual(plain((await store.getCatalogOrganization()).XG.assignments), data.assignments);
  await assert.rejects(store.saveMeasureOrganization("XG", data), store.OrganizationConflictError);
  await store.saveMeasureOrganization("XG", { ...saved, themes: [saved.themes[1], saved.themes[0]] });
  await assert.rejects(store.saveMeasureOrganization("XG", saved), store.OrganizationConflictError);
  assert.equal((await store.getCatalogOrganization()).XG.themes[0].id, "flowers");
});

test("admin endpoint protects writes, checks measure ownership and drops deleted assets", async () => {
  const store = remoteHarness();
  const route = load("app/api/admin/catalog-organization/route.ts", {
    "@/data/catalog-organization": model, "@/lib/catalogOrganization": store,
    "@/lib/adminAuth": { isAdminRequest: (req) => req.headers.get("x-test") === "admin" },
    "@/lib/catalogProducts": { getCatalogProducts: async () => products },
  });
  function request(organization, measureCode = "XG", auth = true) {
    return new Request("https://example.invalid/api/admin/catalog-organization", { method: "PUT",
      headers: { "Content-Type": "application/json", ...(auth ? { "x-test": "admin" } : {}) },
      body: JSON.stringify({ organization, measureCode }) });
  }
  assert.equal((await route.PUT(request(data, "XG", false))).status, 401);
  assert.equal((await route.PUT(request(data, "XXG"))).status, 400);
  assert.equal((await route.PUT(request({ ...data, assignments: { "DNG-001": "flowers" } }))).status, 400);
  const response = await route.PUT(request({ ...data, assignments: { ...data.assignments, "XG-999": "flowers" } }));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).organization.assignments, data.assignments);
  assert.equal((await route.PUT(request(data))).status, 409);
});
