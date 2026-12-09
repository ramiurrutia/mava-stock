import { listOutlet } from "@/lib/outlet";

export async function GET() {
  try {
    return Response.json({ products: await listOutlet() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "No se pudo cargar Outlet. Intenta nuevamente." }, { status: 503 });
  }
}
