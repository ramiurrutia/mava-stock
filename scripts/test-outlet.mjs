import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import ts from "typescript";

const calls = [];
let failInsert = false;
const row = { id: randomUUID(), title: "Cuadro de prueba", price: 45000, storage_path: "outlet/photo.jpg" };
function load(file, require) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, { exports, require, Buffer, File, Response, process: { env: { SUPABASE_URL: "https://test.invalid", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" } },
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      if (failInsert && options.method === "POST" && url.includes("/rest/")) return Response.json({ code: "PGRST205" }, { status: 404 });
      return Response.json(url.includes("/rest/") ? [row] : {});
    } });
  return exports;
}
const lib = load("lib/outlet.ts", () => ({ randomUUID }));
for (const price of [0, -1, "", "12abc", 1.5, 1000000001]) assert.throws(() => lib.validateOutletDetails("Cuadro", price));
assert.throws(() => lib.validateOutletDetails(" ", 100));
assert.equal(lib.validateOutletDetails(" Cuadro ", "45000").price, 45000);
const form = new FormData();
form.set("title", "Cuadro"); form.set("price", "45000");
form.set("image", new File(["not a photo"], "test.jpg", { type: "image/jpeg" }));
await assert.rejects(lib.createOutlet(form));
assert.equal(calls.length, 0);
form.set("image", new File([readFileSync("public/mava-social.png")], "test.png", { type: "image/png" }));
await lib.createOutlet(form);
assert.equal(calls[0].method, "POST");
assert.ok(calls[0].url.includes("/outlet/"));
assert.equal(JSON.parse(calls[1].body).price, 45000);
calls.length = 0; failInsert = true;
await assert.rejects(lib.createOutlet(form), /outlet.sql/);
assert.equal(calls.at(-1).method, "DELETE", "Failed inserts clean up the newly uploaded photo");
failInsert = false;
const products = await lib.listOutlet();
assert.ok(products[0].imageUrl.includes("/object/public/sources/outlet/"));
await assert.rejects(lib.updateOutlet("bad-id", { active: false }));
await lib.updateOutlet(row.id, { active: false });
assert.equal(JSON.parse(calls.at(-1).body).active, false);
const api = load("app/api/admin/outlet/route.ts", (id) => id.includes("adminAuth") ? { isAdminRequest: () => false } : lib);
for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
  const before = calls.length;
  const response = await api[method](new Request("http://localhost/api/admin/outlet"));
  assert.equal(response.status, 401);
  assert.equal(calls.length, before);
}
console.log("PASS: validation, photo checks, upload, cleanup, listing, retirement and authorization.");
