import { asc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { meetingTags, tags } from "@/db/schema";
import { SettingsLanguage } from "@/components/settings-language";
import { SettingsTags } from "@/components/settings-tags";

export const dynamic = "force-dynamic";

export const metadata = {
  // Sufiks "— Mitu" ditambahkan otomatis oleh title.template di root layout.
  title: "Pengaturan",
};

export default async function SettingsPage() {
  const db = getDb();
  const tagRows = await db
    .select({
      id: tags.id,
      name: tags.name,
      meetingCount: sql<number>`cast(count(${meetingTags.meetingId}) as int)`,
    })
    .from(tags)
    .leftJoin(meetingTags, eq(meetingTags.tagId, tags.id))
    .groupBy(tags.id, tags.name)
    .orderBy(asc(tags.name));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Pengaturan</h1>
        <p className="text-sm text-muted-foreground">
          Preferensi aplikasi dan pengelolaan tag.
        </p>
      </div>

      <SettingsLanguage />
      <SettingsTags tags={tagRows} />
    </div>
  );
}
