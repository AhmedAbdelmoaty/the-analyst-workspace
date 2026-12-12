import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PanelProps {
  title?: ReactNode;
  /** Controls shown at the end of the header row (filters, menus). */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}

/**
 * Shared surface for future KPI cards, charts, tables and insight panels.
 * Layout only: it renders whatever real content it is given.
 */
export function Panel({ title, actions, className, children }: PanelProps) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4", className)}>
      {title || actions ? (
        <header className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
