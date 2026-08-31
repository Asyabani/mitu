import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function MeetingNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-4 p-10 text-center">
      <h1 className="text-xl font-semibold">Meeting tidak ditemukan.</h1>
      <p className="text-sm text-muted-foreground">
        Meeting mungkin sudah dihapus atau tautannya keliru.
      </p>
      <Link href="/meetings" className={cn(buttonVariants({ variant: "outline" }))}>
        <ArrowLeft />
        Kembali ke daftar meeting
      </Link>
    </div>
  );
}
