"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  Home,
  Mic,
  Plus,
  Search,
  Settings,
} from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: Home },
  { href: "/meetings", label: "Meeting", icon: CalendarDays },
  { href: "/record", label: "Rekam", icon: Mic },
  { href: "/search", label: "Cari", icon: Search },
  { href: "/settings", label: "Pengaturan", icon: Settings },
] as const;

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Brand() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Mic className="size-4" aria-hidden="true" />
      </span>
      <span className="font-heading text-lg font-semibold tracking-tight">
        Mitu
      </span>
    </Link>
  );
}

function QuickActions() {
  return (
    <div className="flex flex-col gap-2">
      <Link
        href="/meetings/new"
        className={cn(buttonVariants({ variant: "default" }), "w-full")}
      >
        <Plus aria-hidden="true" />
        Meeting Baru
      </Link>
      <Link
        href="/record"
        className={cn(buttonVariants({ variant: "destructive" }), "w-full")}
      >
        <Mic aria-hidden="true" />
        Rekam
      </Link>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh">
      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col gap-6 border-r border-sidebar-border bg-sidebar px-4 py-6 text-sidebar-foreground lg:flex">
        <Brand />
        <QuickActions />
        <nav aria-label="Navigasi utama" className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                )}
              >
                <item.icon className="size-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Header mobile */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/95 px-4 backdrop-blur lg:hidden">
        <Brand />
        <Link
          href="/meetings/new"
          className={cn(buttonVariants({ variant: "default", size: "sm" }))}
        >
          <Plus aria-hidden="true" />
          Meeting Baru
        </Link>
      </header>

      {/* Konten */}
      <div className="lg:pl-60">
        <main className="mx-auto w-full max-w-[1200px] px-4 py-6 pb-28 sm:px-6 lg:py-8 lg:pb-10">
          {children}
        </main>
      </div>

      {/* FAB Rekam (mobile) */}
      {pathname !== "/record" && (
        <Link
          href="/record"
          aria-label="Rekam"
          className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex size-14 items-center justify-center rounded-full bg-destructive text-white shadow-lg outline-none transition-colors hover:bg-destructive/90 focus-visible:ring-3 focus-visible:ring-destructive/40 lg:hidden"
        >
          <Mic className="size-6" aria-hidden="true" />
        </Link>
      )}

      {/* Bottom-nav mobile */}
      <nav
        aria-label="Navigasi utama"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <item.icon className="size-5" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
