"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bold, Heading2, Italic, List, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { addTag, createMeeting, removeTag, updateMeeting } from "@/app/actions";
import { MeetingMarkdown } from "@/components/meeting-markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

export type MeetingFormInitialData = {
  id: string;
  title: string;
  meetingDate: string; // ISO 8601
  location: string | null;
  participants: string[];
  agenda: string | null;
  notesMd: string | null;
  tags: { id: string; name: string }[];
};

type TagEntry = { id: string | null; name: string };

function toDatetimeLocalValue(value: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(
    value.getDate(),
  )}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

export function MeetingForm({
  initial,
  tagSuggestions = [],
}: {
  initial?: MeetingFormInitialData;
  tagSuggestions?: string[];
}) {
  const router = useRouter();
  const isEdit = Boolean(initial);

  const [title, setTitle] = React.useState(initial?.title ?? "");
  const [dateLocal, setDateLocal] = React.useState(
    toDatetimeLocalValue(
      initial ? new Date(initial.meetingDate) : new Date(),
    ),
  );
  const [location, setLocation] = React.useState(initial?.location ?? "");
  const [participants, setParticipants] = React.useState<string[]>(
    initial?.participants ?? [],
  );
  const [participantInput, setParticipantInput] = React.useState("");
  const [agenda, setAgenda] = React.useState(initial?.agenda ?? "");
  const [notes, setNotes] = React.useState(initial?.notesMd ?? "");
  const [tagList, setTagList] = React.useState<TagEntry[]>(
    initial?.tags.map((t) => ({ id: t.id, name: t.name })) ?? [],
  );
  const [tagInput, setTagInput] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    title?: string;
    meetingDate?: string;
  }>({});

  const notesRef = React.useRef<HTMLTextAreaElement | null>(null);

  function addParticipant() {
    const name = participantInput.trim();
    if (!name) return;
    if (!participants.includes(name)) {
      setParticipants((prev) => [...prev, name]);
    }
    setParticipantInput("");
  }

  function removeParticipant(name: string) {
    setParticipants((prev) => prev.filter((p) => p !== name));
  }

  function addTagEntry() {
    const name = tagInput.trim();
    if (!name) return;
    if (!tagList.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      setTagList((prev) => [...prev, { id: null, name }]);
    }
    setTagInput("");
  }

  function removeTagEntry(name: string) {
    setTagList((prev) => prev.filter((t) => t.name !== name));
  }

  function insertMarkdown(kind: "bold" | "italic" | "heading" | "list") {
    const ta = notesRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? notes.length;
    const end = ta.selectionEnd ?? notes.length;
    const selected = notes.slice(start, end);
    let next = notes;
    let cursor = end;
    if (kind === "bold") {
      const text = selected || "teks tebal";
      next = notes.slice(0, start) + `**${text}**` + notes.slice(end);
      cursor = start + text.length + 4;
    } else if (kind === "italic") {
      const text = selected || "teks miring";
      next = notes.slice(0, start) + `*${text}*` + notes.slice(end);
      cursor = start + text.length + 2;
    } else {
      // heading & list: sisipkan prefix di awal baris posisi kursor
      const lineStart = notes.lastIndexOf("\n", start - 1) + 1;
      const prefix = kind === "heading" ? "## " : "- ";
      next = notes.slice(0, lineStart) + prefix + notes.slice(lineStart);
      cursor = end + prefix.length;
    }
    setNotes(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(cursor, cursor);
    });
  }

  async function syncTags(meetingId: string) {
    // Tag baru (belum punya id) ditambahkan via addTag; pada mode edit, tag
    // yang dilepas dari daftar dihapus via removeTag.
    const removed =
      initial?.tags.filter(
        (t) => !tagList.some((entry) => entry.id === t.id),
      ) ?? [];
    for (const tag of removed) {
      const res = await removeTag({ meetingId, tagId: tag.id });
      if (!res.ok) toast.error(`Gagal melepas tag "${tag.name}".`);
    }
    const added = tagList.filter((entry) => entry.id === null);
    for (const entry of added) {
      const res = await addTag({ meetingId, name: entry.name });
      if (!res.ok) toast.error(`Gagal menambah tag "${entry.name}".`);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!title.trim()) nextErrors.title = "Judul wajib diisi.";
    if (!dateLocal) nextErrors.meetingDate = "Tanggal dan jam wajib diisi.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      // Mode edit mengirim string kosong (bukan undefined) agar field yang
      // dikosongkan pengguna benar-benar menimpa nilai lama di DB.
      const payload = {
        title: title.trim(),
        meetingDate: new Date(dateLocal).toISOString(),
        location: isEdit ? location.trim() : location.trim() || undefined,
        participants,
        agenda: isEdit ? agenda.trim() : agenda.trim() || undefined,
        notesMd: isEdit ? notes : notes || undefined,
      };

      const res = initial
        ? await updateMeeting({ id: initial.id, ...payload })
        : await createMeeting({ ...payload, tagIds: [] });

      if (!res.ok) {
        toast.error(
          isEdit ? "Gagal menyimpan perubahan." : "Gagal menyimpan meeting.",
        );
        return;
      }

      const meetingId = res.data.id;
      await syncTags(meetingId);

      toast.success("Meeting disimpan.");
      router.push(`/meetings/${meetingId}`);
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-title">Judul</Label>
        <Input
          id="meeting-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Contoh: Sprint Planning"
          maxLength={200}
          aria-invalid={errors.title ? true : undefined}
        />
        {errors.title && (
          <p className="text-sm text-destructive">{errors.title}</p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="meeting-date">Tanggal &amp; jam</Label>
          <Input
            id="meeting-date"
            type="datetime-local"
            value={dateLocal}
            onChange={(e) => setDateLocal(e.target.value)}
            aria-invalid={errors.meetingDate ? true : undefined}
          />
          {errors.meetingDate && (
            <p className="text-sm text-destructive">{errors.meetingDate}</p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="meeting-location">Lokasi</Label>
          <Input
            id="meeting-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Contoh: Ruang A / Google Meet"
            maxLength={200}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-participant">Peserta</Label>
        <div className="flex gap-2">
          <Input
            id="meeting-participant"
            value={participantInput}
            onChange={(e) => setParticipantInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addParticipant();
              }
            }}
            placeholder="Ketik nama lalu Enter"
          />
          <Button
            type="button"
            variant="outline"
            onClick={addParticipant}
            aria-label="Tambah peserta"
          >
            <Plus />
          </Button>
        </div>
        {participants.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {participants.map((name) => (
              <Badge key={name} variant="secondary" className="gap-1 pr-1">
                {name}
                <button
                  type="button"
                  onClick={() => removeParticipant(name)}
                  aria-label={`Hapus peserta ${name}`}
                  className="rounded-full p-0.5 hover:bg-foreground/10"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-agenda">Agenda</Label>
        <Textarea
          id="meeting-agenda"
          value={agenda}
          onChange={(e) => setAgenda(e.target.value)}
          placeholder="Poin-poin yang akan dibahas"
          rows={3}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-notes">Catatan (markdown)</Label>
        <Tabs defaultValue="tulis">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="tulis">Tulis</TabsTrigger>
              <TabsTrigger value="pratinjau">Pratinjau</TabsTrigger>
            </TabsList>
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => insertMarkdown("bold")}
                aria-label="Tebal"
              >
                <Bold />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => insertMarkdown("italic")}
                aria-label="Miring"
              >
                <Italic />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => insertMarkdown("heading")}
                aria-label="Heading"
              >
                <Heading2 />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => insertMarkdown("list")}
                aria-label="Daftar"
              >
                <List />
              </Button>
            </div>
          </div>
          <TabsContent value="tulis">
            <Textarea
              id="meeting-notes"
              ref={notesRef}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tulis catatan meeting dengan format markdown"
              rows={10}
              className="font-mono text-sm"
            />
          </TabsContent>
          <TabsContent value="pratinjau">
            <div className="min-h-32 rounded-lg border border-input p-3">
              {notes.trim() ? (
                <MeetingMarkdown content={notes} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Belum ada catatan untuk dipratinjau.
                </p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-tag">Tag</Label>
        <div className="flex gap-2">
          <Input
            id="meeting-tag"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addTagEntry();
              }
            }}
            placeholder="Ketik nama tag lalu Enter"
            maxLength={50}
            list="meeting-tag-suggestions"
          />
          <datalist id="meeting-tag-suggestions">
            {tagSuggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <Button
            type="button"
            variant="outline"
            onClick={addTagEntry}
            aria-label="Tambah tag"
          >
            <Plus />
          </Button>
        </div>
        {tagList.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tagList.map((entry) => (
              <Badge key={entry.name} variant="outline" className="gap-1 pr-1">
                #{entry.name}
                <button
                  type="button"
                  onClick={() => removeTagEntry(entry.name)}
                  aria-label={`Hapus tag ${entry.name}`}
                  className="rounded-full p-0.5 hover:bg-foreground/10"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Menyimpan…" : "Simpan"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => router.back()}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}
