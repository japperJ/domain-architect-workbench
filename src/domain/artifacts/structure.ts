import type { RequiredHeading } from "./types";

export interface StructureTarget {
  readonly title: string;
  readonly requiredHeadings: readonly RequiredHeading[];
}

export type StructureValidationResult =
  | { ok: true; markdown: string }
  | { ok: false; reason: string };

function fenceMarker(line: string): string | null {
  const match = /^(`{3,}|~{3,})/.exec(line);
  return match ? match[1] : null;
}

/**
 * Checks that Markdown keeps the Artifact's title heading as its first
 * non-empty line and every required heading at its defined level and in order,
 * ignoring heading-like lines inside fenced code blocks.
 */
export function validateStructure(markdown: string, target: StructureTarget): StructureValidationResult {
  const trimmed = markdown.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "Artifact content is empty." };
  }

  const lines = trimmed.split(/\r?\n/);
  const titleLine = `# ${target.title}`;
  const firstLine = lines[0].trimEnd();
  if (firstLine !== titleLine) {
    return { ok: false, reason: `First line must be the title heading "${titleLine}".` };
  }

  let fence: string | null = null;
  let nextHeadingIndex = 0;
  const required = target.requiredHeadings;

  for (let index = 1; index < lines.length && nextHeadingIndex < required.length; index += 1) {
    const line = lines[index].trimEnd();
    const marker = fenceMarker(line.trimStart());
    if (marker !== null) {
      const fenceChar = marker[0];
      if (fence === null) {
        fence = fenceChar;
      } else if (fence === fenceChar) {
        fence = null;
      }
      continue;
    }
    if (fence !== null) {
      continue;
    }

    const heading = required[nextHeadingIndex];
    const expected = `${"#".repeat(heading.level)} ${heading.text}`;
    if (line === expected) {
      nextHeadingIndex += 1;
    }
  }

  if (nextHeadingIndex < required.length) {
    const missing = required[nextHeadingIndex];
    return {
      ok: false,
      reason: `Missing or out-of-order required heading "${"#".repeat(missing.level)} ${missing.text}".`,
    };
  }

  return { ok: true, markdown: trimmed };
}
