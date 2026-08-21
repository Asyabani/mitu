import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { meetings, recordings, transcripts } from "@/db/schema";
import { appDayEnd, appDayStart } from "@/lib/format";
import type { z } from "zod";
import type { searchQuerySchema } from "@/lib/validators";

export type SearchParams = z.infer<typeof searchQuerySchema>;

export type SearchResultItem = {
  type: "meeting" | "transcript";
  meetingId: string;
  title: string;
  meetingDate: string; // ISO 8601
  snippet: string;
  rank: number;
};

const HEADLINE_OPTS = "MaxWords=30, MinWords=10, MaxFragments=2";

function meetingFilters(params: SearchParams): SQL[] {
  const filters: SQL[] = [];
  // Batas hari pada zona waktu aplikasi (WIB), bukan UTC.
  if (params.from) {
    filters.push(
      gte(meetings.meetingDate, appDayStart(params.from)) as unknown as SQL,
    );
  }
  if (params.to) {
    filters.push(
      lte(meetings.meetingDate, appDayEnd(params.to)) as unknown as SQL,
    );
  }
  if (params.tag) {
    filters.push(
      sql`exists (select 1 from meeting_tags mt join tags t on t.id = mt.tag_id where mt.meeting_id = ${meetings.id} and t.name = ${params.tag})`,
    );
  }
  return filters;
}

// Pencarian gabungan meetings + transcripts (docs/04 bagian 3.x GET /api/search).
// tsvector konfigurasi 'simple' + fallback ILIKE (pg_trgm) untuk substring match.
export async function searchAll(
  params: SearchParams,
): Promise<SearchResultItem[]> {
  const db = getDb();
  const q = params.q;
  const tsquery = sql`websearch_to_tsquery('simple', ${q})`;
  const like = `%${q}%`;
  const filters = meetingFilters(params);

  const meetingRows = await db
    .select({
      meetingId: meetings.id,
      title: meetings.title,
      meetingDate: meetings.meetingDate,
      snippet: sql<string>`ts_headline('simple', coalesce(${meetings.notesMd}, ${meetings.title}), ${tsquery}, ${HEADLINE_OPTS})`,
      rank: sql<number>`ts_rank(${meetings.search}, ${tsquery})`,
    })
    .from(meetings)
    .where(
      and(
        sql`(${meetings.search} @@ ${tsquery} or ${meetings.title} ilike ${like})`,
        ...filters,
      ),
    )
    // Urutkan sebelum LIMIT — tanpa ini hasil ber-rank tertinggi bisa terbuang.
    .orderBy(desc(sql`ts_rank(${meetings.search}, ${tsquery})`))
    .limit(50);

  const transcriptRows = await db
    .select({
      meetingId: meetings.id,
      title: meetings.title,
      meetingDate: meetings.meetingDate,
      snippet: sql<string>`ts_headline('simple', ${transcripts.text}, ${tsquery}, ${HEADLINE_OPTS})`,
      rank: sql<number>`ts_rank(${transcripts.search}, ${tsquery})`,
    })
    .from(transcripts)
    .innerJoin(recordings, eq(transcripts.recordingId, recordings.id))
    .innerJoin(meetings, eq(recordings.meetingId, meetings.id))
    .where(
      and(
        sql`(${transcripts.search} @@ ${tsquery} or ${transcripts.text} ilike ${like})`,
        ...filters,
      ),
    )
    .orderBy(desc(sql`ts_rank(${transcripts.search}, ${tsquery})`))
    .limit(50);

  const results: SearchResultItem[] = [
    ...meetingRows.map((r) => ({
      type: "meeting" as const,
      meetingId: r.meetingId,
      title: r.title,
      meetingDate: r.meetingDate.toISOString(),
      snippet: r.snippet,
      rank: Number(r.rank) || 0,
    })),
    ...transcriptRows.map((r) => ({
      type: "transcript" as const,
      meetingId: r.meetingId,
      title: r.title,
      meetingDate: r.meetingDate.toISOString(),
      snippet: r.snippet,
      rank: Number(r.rank) || 0,
    })),
  ];

  results.sort((a, b) => b.rank - a.rank);
  return results.slice(0, 50);
}
