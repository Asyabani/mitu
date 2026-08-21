"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteTag } from "@/app/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type SettingsTagRow = {
  id: string;
  name: string;
  meetingCount: number;
};

export function SettingsTags({ tags }: { tags: SettingsTagRow[] }) {
  const router = useRouter();
  const [tagToDelete, setTagToDelete] = React.useState<SettingsTagRow | null>(
    null,
  );
  const [isPending, startTransition] = React.useTransition();

  function handleDelete() {
    if (!tagToDelete) return;
    const tag = tagToDelete;
    startTransition(async () => {
      const result = await deleteTag({ tagId: tag.id });
      if (result.ok) {
        toast.success("Tag dihapus.");
        setTagToDelete(null);
        router.refresh();
      } else {
        toast.error(result.error.message || "Gagal menghapus tag.");
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Tags className="size-4 text-muted-foreground" aria-hidden="true" />
          Kelola tag
        </CardTitle>
        <CardDescription>
          Hapus tag yang salah buat atau sudah tidak dipakai. Menghapus tag juga
          melepaskannya dari semua meeting.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {tags.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Belum ada tag. Tag dibuat dari form meeting.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead className="w-36 text-right">Jumlah meeting</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tags.map((tag) => (
                <TableRow key={tag.id}>
                  <TableCell className="font-medium">{tag.name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {tag.meetingCount}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Hapus tag ${tag.name}`}
                      onClick={() => setTagToDelete(tag)}
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <AlertDialog
        open={tagToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !isPending) setTagToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus tag?</AlertDialogTitle>
            <AlertDialogDescription>
              Tag &quot;{tagToDelete?.name}&quot; akan dihapus dan dilepaskan
              dari {tagToDelete?.meetingCount ?? 0} meeting. Tindakan ini tidak
              bisa dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isPending}
              onClick={handleDelete}
            >
              {isPending ? "Menghapus…" : "Hapus"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
