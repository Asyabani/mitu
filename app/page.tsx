import Link from "next/link";
import { and, asc, count, desc, eq, gte, lt, sum } from "drizzle-orm";
import {
  ArrowRight,
  AudioLines,
  Circle,
  Mic,
  NotebookPen,
  Plus,
} from "lucide-react";

import { getDb } from "@/db";
import { actionItems, meetings, recordings } from "@/db/schema";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { appDayStart, formatDate, todayIsoDateApp } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const HOURS_FMT = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

async function loadDashboard() {
  const db = getDb();
  // Batas bulan dihitung pada zona waktu aplikasi (WIB) — di Vercel, zona
  // server adalah UTC sehingga new Date(y, m, 1) bergeser 7 jam.
  const [yearStr, monthStr] = todayIsoDateApp().split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const monthStart = appDayStart(`${yearStr}-${monthStr}-01`);
  const nextMonthStart = appDayStart(
    month === 12
      ? `${year + 1}-01-01`
      : `${yearStr}-${String(month + 1).padStart(2, "0")}-01`,
  );

  const [
    recentMeetings,
    openItems,
    [meetingsThisMonth],
    [openItemsCount],
    [recordingStats],
  ] = await Promise.all([
    db.query.meetings.findMany({
      orderBy: [desc(meetings.meetingDate)],
      limit: 5,
      with: {
        meetingTags: { with: { tag: true } },
        recordings: { columns: { id: true } },
      },
    }),
    db.query.actionItems.findMany({
      where: eq(actionItems.status, "open"),
      orderBy: [asc(actionItems.dueDate), desc(actionItems.createdAt)],
      limit: 8,
      with: { meeting: { columns: { id: true, title: true } } },
    }),
    db
      .select({ value: count() })
      .from(meetings)
      .where(
        and(
          gte(meetings.meetingDate, monthStart),
          lt(meetings.meetingDate, nextMonthStart),
        ),
      ),
    db
      .select({ value: count() })
      .from(actionItems)
      .where(eq(actionItems.status, "open")),
    db
      .select({ total: count(), seconds: sum(recordings.durationSeconds) })
      .from(recordings),
  ]);

  return {
    recentMeetings,
    openItems,
    stats: {
      meetingsThisMonth: meetingsThisMonth?.value ?? 0,
      openActionItems: openItemsCount?.value ?? 0,
      totalRecordings: recordingStats?.total ?? 0,
      totalRecordingSeconds: Number(recordingStats?.seconds ?? 0),
    },
  };
}

type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;

function todayIsoDate(): string {
  return todayIsoDateApp();
}

function PageHeader() {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">
        Dashboard
      </h1>
      <p className="text-sm text-muted-foreground">
        Ringkasan meeting terbaru dan action item yang harus dikerjakan.
      </p>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-5 rounded-xl border border-dashed px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <NotebookPen className="size-6 text-muted-foreground" aria-hidden="true" />
      </span>
      <div className="max-w-sm">
        <p className="font-medium">
          Belum ada meeting. Mulai dengan menulis catatan atau merekam.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Meeting, rekaman, dan action item kamu akan tampil di sini.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/meetings/new" className={cn(buttonVariants())}>
          <Plus aria-hidden="true" />
          Meeting Baru
        </Link>
        <Link
          href="/record"
          className={cn(buttonVariants({ variant: "destructive" }))}
        >
          <Mic aria-hidden="true" />
          Rekam
        </Link>
      </div>
    </div>
  );
}

function StatsRow({ stats }: { stats: DashboardData["stats"] }) {
  const hours =
    stats.totalRecordingSeconds > 0
      ? `${HOURS_FMT.format(stats.totalRecordingSeconds / 3600)} jam audio`
      : "Belum ada durasi tercatat";

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Card size="sm">
        <CardHeader>
          <CardDescription>Meeting bulan ini</CardDescription>
          <CardTitle className="text-2xl tabular-nums">
            {stats.meetingsThisMonth}
          </CardTitle>
        </CardHeader>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardDescription>Action item open</CardDescription>
          <CardTitle className="text-2xl tabular-nums">
            {stats.openActionItems}
          </CardTitle>
        </CardHeader>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardDescription>Total rekaman</CardDescription>
          <CardTitle className="text-2xl tabular-nums">
            {stats.totalRecordings}
          </CardTitle>
          <CardDescription className="text-xs">{hours}</CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}

function RecentMeetings({
  items,
}: {
  items: DashboardData["recentMeetings"];
}) {
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle>Meeting Terbaru</CardTitle>
        <CardAction>
          <Link
            href="/meetings"
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
          >
            Lihat semua
            <ArrowRight aria-hidden="true" />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0">
        <ul className="divide-y">
          {items.map((meeting) => {
            const tagNames = meeting.meetingTags.map((mt) => mt.tag.name);
            return (
              <li key={meeting.id}>
                <Link
                  href={`/meetings/${meeting.id}`}
                  className="flex min-h-11 items-center gap-3 px-(--card-spacing) py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {meeting.title}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDate(meeting.meetingDate)}
                    </p>
                  </div>
                  {tagNames.slice(0, 2).map((name) => (
                    <Badge key={name} variant="secondary">
                      {name}
                    </Badge>
                  ))}
                  {tagNames.length > 2 && (
                    <Badge variant="outline">+{tagNames.length - 2}</Badge>
                  )}
                  {meeting.recordings.length > 0 && (
                    <span
                      className="text-muted-foreground"
                      title="Ada rekaman"
                    >
                      <AudioLines className="size-4" aria-hidden="true" />
                      <span className="sr-only">Ada rekaman</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function OpenActionItems({ items }: { items: DashboardData["openItems"] }) {
  const today = todayIsoDate();

  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle>Action Items Open</CardTitle>
        <CardDescription>
          Dari semua meeting, diurutkan berdasarkan tenggat.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {items.length === 0 ? (
          <p className="px-(--card-spacing) py-6 text-center text-sm text-muted-foreground">
            Belum ada action item.
          </p>
        ) : (
          <ul className="divide-y">
            {items.map((item) => {
              const overdue = item.dueDate !== null && item.dueDate < today;
              return (
                <li key={item.id}>
                  <Link
                    href={`/meetings/${item.meetingId}`}
                    className="flex min-h-11 items-start gap-3 px-(--card-spacing) py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                  >
                    <Circle
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {item.description}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                        <span className="truncate">{item.meeting.title}</span>
                        {item.assignee && <span>· {item.assignee}</span>}
                        {item.dueDate && (
                          <span
                            className={
                              overdue
                                ? "font-medium text-destructive"
                                : undefined
                            }
                          >
                            · Tenggat {formatDate(item.dueDate)}
                          </span>
                        )}
                      </p>
                    </div>
                    {item.source === "ai" && (
                      <Badge variant="secondary">AI</Badge>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  let data: DashboardData;
  try {
    data = await loadDashboard();
  } catch {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader />
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-xl border border-destructive/30 bg-destructive/10 px-6 py-10 text-center"
        >
          <p className="text-sm font-medium text-destructive">
            Gagal memuat dashboard.
          </p>
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Coba Lagi
          </Link>
        </div>
      </div>
    );
  }

  if (data.recentMeetings.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader />
        <EmptyState />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader />
      <StatsRow stats={data.stats} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <RecentMeetings items={data.recentMeetings} />
        <OpenActionItems items={data.openItems} />
      </div>
    </div>
  );
}
