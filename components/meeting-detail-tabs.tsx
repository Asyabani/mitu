"use client";

import * as React from "react";
import Link from "next/link";
import { Mic, Pencil } from "lucide-react";

import {
  MeetingActionItems,
  type MeetingActionItemData,
} from "@/components/meeting-action-items";
import { MeetingMarkdown } from "@/components/meeting-markdown";
import {
  MeetingRecordingItem,
  type MeetingRecordingData,
} from "@/components/meeting-recording-item";
import {
  MeetingSummaryTab,
  type MeetingSummaryData,
} from "@/components/meeting-summary-tab";
import { buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export type MeetingDetailData = {
  id: string;
  title: string;
  meetingDate: string; // ISO 8601
  location: string | null;
  participants: string[];
  agenda: string | null;
  notesMd: string | null;
  recordings: MeetingRecordingData[];
  summary: MeetingSummaryData | null;
  actionItems: MeetingActionItemData[];
};

const TAB_VALUES = [
  "catatan",
  "rekaman",
  "ringkasan",
  "action-items",
] as const;
type TabValue = (typeof TAB_VALUES)[number];

function isTabValue(value: string | undefined): value is TabValue {
  return (
    value !== undefined && (TAB_VALUES as readonly string[]).includes(value)
  );
}

export function MeetingDetailTabs({
  meeting,
  initialTab,
}: {
  meeting: MeetingDetailData;
  initialTab?: string;
}) {
  const [tab, setTab] = React.useState<TabValue>(
    isTabValue(initialTab) ? initialTab : "catatan",
  );

  function handleTabChange(value: unknown) {
    const next = String(value);
    if (!isTabValue(next)) return;
    setTab(next);
    // Simpan tab aktif di query string agar bisa ditautkan (docs/06 5c),
    // tanpa memicu navigasi server.
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  }

  const canSummarize =
    Boolean(meeting.notesMd?.trim()) ||
    meeting.recordings.some((r) => r.transcript !== null);

  return (
    <Tabs value={tab} onValueChange={handleTabChange}>
      <div className="overflow-x-auto">
        <TabsList>
          <TabsTrigger value="catatan">Catatan</TabsTrigger>
          <TabsTrigger value="rekaman">Rekaman &amp; Transkrip</TabsTrigger>
          <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
          <TabsTrigger value="action-items">Action Items</TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="catatan" className="pt-2">
        {meeting.notesMd?.trim() ? (
          <div className="flex flex-col gap-3">
            <div className="flex justify-end">
              <Link
                href={`/meetings/${meeting.id}/edit`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Pencil />
                Edit Catatan
              </Link>
            </div>
            <MeetingMarkdown content={meeting.notesMd} />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">Belum ada catatan.</p>
            <Link
              href={`/meetings/${meeting.id}/edit`}
              className={cn(buttonVariants())}
            >
              <Pencil />
              Tulis Catatan
            </Link>
          </div>
        )}
      </TabsContent>

      <TabsContent value="rekaman" className="pt-2">
        {meeting.recordings.length > 0 ? (
          <div className="flex flex-col gap-4">
            {meeting.recordings.map((recording) => (
              <MeetingRecordingItem
                key={recording.id}
                recording={recording}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">Belum ada rekaman.</p>
            <Link
              href={`/record?meetingId=${meeting.id}`}
              className={cn(buttonVariants())}
            >
              <Mic />
              Rekam untuk Meeting Ini
            </Link>
          </div>
        )}
      </TabsContent>

      <TabsContent value="ringkasan" className="pt-2">
        <MeetingSummaryTab
          meetingId={meeting.id}
          summary={meeting.summary}
          canSummarize={canSummarize}
        />
      </TabsContent>

      <TabsContent value="action-items" className="pt-2">
        <MeetingActionItems
          meetingId={meeting.id}
          items={meeting.actionItems}
        />
      </TabsContent>
    </Tabs>
  );
}
