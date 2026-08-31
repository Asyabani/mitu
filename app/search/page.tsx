import Link from "next/link";
import { FileText, Mic, Search, SearchX } from "lucide-react";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { tags } from "@/db/schema";
import { searchAll, type SearchResultItem } from "@/lib/search";
import { searchQuerySchema } from "@/lib/validators";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata = {
  // Sufiks "— Mitu" ditambahkan otomatis oleh title.template di root layout.
  title: "Pencarian",
};

// Snippet ts_headline mengandung markup <b>…</b> dari Postgres. Escape semua
// HTML lalu kembalikan hanya pasangan tag <b>/</b> agar aman dirender.
function sanitizeSnippet(snippet: string): string {
  const escaped = snippet
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
  return escaped.replaceAll("&lt;b&gt;", "<b>").replaceAll("&lt;/b&gt;", "</b>");
}

function firstValue(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string") return undefined;
  const trimmed = s.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

type SearchPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const sp = await searchParams;
  const raw = {
    q: firstValue(sp.q),
    tag: firstValue(sp.tag),
    from: firstValue(sp.from),
    to: firstValue(sp.to),
  };

  let tagOptions: { id: string; name: string }[] = [];
  try {
    tagOptions = await getDb()
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .orderBy(asc(tags.name));
  } catch {
    // Filter tag tetap kosong bila query gagal; pencarian utama tetap jalan.
  }

  const parsed = searchQuerySchema.safeParse(raw);
  let results: SearchResultItem[] | null = null;
  let searchFailed = false;
  // Parameter tidak lolos validasi (praktisnya: from/to bukan tanggal ISO).
  // Tanpa cabang sendiri, halaman diam-diam menampilkan "tidak ada hasil".
  const invalidParams = !parsed.success;

  if (parsed.success) {
    try {
      results = await searchAll(parsed.data);
    } catch {
      searchFailed = true;
    }
  }

  const hasQuery = raw.q !== undefined;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Pencarian</h1>
        <p className="text-sm text-muted-foreground">
          Temukan kembali informasi di judul, catatan, dan transkrip meeting.
        </p>
      </div>

      {/* Alasan key: lihat catatan yang sama di app/meetings/page.tsx. */}
      <form
        key={`${raw.q ?? ""}|${raw.tag ?? ""}|${raw.from ?? ""}|${raw.to ?? ""}`}
        action="/search"
        method="get"
        className="flex flex-col gap-3"
      >
        <div className="flex items-center gap-2">
          <Input
            type="search"
            name="q"
            defaultValue={raw.q ?? ""}
            placeholder="Cari di judul, catatan, dan transkrip…"
            aria-label="Kata kunci pencarian"
            autoFocus
            className="h-10 text-base"
          />
          <Button type="submit" size="lg" className="h-10">
            <Search />
            Cari
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="search-tag" className="text-xs text-muted-foreground">
              Tag
            </Label>
            <select
              id="search-tag"
              name="tag"
              defaultValue={raw.tag ?? ""}
              className="h-8 min-w-36 rounded-lg border border-input bg-transparent px-2 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="">Semua tag</option>
              {tagOptions.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="search-from" className="text-xs text-muted-foreground">
              Dari tanggal
            </Label>
            <Input
              id="search-from"
              type="date"
              name="from"
              defaultValue={raw.from ?? ""}
              className="w-40"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="search-to" className="text-xs text-muted-foreground">
              Sampai tanggal
            </Label>
            <Input
              id="search-to"
              type="date"
              name="to"
              defaultValue={raw.to ?? ""}
              className="w-40"
            />
          </div>
        </div>
      </form>

      {!hasQuery ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-16 text-center">
          <Search className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            Cari di judul, catatan, dan transkrip.
          </p>
        </div>
      ) : invalidParams ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          <p className="text-sm text-destructive">
            Filter tanggal tidak valid. Perbaiki tanggal lalu cari lagi.
          </p>
          <Link
            href={`/search?q=${encodeURIComponent(raw.q ?? "")}`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Cari Tanpa Filter Tanggal
          </Link>
        </div>
      ) : searchFailed ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          <p className="text-sm text-destructive">Pencarian gagal. Coba lagi.</p>
          <Link
            href={buildRetryHref(raw)}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Coba Lagi
          </Link>
        </div>
      ) : results && results.length > 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {results.length} hasil untuk &quot;{raw.q}&quot;
          </p>
          {results.map((item, i) => (
            <SearchResultCard key={`${item.type}-${item.meetingId}-${i}`} item={item} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-16 text-center">
          <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium">
            Tidak ada hasil untuk &quot;{raw.q}&quot;.
          </p>
          <p className="text-sm text-muted-foreground">
            Coba kata kunci lain atau longgarkan filter tag dan tanggal.
          </p>
        </div>
      )}
    </div>
  );
}

function buildRetryHref(raw: {
  q?: string;
  tag?: string;
  from?: string;
  to?: string;
}): string {
  const params = new URLSearchParams();
  if (raw.q) params.set("q", raw.q);
  if (raw.tag) params.set("tag", raw.tag);
  if (raw.from) params.set("from", raw.from);
  if (raw.to) params.set("to", raw.to);
  return `/search?${params.toString()}`;
}

function SearchResultCard({ item }: { item: SearchResultItem }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {item.type === "meeting" ? (
            <Badge variant="secondary">
              <FileText aria-hidden="true" />
              Meeting
            </Badge>
          ) : (
            <Badge variant="outline">
              <Mic aria-hidden="true" />
              Transkrip
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {formatDate(item.meetingDate)}
          </span>
        </div>
        <Link
          href={`/meetings/${item.meetingId}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {item.title}
        </Link>
        <p
          className="text-sm text-muted-foreground [&_b]:rounded-xs [&_b]:bg-primary/15 [&_b]:px-0.5 [&_b]:font-semibold [&_b]:text-foreground"
          dangerouslySetInnerHTML={{ __html: sanitizeSnippet(item.snippet) }}
        />
      </CardContent>
    </Card>
  );
}
