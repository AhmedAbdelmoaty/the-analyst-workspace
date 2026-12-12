import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PageContainerProps {
  /** "workspace" caps at ~900px (upload flow); "dashboard" caps at ~1440px (analytics). */
  width?: "workspace" | "dashboard";
  className?: string;
  children: ReactNode;
}

export function PageContainer({ width = "workspace", className, children }: PageContainerProps) {
  return (
    <div
      className={cn(
        width === "workspace" ? "container-workspace" : "container-dashboard",
        className,
      )}
    >
      {children}
    </div>
  );
}
