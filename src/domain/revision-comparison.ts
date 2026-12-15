import type { Tier } from "./tier";
import type { ArtifactGroup, ArtifactSnapshot, RevisionDetail } from "./types";

export type ComparisonLine =
  | { kind: "context"; text: string }
  | { kind: "added"; text: string }
  | { kind: "removed"; text: string }
  | { kind: "omitted"; count: number };

export type ComparisonArtifactStatus = "changed" | "added" | "removed" | "unchanged";

export interface ArtifactFieldChange<T> {
  before: T;
  after: T;
}

export interface ArtifactMetadataChanges {
  title: ArtifactFieldChange<string> | null;
  group: ArtifactFieldChange<ArtifactGroup> | null;
  position: ArtifactFieldChange<number> | null;
}

export interface ComparedArtifact {
  key: string;
  status: ComparisonArtifactStatus;
  base: ArtifactSnapshot | null;
  target: ArtifactSnapshot | null;
  metadataChanges: ArtifactMetadataChanges;
  markdownChanged: boolean;
  lines: ComparisonLine[];
  additions: number;
  deletions: number;
}

export interface RevisionComparison {
  baseRevisionNumber: number;
  targetRevisionNumber: number;
  basePackTier: Tier;
  targetPackTier: Tier;
  tierChanged: boolean;
  differences: ComparedArtifact[];
  unchanged: ComparedArtifact[];
  counts: {
    changed: number;
    added: number;
    removed: number;
  };
  hasChanges: boolean;
}

const CONTEXT_LINES = 3;

type NonOmittedLine = Extract<ComparisonLine, { kind: "context" | "added" | "removed" }>;

function emptyMetadataChanges(): ArtifactMetadataChanges {
  return { title: null, group: null, position: null };
}

function fieldChange<T>(before: T, after: T): ArtifactFieldChange<T> | null {
  return before === after ? null : { before, after };
}

function metadataChanges(
  base: ArtifactSnapshot,
  target: ArtifactSnapshot,
): ArtifactMetadataChanges {
  return {
    title: fieldChange(base.title, target.title),
    group: fieldChange(base.group, target.group),
    position: fieldChange(base.position, target.position),
  };
}

function hasMetadataChanges(changes: ArtifactMetadataChanges): boolean {
  return changes.title !== null || changes.group !== null || changes.position !== null;
}

/**
 * Splits scalar Markdown into exact newline-delimited lines without trimming.
 * An empty document has no lines; a trailing newline produces a final empty line.
 */
function markdownLines(markdown: string): string[] {
  return markdown.length === 0 ? [] : markdown.split("\n");
}

function lineChanges(markdown: string, kind: "added" | "removed"): ComparisonLine[] {
  return markdownLines(markdown).map((text) => ({ kind, text }));
}

function countLines(lines: readonly ComparisonLine[], kind: "added" | "removed"): number {
  let count = 0;
  for (const line of lines) {
    if (line.kind === kind) {
      count += 1;
    }
  }
  return count;
}

// Bounds the longest-common-subsequence table to ~16 MB (4 bytes per cell),
// so comparing very large, heavily changed documents cannot exhaust the tab.
const MAX_LCS_CELLS = 4_000_000;

function pushReplaced(
  lines: NonOmittedLine[],
  before: readonly string[],
  after: readonly string[],
): void {
  // Bounded-memory fallback: represent the whole changed region as deletions
  // followed by additions rather than allocating an unbounded LCS table.
  for (const text of before) {
    lines.push({ kind: "removed", text });
  }
  for (const text of after) {
    lines.push({ kind: "added", text });
  }
}

function lineDiffMiddle(
  before: readonly string[],
  after: readonly string[],
): NonOmittedLine[] {
  const lines: NonOmittedLine[] = [];
  if (before.length === 0 || after.length === 0) {
    pushReplaced(lines, before, after);
    return lines;
  }
  if (before.length * after.length > MAX_LCS_CELLS) {
    pushReplaced(lines, before, after);
    return lines;
  }

  const rows = before.length;
  const columns = after.length;
  const lcs: Uint32Array[] = Array.from(
    { length: rows + 1 },
    () => new Uint32Array(columns + 1),
  );

  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      lcs[row]![column] =
        before[row] === after[column]
          ? lcs[row + 1]![column + 1]! + 1
          : Math.max(lcs[row + 1]![column]!, lcs[row]![column + 1]!);
    }
  }

  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (before[row] === after[column]) {
      lines.push({ kind: "context", text: before[row]! });
      row += 1;
      column += 1;
    } else if (lcs[row + 1]![column]! >= lcs[row]![column + 1]!) {
      lines.push({ kind: "removed", text: before[row]! });
      row += 1;
    } else {
      lines.push({ kind: "added", text: after[column]! });
      column += 1;
    }
  }
  while (row < rows) {
    lines.push({ kind: "removed", text: before[row]! });
    row += 1;
  }
  while (column < columns) {
    lines.push({ kind: "added", text: after[column]! });
    column += 1;
  }
  return lines;
}

/**
 * Computes a deterministic line-level diff with a longest-common-subsequence
 * table. Common prefixes and suffixes are trimmed first, and oversized middle
 * regions fall back to bounded-memory deletions followed by additions. On
 * mismatches, deletions are emitted before additions so a replaced line reads
 * as its removed form followed by its added form.
 */
function lineDiff(before: readonly string[], after: readonly string[]): NonOmittedLine[] {
  let prefix = 0;
  const shortest = Math.min(before.length, after.length);
  while (prefix < shortest && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const prefixLines = before.slice(0, prefix).map(
    (text): NonOmittedLine => ({ kind: "context", text }),
  );
  const suffixLines = before
    .slice(before.length - suffix)
    .map((text): NonOmittedLine => ({ kind: "context", text }));
  const middle = lineDiffMiddle(
    before.slice(prefix, before.length - suffix),
    after.slice(prefix, after.length - suffix),
  );
  return [...prefixLines, ...middle, ...suffixLines];
}

/**
 * Keeps every changed line with up to three surrounding unchanged lines. Gaps
 * that separate non-adjacent hunks become a single omitted-lines marker.
 */
function withContext(lines: readonly NonOmittedLine[]): ComparisonLine[] {
  const ranges: Array<[start: number, end: number]> = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]!.kind === "context") {
      continue;
    }
    const start = Math.max(0, index - CONTEXT_LINES);
    const end = Math.min(lines.length - 1, index + CONTEXT_LINES);
    const previous = ranges.at(-1);
    if (previous && start <= previous[1] + 1) {
      previous[1] = Math.max(previous[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const result: ComparisonLine[] = [];
  ranges.forEach(([start, end], rangeIndex) => {
    if (rangeIndex > 0) {
      const omitted = start - ranges[rangeIndex - 1]![1] - 1;
      if (omitted > 0) {
        result.push({ kind: "omitted", count: omitted });
      }
    }
    for (let index = start; index <= end; index += 1) {
      result.push(lines[index]!);
    }
  });
  return result;
}

function comparedArtifact(params: {
  key: string;
  status: ComparisonArtifactStatus;
  base: ArtifactSnapshot | null;
  target: ArtifactSnapshot | null;
  metadataChanges: ArtifactMetadataChanges;
  markdownChanged: boolean;
  lines: ComparisonLine[];
}): ComparedArtifact {
  return {
    ...params,
    additions: countLines(params.lines, "added"),
    deletions: countLines(params.lines, "removed"),
  };
}

function unchangedArtifact(base: ArtifactSnapshot, target: ArtifactSnapshot): ComparedArtifact {
  return comparedArtifact({
    key: target.key,
    status: "unchanged",
    base,
    target,
    metadataChanges: emptyMetadataChanges(),
    markdownChanged: false,
    lines: [],
  });
}

function addedArtifact(target: ArtifactSnapshot): ComparedArtifact {
  return comparedArtifact({
    key: target.key,
    status: "added",
    base: null,
    target,
    metadataChanges: emptyMetadataChanges(),
    markdownChanged: true,
    lines: lineChanges(target.markdown, "added"),
  });
}

function removedArtifact(base: ArtifactSnapshot): ComparedArtifact {
  return comparedArtifact({
    key: base.key,
    status: "removed",
    base,
    target: null,
    metadataChanges: emptyMetadataChanges(),
    markdownChanged: true,
    lines: lineChanges(base.markdown, "removed"),
  });
}

function changedArtifact(
  base: ArtifactSnapshot,
  target: ArtifactSnapshot,
  metadataChanges: ArtifactMetadataChanges,
  markdownChanged: boolean,
): ComparedArtifact {
  const lines = markdownChanged
    ? withContext(lineDiff(markdownLines(base.markdown), markdownLines(target.markdown)))
    : [];
  return comparedArtifact({
    key: target.key,
    status: "changed",
    base,
    target,
    metadataChanges,
    markdownChanged,
    lines,
  });
}

/**
 * Derives the cumulative net Revision Comparison between an older base
 * Revision and a later target Revision. Artifacts are matched by key; present
 * Artifacts follow target Output Pack order, removed Artifacts follow base
 * Output Pack order, and unchanged Artifacts follow in target Output Pack order.
 */
export function compareRevisions(
  base: RevisionDetail,
  target: RevisionDetail,
): RevisionComparison {
  const baseByKey = new Map(base.artifacts.map((artifact) => [artifact.key, artifact]));
  const targetByKey = new Map(target.artifacts.map((artifact) => [artifact.key, artifact]));
  const targetOrdered = [...target.artifacts].sort(
    (left, right) => left.position - right.position,
  );
  const baseOrdered = [...base.artifacts].sort((left, right) => left.position - right.position);

  const differences: ComparedArtifact[] = [];
  const unchanged: ComparedArtifact[] = [];

  for (const targetArtifact of targetOrdered) {
    const baseArtifact = baseByKey.get(targetArtifact.key);
    if (!baseArtifact) {
      differences.push(addedArtifact(targetArtifact));
      continue;
    }
    const metadata = metadataChanges(baseArtifact, targetArtifact);
    const markdownChanged = baseArtifact.markdown !== targetArtifact.markdown;
    if (!markdownChanged && !hasMetadataChanges(metadata)) {
      unchanged.push(unchangedArtifact(baseArtifact, targetArtifact));
    } else {
      differences.push(changedArtifact(baseArtifact, targetArtifact, metadata, markdownChanged));
    }
  }

  for (const baseArtifact of baseOrdered) {
    if (!targetByKey.has(baseArtifact.key)) {
      differences.push(removedArtifact(baseArtifact));
    }
  }

  const counts = {
    changed: differences.filter((entry) => entry.status === "changed").length,
    added: differences.filter((entry) => entry.status === "added").length,
    removed: differences.filter((entry) => entry.status === "removed").length,
  };
  const tierChanged = base.packTier !== target.packTier;

  return {
    baseRevisionNumber: base.number,
    targetRevisionNumber: target.number,
    basePackTier: base.packTier,
    targetPackTier: target.packTier,
    tierChanged,
    differences,
    unchanged,
    counts,
    hasChanges: tierChanged || differences.length > 0,
  };
}
