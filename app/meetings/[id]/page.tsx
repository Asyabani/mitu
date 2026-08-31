import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { CalendarDays, MapPin, Pencil } from "lucide-react";
import { z } from "zod";

import { getDb } from "@/db";
import { meetings } from "@/db/schema";
import {
  MeetingDetailTabs,
  type MeetingDetailData,
} from "@/components/meeting-detail-tabs";
import { Badge } from "@/components/ui/badge";
import { MeetingDeleteButton } from "@/components/meeting-delete-button";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function MeetingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const db = getDb();
  const meeting = await db.query.meetings.findFirst({
    where: eq(meetings.id, id),
    with: {
      meetingTags: { with: { tag: true } },
      recordings: {
        with: { transcript: true },
        orderBy: (r, { asc }) => [asc(r.createdAt)],
      },
      summary: true,
      actionItems: {
        orderBy: (a, { asc }) => [asc(a.createdAt)],
      },
    },
  });
  if (!meeting) notFound();

  const data: MeetingDetailData = {
    id: meeting.id,
    title: meeting.title,
    meetingDate: meeting.meetingDate.toISOString(),
    location: meeting.location,
    participants: meeting.participants,
    agenda: meeting.agenda,
    notesMd: meeting.notesMd,
    recordings: meeting.recordings.map((recording) => ({
      id: recording.id,
      status: recording.status,
      mimeType: recording.mimeType,
      sizeBytes: recording.sizeBytes,
      durationSeconds: recording.durationSeconds,
      errorMessage: recording.errorMessage,
      createdAt: recording.createdAt.toISOString(),
      transcript: recording.transcript
        ? {
            id: recording.transcript.id,
            language: recording.transcript.language,
            text: recording.transcript.text,
            segments: recording.transcript.segments,
          }
        : null,
    })),
    summary: meeting.summary
      ? {
          summaryMd: meeting.summary.summaryMd,
          decisions: meeting.summary.decisions,
          model: meeting.summary.model,
          updatedAt: meeting.summary.updatedAt?.toISOString() ?? null,
        }
      : null,
    actionItems: meeting.actionItems.map((item) => ({
      id: item.id,
      description: item.description,
      assignee: item.assignee,
      dueDate: item.dueDate,
      status: item.status,
      source: item.source,
    })),
  };

  const initialTab = typeof sp.tab === "string" ? sp.tab : undefined;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-4 sm:p-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {meeting.title}
          </h1>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={`/meetings/${meeting.id}/edit`}
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <Pencil />
              Edit
            </Link>
            <MeetingDeleteButton meetingId={meeting.id} variant="outline" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4" />
            {formatDateTime(meeting.meetingDate)}
          </span>
          {meeting.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" />
              {meeting.location}
            </span>
          )}
        </div>
        {(meeting.participants.length > 0 ||
          meeting.meetingTags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {meeting.participants.map((name) => (
              <Badge key={name} variant="secondary">
                {name}
              </Badge>
            ))}
            {meeting.meetingTags.map((mt) => (
              <Badge key={mt.tagId} variant="outline">
                #{mt.tag.name}
              </Badge>
            ))}
          </div>
        )}
        {meeting.agenda && (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground">
            {meeting.agenda}
          </p>
        )}
      </header>

      <MeetingDetailTabs meeting={data} initialTab={initialTab} />
    </div>
  );
}
