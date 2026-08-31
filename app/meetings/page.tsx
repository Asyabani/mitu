import Link from "next/link";
import { and, desc, gte, ilike, lte } from "drizzle-orm";
import { AudioLines, FileText, Plus, Users } from "lucide-react";
import { z } from "zod";

import { getDb } from "@/db";
import { meetings } from "@/db/schema";
import { MeetingRowActions } from "@/components/meeting-row-actions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { appDayEnd, appDayStart, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function firstString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function loadMeetings({
  q,
  from,
  to,
}: {
  q: string;
  from: string;
  to: string;
}) {
  const db = getDb();

  const conds = [];
  if (q) conds.push(ilike(meetings.title, `%${q}%`));
  // Batas hari dihitung pada zona waktu aplikasi (WIB), bukan zona server.
  if (from) conds.push(gte(meetings.meetingDate, appDayStart(from)));
  if (to) conds.push(lte(meetings.meetingDate, appDayEnd(to)));

  return Promise.all([
    db.query.meetings.findMany({
      where: conds.length > 0 ? and(...conds) : undefined,
      orderBy: [desc(meetings.meetingDate)],
      with: {
        meetingTags: { with: { tag: true } },
        recordings: { columns: { id: true } },
        summary: { columns: { id: true } },
      },
    }),
    db.query.tags.findMany({
      orderBy: (t, { asc }) => [asc(t.name)],
    }),
  ]);
}

// Error state daftar meeting (docs/06 bagian 4.3).
function MeetingsLoadError() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Meeting</h1>
      <div
        role="alert"
        className="flex flex-col items-center gap-4 rounded-xl border border-destructive/30 bg-destructive/10 px-6 py-10 text-center"
      >
        <p className="text-sm font-medium text-destructive">
          Gagal memuat daftar meeting.
        </p>
        <Link
          href="/meetings"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Coba Lagi
        </Link>
      </div>
    </div>
  );
}

export default async function MeetingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = firstString(sp.q).trim();
  const tagParam = firstString(sp.tag);
  const tagId = z.uuid().safeParse(tagParam).success ? tagParam : "";
  const from = DATE_RE.test(firstString(sp.from)) ? firstString(sp.from) : "";
  const to = DATE_RE.test(firstString(sp.to)) ? firstString(sp.to) : "";
  const hasFilter = Boolean(q || tagId || from || to);

  let rows: Awaited<ReturnType<typeof loadMeetings>>[0];
  let allTags: Awaited<ReturnType<typeof loadMeetings>>[1];
  try {
    [rows, allTags] = await loadMeetings({ q, from, to });
  } catch {
    return <MeetingsLoadError />;
  }

  const list = tagId
    ? rows.filter((m) => m.meetingTags.some((mt) => mt.tagId === tagId))
    : rows;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Meeting</h1>
        <Link href="/meetings/new" className={cn(buttonVariants())}>
          <Plus />
          Meeting Baru
        </Link>
      </div>

      {/*
        Input filter bersifat uncontrolled dengan defaultValue dari query string.
        Saat navigasi mengubah nilai itu — misalnya menekan "Hapus Filter" —
        React memakai ulang elemen yang sama dan Base UI memperingatkan
        defaultValue berubah setelah inisialisasi. key ini memaksa form
        di-mount ulang sehingga tiap set filter mendapat input yang segar.
      */}
      <form
        key={`${q}|${tagId}|${from}|${to}`}
        method="get"
        action="/meetings"
        className="flex flex-wrap items-center gap-2"
      >
        <Input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Cari judul…"
          aria-label="Cari judul"
          className="w-full sm:w-56"
        />
        <select
          name="tag"
          defaultValue={tagId}
          aria-label="Filter tag"
          className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        >
          <option value="">Semua tag</option>
          {allTags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </select>
        <Input
          type="date"
          name="from"
          defaultValue={from}
          aria-label="Dari tanggal"
          className="w-38"
        />
        <Input
          type="date"
          name="to"
          defaultValue={to}
          aria-label="Sampai tanggal"
          className="w-38"
        />
        <Button type="submit" variant="outline">
          Terapkan
        </Button>
        {hasFilter && (
          <Link
            href="/meetings"
            className={cn(buttonVariants({ variant: "ghost" }))}
          >
            Hapus Filter
          </Link>
        )}
      </form>

      {list.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-14 text-center">
          <p className="text-sm text-muted-foreground">
            {hasFilter
              ? "Tidak ada meeting yang cocok dengan filter."
              : "Belum ada meeting."}
          </p>
          {hasFilter ? (
            <Link
              href="/meetings"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              Hapus Filter
            </Link>
          ) : (
            <Link href="/meetings/new" className={cn(buttonVariants())}>
              <Plus />
              Meeting Baru
            </Link>
          )}
        </div>
      ) : (
        <>
          {/* Tabel untuk layar besar */}
          <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Judul</TableHead>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Peserta</TableHead>
                  <TableHead>Tag</TableHead>
                  <TableHead>Lampiran</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((meeting) => (
                  <TableRow key={meeting.id}>
                    <TableCell className="max-w-72">
                      <Link
                        href={`/meetings/${meeting.id}`}
                        className="font-medium underline-offset-2 hover:underline"
                      >
                        {meeting.title}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDate(meeting.meetingDate)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {meeting.participants.length > 0
                        ? `${meeting.participants.length} orang`
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {meeting.meetingTags.map((mt) => (
                          <Badge key={mt.tagId} variant="outline">
                            #{mt.tag.name}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        {meeting.recordings.length > 0 && (
                          <span
                            className="inline-flex items-center gap-1 text-xs"
                            title="Ada rekaman"
                          >
                            <AudioLines className="size-3.5" />
                            Rekaman
                          </span>
                        )}
                        {meeting.summary && (
                          <span
                            className="inline-flex items-center gap-1 text-xs"
                            title="Ada ringkasan"
                          >
                            <FileText className="size-3.5" />
                            Ringkasan
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <MeetingRowActions
                        meetingId={meeting.id}
                        meetingTitle={meeting.title}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Kartu untuk layar kecil */}
          <div className="flex flex-col gap-3 md:hidden">
            {list.map((meeting) => (
              <div key={meeting.id} className="relative">
                <Link href={`/meetings/${meeting.id}`}>
                  <Card className="transition-colors hover:bg-muted/50">
                  <CardContent className="flex flex-col gap-2 p-4">
                    <div className="flex items-start justify-between gap-2 pr-9">
                      <span className="font-medium">{meeting.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatDate(meeting.meetingDate)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {meeting.participants.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3.5" />
                          {meeting.participants.length} orang
                        </span>
                      )}
                      {meeting.recordings.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <AudioLines className="size-3.5" />
                          Rekaman
                        </span>
                      )}
                      {meeting.summary && (
                        <span className="inline-flex items-center gap-1">
                          <FileText className="size-3.5" />
                          Ringkasan
                        </span>
                      )}
                    </div>
                    {meeting.meetingTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {meeting.meetingTags.map((mt) => (
                          <Badge key={mt.tagId} variant="outline">
                            #{mt.tag.name}
                          </Badge>
                        ))}
                      </div>
                    )}
                    </CardContent>
                  </Card>
                </Link>
                {/* Di luar Link: klik menu tidak boleh ikut membuka meeting. */}
                <div className="absolute right-2 top-2">
                  <MeetingRowActions
                    meetingId={meeting.id}
                    meetingTitle={meeting.title}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
