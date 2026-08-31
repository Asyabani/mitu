import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { Recorder } from "@/components/recorder";
import { getDb } from "@/db";
import { meetings } from "@/db/schema";
import { storageDriver } from "@/lib/storage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rekam Cepat",
};

const meetingColumns = {
  id: meetings.id,
  title: meetings.title,
  meetingDate: meetings.meetingDate,
};

export default async function RecordPage({
  searchParams,
}: {
  searchParams: Promise<{ meetingId?: string }>;
}) {
  const { meetingId } = await searchParams;
  const requestedId = z.uuid().safeParse(meetingId).success
    ? (meetingId as string)
    : null;

  const db = getDb();
  const recentMeetings = await db
    .select(meetingColumns)
    .from(meetings)
    .orderBy(desc(meetings.meetingDate))
    .limit(20);

  // Konteks "Rekam untuk Meeting Ini" (?meetingId=) — pastikan meeting itu
  // ada di daftar opsi walau bukan salah satu dari 20 terbaru.
  let options = recentMeetings;
  if (requestedId && !options.some((m) => m.id === requestedId)) {
    const extra = await db
      .select(meetingColumns)
      .from(meetings)
      .where(eq(meetings.id, requestedId))
      .limit(1);
    options = [...extra, ...options];
  }
  const initialMeetingId = options.some((m) => m.id === requestedId)
    ? requestedId
    : null;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Rekam Cepat</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Rekam meeting sekarang; transkrip dibuat otomatis setelah rekaman
          selesai diunggah.
        </p>
      </div>
      <Recorder
        meetings={options.map((m) => ({
          id: m.id,
          title: m.title,
          meetingDate: m.meetingDate.toISOString(),
        }))}
        initialMeetingId={initialMeetingId}
        storageDriver={storageDriver()}
      />
    </div>
  );
}
