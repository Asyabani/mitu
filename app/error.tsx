"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

// Batas error untuk semua segmen di bawah root layout: tanpa ini, throw dari
// Server Component (mis. database tidak bisa dihubungi) membuat Next menampilkan
// halaman 500 bawaan dan AppShell ikut hilang.
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-destructive/30 bg-destructive/10 px-6 py-10 text-center"
    >
      <p className="text-sm font-medium text-destructive">
        Terjadi kesalahan saat memuat halaman ini.
      </p>
      <p className="text-sm text-muted-foreground">
        Coba muat ulang. Kalau terus berulang, periksa koneksi database.
      </p>
      <Button variant="outline" size="sm" onClick={reset}>
        Coba Lagi
      </Button>
    </div>
  );
}
