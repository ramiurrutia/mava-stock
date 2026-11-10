import { getCatalogOrganization } from "@/lib/catalogOrganization";

export async function GET() {
  try {
    return Response.json({ organization: await getCatalogOrganization() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "No se pudieron cargar las tematicas." }, { status: 503 });
  }
}
