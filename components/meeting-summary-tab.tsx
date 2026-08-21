"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { updateSummary } from "@/app/actions";
import { MeetingMarkdown } from "@/components/meeting-markdown";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

export type MeetingSummaryData = {
  summaryMd: string;
  decisions: string[];
  model: string | null;
  updatedAt: string | null; // ISO 8601
};

export function MeetingSummaryTab({
  meetingId,
  summary,
  canSummarize,
}: {
  meetingId: string;
  summary: MeetingSummaryData | null;
  canSummarize: boolean;
}) {
  const router = useRouter();
  const [generating, setGenerating] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [draftMd, setDraftMd] = React.useState("");
  const [draftDecisions, setDraftDecisions] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  async function generate() {
    setGenerating(true);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/summarize`, {
        method: "POST",
      });
      if (!res.ok) {
        let message = "Terjadi kesalahan. Coba lagi.";
        try {
          const body = (await res.json()) as {
            error?: { message?: string };
          };
          if (body.error?.message) message = body.error.message;
        } catch {
          // biarkan pesan default
        }
        toast.error(message);
        return;
      }
      toast.success("Ringkasan dibuat.");
      setEditing(false);
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
    } finally {
      setGenerating(false);
    }
  }

  function startEditing() {
    if (!summary) return;
    setDraftMd(summary.summaryMd);
    setDraftDecisions(summary.decisions.join("\n"));
    setEditing(true);
  }

  async function saveEdit() {
    if (!draftMd.trim()) {
      toast.error("Ringkasan tidak boleh kosong.");
      return;
    }
    setSaving(true);
    try {
      const res = await updateSummary({
        meetingId,
        summaryMd: draftMd,
        decisions: draftDecisions
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      });
      if (!res.ok) {
        toast.error("Gagal menyimpan ringkasan.");
        return;
      }
      toast.success("Ringkasan disimpan.");
      setEditing(false);
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  if (generating) {
    return (
      <div aria-live="polite" className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Membuat ringkasan…</p>
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-sm text-muted-foreground">Belum ada ringkasan.</p>
        <Button onClick={generate} disabled={!canSummarize}>
          <Sparkles />
          Buat Ringkasan AI
        </Button>
        {!canSummarize && (
          <p className="max-w-sm text-xs text-muted-foreground">
            Tambahkan catatan atau transkrip rekaman terlebih dahulu agar ada
            bahan untuk diringkas.
          </p>
        )}
      </div>
    );
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="summary-md">Ringkasan (markdown)</Label>
          <Textarea
            id="summary-md"
            value={draftMd}
            onChange={(e) => setDraftMd(e.target.value)}
            rows={10}
            className="font-mono text-sm"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="summary-decisions">
            Keputusan (satu per baris)
          </Label>
          <Textarea
            id="summary-decisions"
            value={draftDecisions}
            onChange={(e) => setDraftDecisions(e.target.value)}
            rows={4}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={saveEdit} disabled={saving}>
            {saving ? "Menyimpan…" : "Simpan"}
          </Button>
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            Batal
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {summary.model ? `Dibuat dengan ${summary.model}` : "Ringkasan"}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={startEditing}>
            <Pencil />
            Edit
          </Button>
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button size="sm" disabled={!canSummarize} />}
            >
              <Sparkles />
              Buat Ulang Ringkasan
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Ringkasan lama akan ditimpa. Lanjutkan?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Ringkasan dan keputusan yang ada diganti hasil AI terbaru.
                  Action items hasil AI sebelumnya juga diganti; item manual
                  tidak disentuh.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Batal</AlertDialogCancel>
                <AlertDialogAction onClick={generate}>
                  Buat Ulang
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <MeetingMarkdown content={summary.summaryMd} />

      {summary.decisions.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h4 className="text-sm font-semibold">Keputusan</h4>
          <ul className="ml-5 list-disc space-y-1 text-sm">
            {summary.decisions.map((decision, i) => (
              <li key={i}>{decision}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
