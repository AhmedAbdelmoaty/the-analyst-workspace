import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const GRID_LAYOUTS = {
  /** KPI cards: 1 column on phones, 2 on tablets, 4 on desktop. */
  kpi: "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4",
  /** Charts and insight panels: 1 column, 2 from large screens. */
  charts: "grid-cols-1 lg:grid-cols-2",
  /** Full-width blocks such as data tables. */
  full: "grid-cols-1",
} as const;

interface DashboardGridProps {
  layout: keyof typeof GRID_LAYOUTS;
  className?: string;
  children: ReactNode;
}

export function DashboardGrid({ layout, className, children }: DashboardGridProps) {
  return <div className={cn("grid gap-3 sm:gap-4", GRID_LAYOUTS[layout], className)}>{children}</div>;
}

/** Wraps wide content (data tables) so it scrolls inside its panel, never the page. */
export function ScrollFrame({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("w-full min-w-0 overflow-x-auto", className)}>{children}</div>;
}

/** Row of filter controls that wraps on narrow screens. */
export function FilterBar({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}
