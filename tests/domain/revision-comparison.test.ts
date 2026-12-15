import { describe, expect, it } from "vitest";

import {
  compareRevisions,
  type ComparedArtifact,
  type ComparisonLine,
} from "@/domain/revision-comparison";
import { notRequestedAiTailoring, type ArtifactSnapshot, type RevisionDetail } from "@/domain/types";

function artifact(
  key: string,
  markdown: string,
  overrides: Partial<ArtifactSnapshot> = {},
): ArtifactSnapshot {
  return {
    key,
    title: key,
    group: "core",
    position: 1,
    markdown,
    ...overrides,
  };
}

function revision(
  number: number,
  artifacts: ArtifactSnapshot[],
  packTier: RevisionDetail["packTier"] = "quick-change",
): RevisionDetail {
  return {
    taskId: "task-1",
    number,
    source: "generated",
    baseRevisionNumber: null,
    packTier,
    createdAt: `2026-01-0${number}T00:00:00.000Z`,
    aiTailoring: notRequestedAiTailoring(),
    artifacts,
  };
}

function linesOf(entry: ComparedArtifact): string[] {
  return entry.lines.map((line: ComparisonLine) => {
    if (line.kind === "omitted") {
      return `…${line.count}`;
    }
    if (line.kind === "added") {
      return `+${line.text}`;
    }
    if (line.kind === "removed") {
      return `-${line.text}`;
    }
    return ` ${line.text}`;
  });
}

describe("compareRevisions", () => {
  it("reports identical Revisions as unchanged, including the cumulative case across several Revisions", () => {
    const base = revision(1, [
      artifact("task-brief", "# Task Brief\n\nBody.", { title: "Task Brief", position: 1 }),
      artifact("sizing-rationale", "# Sizing Rationale\n\nBody.", {
        title: "Sizing Rationale",
        position: 2,
      }),
    ]);
    const target = revision(4, base.artifacts);

    const comparison = compareRevisions(base, target);

    expect(comparison).toMatchObject({
      baseRevisionNumber: 1,
      targetRevisionNumber: 4,
      basePackTier: "quick-change",
      targetPackTier: "quick-change",
      tierChanged: false,
      differences: [],
      counts: { changed: 0, added: 0, removed: 0 },
      hasChanges: false,
    });
    expect(comparison.unchanged.map((entry) => entry.key)).toEqual([
      "task-brief",
      "sizing-rationale",
    ]);
    for (const entry of comparison.unchanged) {
      expect(entry.status).toBe("unchanged");
      expect(entry.markdownChanged).toBe(false);
      expect(entry.lines).toEqual([]);
      expect(entry.additions).toBe(0);
      expect(entry.deletions).toBe(0);
      expect(entry.metadataChanges).toEqual({ title: null, group: null, position: null });
    }
  });

  it("produces a unified line diff with three lines of context and an omitted-lines marker between hunks", () => {
    const before = Array.from({ length: 14 }, (_, index) => `line ${index + 1}`).join("\n");
    const after = Array.from({ length: 14 }, (_, index) => {
      if (index === 1) return "line 2 changed";
      if (index === 11) return "line 12 changed";
      return `line ${index + 1}`;
    }).join("\n");

    const comparison = compareRevisions(
      revision(1, [artifact("brief", before)]),
      revision(2, [artifact("brief", after)]),
    );

    expect(comparison.counts).toEqual({ changed: 1, added: 0, removed: 0 });
    expect(comparison.hasChanges).toBe(true);
    const entry = comparison.differences[0]!;
    expect(entry.status).toBe("changed");
    expect(entry.markdownChanged).toBe(true);
    expect(entry.additions).toBe(2);
    expect(entry.deletions).toBe(2);
    expect(linesOf(entry)).toEqual([
      " line 1",
      "-line 2",
      "+line 2 changed",
      " line 3",
      " line 4",
      " line 5",
      "…3",
      " line 9",
      " line 10",
      " line 11",
      "-line 12",
      "+line 12 changed",
      " line 13",
      " line 14",
    ]);
  });

  it("reports added, removed, metadata-changed, and content-changed Artifacts in Output Pack order", () => {
    const shared = artifact("shared", "# Shared\n\nBody.", {
      title: "Shared",
      position: 1,
    });
    const base = revision(1, [
      shared,
      artifact("moved", "# Old Name\n\nBody.", {
        title: "Old Name",
        group: "core",
        position: 2,
      }),
      artifact("removed", "# Removed\n\nGone.", { title: "Removed", position: 3 }),
      artifact("edited", "# Edited\n\nOld body.", { title: "Edited", position: 4 }),
    ]);
    const target = revision(2, [
      shared,
      artifact("added", "# Added\n\nFresh.", { title: "Added", position: 2 }),
      artifact("edited", "# Edited\n\nNew body.", { title: "Edited", position: 3 }),
      artifact("moved", "# Old Name\n\nBody.", {
        title: "New Name",
        group: "standard",
        position: 4,
      }),
    ]);

    const comparison = compareRevisions(base, target);

    expect(comparison.counts).toEqual({ changed: 2, added: 1, removed: 1 });
    expect(comparison.hasChanges).toBe(true);
    expect(comparison.differences.map((entry) => [entry.key, entry.status])).toEqual([
      ["added", "added"],
      ["edited", "changed"],
      ["moved", "changed"],
      ["removed", "removed"],
    ]);
    expect(comparison.unchanged.map((entry) => entry.key)).toEqual(["shared"]);

    const added = comparison.differences[0]!;
    expect(added.base).toBeNull();
    expect(added.additions).toBe(3);
    expect(added.deletions).toBe(0);
    expect(linesOf(added)).toEqual(["+# Added", "+", "+Fresh."]);

    const edited = comparison.differences[1]!;
    expect(edited.markdownChanged).toBe(true);
    expect(edited.additions).toBe(1);
    expect(edited.deletions).toBe(1);
    expect(linesOf(edited)).toEqual([
      " # Edited",
      " ",
      "-Old body.",
      "+New body.",
    ]);

    const moved = comparison.differences[2]!;
    expect(moved.markdownChanged).toBe(false);
    expect(moved.lines).toEqual([]);
    expect(moved.additions).toBe(0);
    expect(moved.deletions).toBe(0);
    expect(moved.metadataChanges).toEqual({
      title: { before: "Old Name", after: "New Name" },
      group: { before: "core", after: "standard" },
      position: { before: 2, after: 4 },
    });

    const removed = comparison.differences[3]!;
    expect(removed.target).toBeNull();
    expect(removed.additions).toBe(0);
    expect(removed.deletions).toBe(3);
    expect(linesOf(removed)).toEqual(["-# Removed", "-", "-Gone."]);
  });

  it("counts a pack Tier difference as a change even when every Artifact is identical", () => {
    const artifacts = [artifact("brief", "# Brief\n\nBody.", { title: "Brief" })];
    const comparison = compareRevisions(
      revision(1, artifacts, "quick-change"),
      revision(2, artifacts, "standard-change"),
    );

    expect(comparison).toMatchObject({
      basePackTier: "quick-change",
      targetPackTier: "standard-change",
      tierChanged: true,
      differences: [],
      counts: { changed: 0, added: 0, removed: 0 },
      hasChanges: true,
    });
    expect(comparison.unchanged).toHaveLength(1);
  });

  it("bounds work and memory when comparing very large documents", () => {
    const baseLines = Array.from({ length: 20_000 }, (_, index) => `line ${index + 1}`);
    const targetLines = [...baseLines];
    targetLines[10_000] = "line 10001 changed";
    const singleEdit = compareRevisions(
      revision(1, [artifact("brief", baseLines.join("\n"))]),
      revision(2, [artifact("brief", targetLines.join("\n"))]),
    ).differences[0]!;
    expect(singleEdit.markdownChanged).toBe(true);
    expect(singleEdit.additions).toBe(1);
    expect(singleEdit.deletions).toBe(1);
    expect(linesOf(singleEdit)).toEqual([
      " line 9998",
      " line 9999",
      " line 10000",
      "-line 10001",
      "+line 10001 changed",
      " line 10002",
      " line 10003",
      " line 10004",
    ]);

    const replacedBefore = Array.from({ length: 3_000 }, (_, index) => `old ${index}`).join("\n");
    const replacedAfter = Array.from({ length: 3_000 }, (_, index) => `new ${index}`).join("\n");
    const replaced = compareRevisions(
      revision(1, [artifact("brief", replacedBefore)]),
      revision(2, [artifact("brief", replacedAfter)]),
    ).differences[0]!;
    expect(replaced.additions).toBe(3_000);
    expect(replaced.deletions).toBe(3_000);
    expect(replaced.lines).toHaveLength(6_000);
    expect(replaced.lines[0]).toEqual({ kind: "removed", text: "old 0" });
    expect(replaced.lines[3_000]).toEqual({ kind: "added", text: "new 0" });
  });

  it("compares Markdown exactly without trimming spaces or ignoring trailing newlines", () => {
    const comparison = compareRevisions(
      revision(1, [artifact("brief", "# Title\nBody")]),
      revision(2, [artifact("brief", "# Title\n  Body  ")]),
    );
    const entry = comparison.differences[0]!;
    expect(entry.markdownChanged).toBe(true);
    expect(entry.additions).toBe(1);
    expect(entry.deletions).toBe(1);
    expect(linesOf(entry)).toEqual([
      " # Title",
      "-Body",
      "+  Body  ",
    ]);

    const trailingNewline = compareRevisions(
      revision(1, [artifact("brief", "# Title\nBody")]),
      revision(2, [artifact("brief", "# Title\nBody\n")]),
    ).differences[0]!;
    expect(trailingNewline.additions).toBe(1);
    expect(trailingNewline.deletions).toBe(0);
    expect(linesOf(trailingNewline)).toContain("+");
  });
});
