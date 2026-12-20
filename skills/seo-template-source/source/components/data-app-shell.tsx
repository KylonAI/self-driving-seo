"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";
import type { ReactNode } from "react";
import { useSeoState } from "@/lib/seo/client";
import { cn } from "@/lib/utils";

export type DataAppView = "overview" | "moves" | "answers" | "strategy" | "reports";

const navigationItems: { value: DataAppView; label: string; href: Route }[] = [
  { value: "overview", label: "Self-driving", href: "/" },
  { value: "moves", label: "Moves", href: "/moves" as Route },
  { value: "answers", label: "AI answers", href: "/answers" as Route },
  { value: "strategy", label: "Strategy", href: "/strategy" as Route },
  { value: "reports", label: "Reports", href: "/reports" as Route },
];

function currentView(pathname: string): DataAppView {
  const hit = navigationItems.find((item) => item.href !== "/" && pathname.startsWith(item.href));
  return hit?.value ?? "overview";
}

export interface DataAppShellProps {
  children: ReactNode;
}

export function DataAppShell({ children }: DataAppShellProps) {
  const pathname = usePathname();
  const view = currentView(pathname);
  const { data } = useSeoState();
  const waiting = data?.drive.moves.filter((m) => m.stage === "proposed" || m.stage === "your_turn").length ?? 0;
  return (
    <main className="h-screen overflow-hidden bg-zinc-50">
      <div className="flex h-full min-h-0 flex-col md:flex-row">
        <nav aria-label="Self-driving SEO" className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-3 py-2 md:w-56 md:flex-col md:overflow-visible md:border-r md:border-b-0 md:px-3 md:py-4">
          <div className="hidden px-2 pb-3 md:block">
            <div className="text-sm font-semibold text-zinc-900">Self-driving SEO</div>
            <div className="text-xs text-zinc-500">{data?.site?.domain ?? "No site yet"}</div>
          </div>
          {navigationItems.map((item) => (
            <Link
              key={item.value}
              href={item.href}
              className={cn(
                "rounded-lg px-3 py-2 text-sm whitespace-nowrap text-zinc-700 hover:bg-zinc-100",
                view === item.value && "bg-zinc-100 font-medium text-zinc-900",
              )}
            >
              {item.label}
              {item.value === "moves" && waiting > 0 && <span className="ml-2 rounded-full bg-zinc-900 px-1.5 text-[11px] text-white">{waiting}</span>}
            </Link>
          ))}
        </nav>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
      </div>
    </main>
  );
}
