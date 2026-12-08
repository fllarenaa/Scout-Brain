import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import type { TaskStatus } from "@scout/types";
import { cn } from "@/lib/utils";

export const PRIORITY_LABEL = ["None", "Low", "Medium", "High"] as const;
export const PRIORITY_COLOR = ["text-subtle", "text-muted", "text-warning", "text-danger"];

export function StatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  if (status === "done") return <CheckCircle2 className={cn("size-[18px] text-success", className)} />;
  if (status === "doing") return <CircleDot className={cn("size-[18px] text-accent", className)} />;
  return <Circle className={cn("size-[18px] text-subtle", className)} />;
}
