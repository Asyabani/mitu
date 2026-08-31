import { getDb } from "@/db";
import { MeetingForm } from "@/components/meeting-form";

export const dynamic = "force-dynamic";

// Sufiks "— Mitu" ditambahkan otomatis oleh title.template di root layout.
export const metadata = { title: "Meeting Baru" };

export default async function NewMeetingPage() {
  const db = getDb();
  const allTags = await db.query.tags.findMany({
    orderBy: (t, { asc }) => [asc(t.name)],
  });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Meeting Baru</h1>
      <MeetingForm tagSuggestions={allTags.map((tag) => tag.name)} />
    </div>
  );
}
