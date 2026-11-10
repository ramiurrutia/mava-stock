import { isAdminRequest } from "@/lib/adminAuth";
import { getCatalogProducts } from "@/lib/catalogProducts";
import { saveMeasureOrganization, OrganizationConflictError } from "@/lib/catalogOrganization";
import { organizationMeasures, validateMeasureOrganization } from "@/data/catalog-organization";
import type { ProductMeasureCode } from "@/data/products";

export async function PUT(request: Request) {
  if (!isAdminRequest(request)) return Response.json({ error: "No autorizado" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!organizationMeasures.includes(body?.measureCode as ProductMeasureCode)) {
    return Response.json({ error: "Medida invalida" }, { status: 400 });
  }
  let data;
  try { data = validateMeasureOrganization(body?.organization); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Datos invalidos" }, { status: 400 }); }
  try {
    const products = await getCatalogProducts();
    const byCode = new Map(products.map((product) => [product.code, product]));
    if (Object.keys(data.assignments).some((code) => byCode.has(code) && byCode.get(code)?.measureCode !== body.measureCode)) {
      return Response.json({ error: "Solo podes asignar cuadros de esta medida." }, { status: 400 });
    }
    // Deleted images are not resurrected by a previously saved assignment.
    data.assignments = Object.fromEntries(Object.entries(data.assignments).filter(([code]) => byCode.has(code)));
    const organization = await saveMeasureOrganization(body.measureCode, data);
    return Response.json({ organization });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No se pudieron guardar las tematicas." },
      { status: error instanceof OrganizationConflictError ? 409 : 503 });
  }
}
