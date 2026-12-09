import { isAdminRequest } from "@/lib/adminAuth";
import { createOutlet, listOutlet, OutletError, updateOutlet, validateOutletDetails } from "@/lib/outlet";

export const runtime = "nodejs";

async function handle(request: Request, action: () => Promise<unknown>) {
  if (!isAdminRequest(request)) return Response.json({ error: "No autorizado." }, { status: 401 });
  try { return Response.json(await action(), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) {
    return Response.json({ error: error instanceof OutletError ? error.message : "No se pudo procesar el producto." },
      { status: error instanceof OutletError ? error.status : 500 });
  }
}
export async function GET(request: Request) {
  return handle(request, async () => ({ products: await listOutlet() }));
}
export async function POST(request: Request) {
  return handle(request, async () => ({ product: await createOutlet(await request.formData()) }));
}
export async function PATCH(request: Request) {
  return handle(request, async () => {
    const body = await request.json();
    return { product: await updateOutlet(body.id, validateOutletDetails(body.title, body.price)) };
  });
}
export async function DELETE(request: Request) {
  return handle(request, async () => {
    const body = await request.json();
    await updateOutlet(body.id, { active: false });
    return { ok: true };
  });
}
