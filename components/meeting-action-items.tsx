"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  createActionItem,
  deleteActionItem,
  updateActionItem,
} from "@/app/actions";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export type MeetingActionItemData = {
  id: string;
  description: string;
  assignee: string | null;
  dueDate: string | null; // YYYY-MM-DD
  status: "open" | "done";
  source: "manual" | "ai";
};

function todayIsoDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function MeetingActionItems({
  meetingId,
  items,
}: {
  meetingId: string;
  items: MeetingActionItemData[];
}) {
  const router = useRouter();
  const [overrides, setOverrides] = React.useState<
    Record<string, "open" | "done">
  >({});
  const [addOpen, setAddOpen] = React.useState(false);
  const [description, setDescription] = React.useState("");
  const [assignee, setAssignee] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [savingNew, setSavingNew] = React.useState(false);
  const [deleteTarget, setDeleteTarget] =
    React.useState<MeetingActionItemData | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const today = todayIsoDate();

  async function toggleStatus(item: MeetingActionItemData) {
    const current = overrides[item.id] ?? item.status;
    const next = current === "open" ? "done" : "open";
    // Optimistic update + rollback bila gagal (docs/06 bagian 5e).
    setOverrides((prev) => ({ ...prev, [item.id]: next }));
    try {
      const res = await updateActionItem({ id: item.id, status: next });
      if (!res.ok) throw new Error(res.error.message);
      toast.success("Action item diperbarui.");
      router.refresh();
    } catch {
      setOverrides((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      toast.error("Gagal memperbarui action item.");
    }
  }

  async function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim()) {
      toast.error("Deskripsi wajib diisi.");
      return;
    }
    setSavingNew(true);
    try {
      const res = await createActionItem({
        meetingId,
        description: description.trim(),
        assignee: assignee.trim() || undefined,
        dueDate: dueDate || undefined,
      });
      if (!res.ok) {
        toast.error("Gagal menambah action item.");
        return;
      }
      toast.success("Action item ditambahkan.");
      setAddOpen(false);
      setDescription("");
      setAssignee("");
      setDueDate("");
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
    } finally {
      setSavingNew(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteActionItem({ id: deleteTarget.id });
      if (!res.ok) {
        toast.error("Gagal menghapus action item.");
        return;
      }
      toast.success("Action item dihapus.");
      setDeleteTarget(null);
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
    } finally {
      setDeleting(false);
    }
  }

  const addDialog = (
    <Dialog open={addOpen} onOpenChange={setAddOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus />
        Tambah Action Item
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tambah Action Item</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleAdd} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="action-item-description">Deskripsi</Label>
            <Input
              id="action-item-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Kirim laporan sprint"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="action-item-assignee">Penanggung jawab</Label>
              <Input
                id="action-item-assignee"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                placeholder="Nama"
                maxLength={100}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="action-item-due">Tenggat</Label>
              <Input
                id="action-item-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={savingNew}
              onClick={() => setAddOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={savingNew}>
              {savingNew ? "Menyimpan…" : "Simpan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <p className="text-sm text-muted-foreground">Belum ada action item.</p>
        {addDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">{addDialog}</div>
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {items.map((item) => {
          const status = overrides[item.id] ?? item.status;
          const overdue =
            status === "open" && item.dueDate !== null && item.dueDate < today;
          return (
            <li key={item.id} className="flex items-start gap-3 p-3">
              <Checkbox
                checked={status === "done"}
                onCheckedChange={() => void toggleStatus(item)}
                aria-label={
                  status === "done"
                    ? `Tandai "${item.description}" belum selesai`
                    : `Tandai "${item.description}" selesai`
                }
                className="mt-0.5"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p
                  className={cn(
                    "text-sm leading-snug",
                    status === "done" &&
                      "text-muted-foreground line-through",
                  )}
                >
                  {item.description}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {item.assignee && <span>{item.assignee}</span>}
                  {item.dueDate && (
                    <span
                      className={cn(overdue && "font-medium text-destructive")}
                    >
                      Tenggat {formatDate(item.dueDate)}
                    </span>
                  )}
                  <Badge
                    variant={item.source === "ai" ? "default" : "outline"}
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {item.source === "ai" ? "AI" : "Manual"}
                  </Badge>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Hapus action item "${item.description}"`}
                onClick={() => setDeleteTarget(item)}
              >
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ul>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus action item ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `"${deleteTarget.description}" akan dihapus. Tindakan ini tidak bisa dibatalkan.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={handleDelete}
            >
              {deleting ? "Menghapus…" : "Hapus"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
