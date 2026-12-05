import { MinusIcon, PlusIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Checkbox } from "~/components/ui/checkbox";
import { type BulkChange, coverageOf, cycleChange, effectiveState } from "~/lib/bulk";
import { cn } from "~/lib/utils";

/**
 * One key (tag / entity) in a bulk-edit dialog.
 * The checkbox shows the current state across the selection (indeterminate = some of them);
 * clicking cycles through the pending changes that would actually do something.
 */
export function BulkRow({
  id,
  count,
  total,
  change,
  onChange,
  children,
  disabled,
}: {
  id: string;
  count: number;
  total: number;
  change: BulkChange | undefined;
  onChange: (change: BulkChange | undefined) => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const coverage = coverageOf(count, total);
  const toggle = () => onChange(cycleChange(coverage, change));

  return (
    <div
      className={cn(
        "hover:bg-muted/60 flex items-center gap-3 rounded-md px-2 py-1.5",
        change === "add" && "bg-emerald-500/10 hover:bg-emerald-500/15",
        change === "remove" && "bg-red-500/10 hover:bg-red-500/15",
      )}
    >
      <Checkbox
        id={id}
        checked={effectiveState(coverage, change)}
        onCheckedChange={toggle}
        disabled={disabled}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
        {children}
      </label>
      {change === "add" && (
        <Badge className="bg-emerald-600 text-white">
          <PlusIcon />
          {total - count}
        </Badge>
      )}
      {change === "remove" && (
        <Badge variant="destructive">
          <MinusIcon />
          {count}
        </Badge>
      )}
      <span className="text-muted-foreground w-14 text-right text-xs tabular-nums">
        {count}/{total}
      </span>
    </div>
  );
}

export function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="grid gap-1.5">
      <div className="bg-muted h-2 overflow-hidden rounded-full">
        <div
          className="bg-primary h-full transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-muted-foreground text-xs tabular-nums">
        {done} / {total}
      </p>
    </div>
  );
}
