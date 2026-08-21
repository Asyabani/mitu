"use client";

import * as React from "react";
import { Languages } from "lucide-react";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Kunci preferensi bahasa transkripsi di localStorage (dibaca saat memulai
// transkripsi baru; default 'id' sesuai docs/05).
export const TRANSCRIPTION_LANGUAGE_STORAGE_KEY = "mitu.transcriptionLanguage";

const DEFAULT_LANGUAGE = "id";

const LANGUAGE_OPTIONS = [
  { value: "id", label: "Bahasa Indonesia" },
  { value: "en", label: "Inggris" },
] as const;

type LanguageValue = (typeof LANGUAGE_OPTIONS)[number]["value"];

function isLanguageValue(value: unknown): value is LanguageValue {
  return LANGUAGE_OPTIONS.some((opt) => opt.value === value);
}

// Peta value -> label agar SelectValue menampilkan label, bukan kode bahasa.
const LANGUAGE_ITEMS: Record<string, React.ReactNode> = Object.fromEntries(
  LANGUAGE_OPTIONS.map((opt) => [opt.value, opt.label]),
);

// Store kecil di atas localStorage agar bisa dibaca via useSyncExternalStore
// tanpa setState di dalam effect (dan tetap sinkron antar-tab lewat event
// 'storage').
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function getSnapshot(): LanguageValue {
  const stored = window.localStorage.getItem(TRANSCRIPTION_LANGUAGE_STORAGE_KEY);
  return isLanguageValue(stored) ? stored : DEFAULT_LANGUAGE;
}

function getServerSnapshot(): LanguageValue {
  return DEFAULT_LANGUAGE;
}

function setStoredLanguage(value: LanguageValue): void {
  window.localStorage.setItem(TRANSCRIPTION_LANGUAGE_STORAGE_KEY, value);
  listeners.forEach((listener) => listener());
}

export function SettingsLanguage() {
  const language = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  function handleChange(value: unknown) {
    if (!isLanguageValue(value) || value === language) return;
    setStoredLanguage(value);
    toast.success("Bahasa transkripsi disimpan.");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Languages className="size-4 text-muted-foreground" aria-hidden="true" />
          Bahasa transkripsi
        </CardTitle>
        <CardDescription>
          Bahasa default yang dipakai saat mentranskripsi rekaman. Berlaku untuk
          transkripsi berikutnya; transkrip yang sudah ada tidak berubah.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-3">
          <Label htmlFor="transcription-language" className="text-sm">
            Bahasa
          </Label>
          <Select
            items={LANGUAGE_ITEMS}
            value={language}
            onValueChange={handleChange}
          >
            <SelectTrigger id="transcription-language" className="min-w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}
