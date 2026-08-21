import { NextResponse, type NextRequest } from "next/server";
import { searchQuerySchema } from "@/lib/validators";
import { searchAll } from "@/lib/search";

export const dynamic = "force-dynamic";

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

// GET /api/search — docs/04 bagian 3.6.
// Pencarian full-text gabungan meetings + transcripts via lib/search.ts.
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const parsed = searchQuerySchema.safeParse({
    q: sp.get("q") ?? undefined,
    tag: sp.get("tag") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
  });
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "query"}: ${issue.message}`)
      .join("; ");
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `Parameter pencarian tidak valid — ${detail}`,
    );
  }

  try {
    const results = await searchAll(parsed.data);
    return NextResponse.json({ query: parsed.data.q, results });
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Query pencarian gagal");
  }
}
