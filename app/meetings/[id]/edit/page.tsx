import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@/db";
import { meetings } from "@/db/schema";
import { MeetingDeleteButton } from "@/components/meeting-delete-button";
import {
  MeetingForm,
  type MeetingFormInitialData,
} from "@/components/meeting-form";
import { Separator } from "@/components/ui/separator";

export const dynamic = "force-dynamic";

// Sufiks "— Mitu" ditambahkan otomatis oleh title.template di root layout.
export const metadata = { title: "Edit Meeting" };

export default async function EditMeetingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const db = getDb();
  const [meeting, allTags] = await Promise.all([
    db.query.meetings.findFirst({
      where: eq(meetings.id, id),
      with: { meetingTags: { with: { tag: true } } },
    }),
    db.query.tags.findMany({
      orderBy: (t, { asc }) => [asc(t.name)],
    }),
  ]);
  if (!meeting) notFound();

  const initial: MeetingFormInitialData = {
    id: meeting.id,
    title: meeting.title,
    meetingDate: meeting.meetingDate.toISOString(),
    location: meeting.location,
    participants: meeting.participants,
    agenda: meeting.agenda,
    notesMd: meeting.notesMd,
    tags: meeting.meetingTags.map((mt) => ({
      id: mt.tag.id,
      name: mt.tag.name,
    })),
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit Meeting</h1>
      <MeetingForm
        initial={initial}
        tagSuggestions={allTags.map((tag) => tag.name)}
      />

      <Separator />

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-destructive">
          Zona berbahaya
        </h2>
        <p className="text-sm text-muted-foreground">
          Menghapus meeting ikut menghapus rekaman, transkrip, ringkasan, dan
          action items terkait.
        </p>
        <div>
          <MeetingDeleteButton meetingId={meeting.id} />
        </div>
      </section>
    </div>
  );
}
