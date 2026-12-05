// Tri-state bulk editing: each key (a tag, or a whitelist entity) is shown with how many of the
// selected photos currently have it, and the user may mark it "add to all" or "remove from all".

export type BulkChange = "add" | "remove";
export type BulkChanges = ReadonlyMap<string, BulkChange>;

export type Coverage = "none" | "some" | "all";

export function coverageOf(count: number, total: number): Coverage {
  if (count === 0) return "none";
  if (count >= total) return "all";
  return "some";
}

/**
 * The next pending change when the user clicks a key, skipping states that would be no-ops:
 * - none: unchanged → add → unchanged
 * - all:  unchanged → remove → unchanged
 * - some: unchanged → add → remove → unchanged
 */
export function cycleChange(
  coverage: Coverage,
  current: BulkChange | undefined,
): BulkChange | undefined {
  const cycle: (BulkChange | undefined)[] =
    coverage === "none"
      ? [undefined, "add"]
      : coverage === "all"
        ? [undefined, "remove"]
        : [undefined, "add", "remove"];
  const index = cycle.indexOf(current);
  return cycle[(index + 1) % cycle.length];
}

export function withChange(
  changes: BulkChanges,
  key: string,
  change: BulkChange | undefined,
): Map<string, BulkChange> {
  const next = new Map(changes);
  if (change) next.set(key, change);
  else next.delete(key);
  return next;
}

/** The checkbox state to display, taking the pending change into account. */
export function effectiveState(
  coverage: Coverage,
  change: BulkChange | undefined,
): boolean | "indeterminate" {
  if (change === "add") return true;
  if (change === "remove") return false;
  return coverage === "all" ? true : coverage === "some" ? "indeterminate" : false;
}

/** Applies the changes to a list, preserving the existing order and appending additions. */
export function applyChanges(values: readonly string[], changes: BulkChanges): string[] {
  const result = values.filter((value) => changes.get(value) !== "remove");
  for (const [key, change] of changes) {
    if (change === "add" && !result.includes(key)) result.push(key);
  }
  return result;
}

export function sameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
