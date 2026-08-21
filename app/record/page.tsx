import type { Metadata } from "next";
import { desc } from "drizzle-orm";

import { Recorder } from "@/components/recorder";
import { getDb } from "@/db";
import { meetings } from "@/db/schema";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rekam Cepat",
};

export default async function RecordPage() {
  const db = getDb();
  const recentMeetings = await db
    .select({
      id: meetings.id,
      title: meetings.title,
      meetingDate: meetings.meetingDate,
    })
    .from(meetings)
    .orderBy(desc(meetings.meetingDate))
    .limit(20);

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
        meetings={recentMeetings.map((m) => ({
          id: m.id,
          title: m.title,
          meetingDate: m.meetingDate.toISOString(),
        }))}
      />
    </div>
  );
}
