"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Pencil, SquareArrowOutUpRight, Trash2 } from "lucide-react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Menu aksi per baris di daftar meeting (docs/06 bagian 5b).
//
// Sebelumnya menghapus meeting hanya bisa lewat halaman edit, sehingga terbaca
// seolah fiturnya tidak ada. Dialog konfirmasi dikendalikan state sendiri dan
// dirender di luar DropdownMenu — kalau bersarang di dalamnya, dialog ikut
// tertutup begitu menunya menutup.
export function MeetingRowActions({
  meetingId,
  meetingTitle,
}: {
  meetingId: string;
  meetingTitle: string;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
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
      setConfirmOpen(false);
      setPending(false);
      // Sudah berada di daftar meeting: cukup muat ulang datanya.
      router.refresh();
    } catch {
      toast.error("Terjadi kesalahan. Coba lagi.");
      setPending(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Aksi untuk ${meetingTitle}`}
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => router.push(`/meetings/${meetingId}`)}>
            <SquareArrowOutUpRight />
            Buka
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => router.push(`/meetings/${meetingId}/edit`)}
          >
            <Pencil />
            Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setConfirmOpen(true)}
          >
            <Trash2 />
            Hapus
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus &ldquo;{meetingTitle}&rdquo;?</AlertDialogTitle>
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
    </>
  );
}
