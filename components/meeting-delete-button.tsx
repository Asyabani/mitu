"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteMeeting } from "@/app/actions";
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

export function MeetingDeleteButton({
  meetingId,
  // Halaman detail memakai "outline" agar tidak berteriak merah tiap kali
  // meeting dibuka; halaman edit tetap "destructive".
  variant = "destructive",
}: {
  meetingId: string;
  variant?: "destructive" | "outline";
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function handleDelete() {
    setPending(true);
    try {
      const res = await deleteMeeting({ id: meetingId });
      if (!res.ok) {
        toast.error("Gagal menghapus meeting.");
        setPending(false);
        return;
      }
      toast.success("Meeting dihapus.");
      setOpen(false);
      router.push("/meetings");
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant={variant}
            className={variant === "outline" ? "text-destructive" : undefined}
          />
        }
      >
        <Trash2 />
        Hapus Meeting
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus meeting ini?</AlertDialogTitle>
          <AlertDialogDescription>
            Rekaman, transkrip, ringkasan, dan action items ikut terhapus.
            Tindakan ini tidak bisa dibatalkan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Batal</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={handleDelete}
          >
            {pending ? "Menghapus…" : "Hapus"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
