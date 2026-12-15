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

function headingLine(heading: RequiredHeading): string {
  return `${"#".repeat(heading.level)} ${heading.text}`;
}

interface ScannedHeading {
  lineIndex: number;
  level: number;
  line: string;
}

/**
 * Checks that Markdown keeps the Artifact's title heading as its first
 * non-empty line, keeps exactly the required top-level headings at their
 * defined levels in their defined order, allows extra subheadings only inside
 * required sections, and gives every required section narrative content.
 * Heading-like lines inside fenced code blocks are ignored, and fenced code
 * counts as section content.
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
  const headings: ScannedHeading[] = [];
  const headingByLineIndex = new Map<number, ScannedHeading>();

  for (let index = 1; index < lines.length; index += 1) {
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

    const match = /^(#{1,6})\s+/.exec(line);
    if (match) {
      const heading: ScannedHeading = { lineIndex: index, level: match[1].length, line };
      headings.push(heading);
      headingByLineIndex.set(index, heading);
    }
  }

  const required = target.requiredHeadings;
  const requiredLines = new Set(required.map(headingLine));
  const matchedLineIndexes: number[] = [];
  let nextRequiredIndex = 0;

  for (const heading of headings) {
    const nextRequired = required[nextRequiredIndex];
    if (nextRequired && heading.line === headingLine(nextRequired)) {
      matchedLineIndexes[nextRequiredIndex] = heading.lineIndex;
      nextRequiredIndex += 1;
      continue;
    }

    if (requiredLines.has(heading.line)) {
      return {
        ok: false,
        reason: `Duplicate or out-of-order required heading "${heading.line}".`,
      };
    }

    if (heading.level === 1) {
      return {
        ok: false,
        reason: `Unexpected top-level heading "${heading.line}"; only the title may use level 1.`,
      };
    }

    if (heading.level === 2) {
      if (!nextRequired) {
        return {
          ok: false,
          reason: `Unexpected extra top-level section "${heading.line}".`,
        };
      }
      return {
        ok: false,
        reason: `Missing or out-of-order required heading "${headingLine(nextRequired)}".`,
      };
    }

    // Deeper headings are subheadings: allowed only inside a required section.
    if (nextRequiredIndex === 0) {
      return {
        ok: false,
        reason: `Extra subheading "${heading.line}" appears before the first required section.`,
      };
    }
  }

  if (nextRequiredIndex < required.length) {
    const missing = required[nextRequiredIndex];
    return {
      ok: false,
      reason: `Missing or out-of-order required heading "${headingLine(missing)}".`,
    };
  }

  for (let requiredIndex = 0; requiredIndex < required.length; requiredIndex += 1) {
    const heading = required[requiredIndex];
    const start = matchedLineIndexes[requiredIndex] + 1;
    let end = lines.length;
    for (let index = start; index < lines.length; index += 1) {
      const candidate = headingByLineIndex.get(index);
      if (candidate && candidate.level <= heading.level) {
        end = index;
        break;
      }
    }

    let hasContent = false;
    for (let index = start; index < end; index += 1) {
      if (headingByLineIndex.has(index)) {
        continue;
      }
      if (lines[index].trim().length > 0) {
        hasContent = true;
        break;
      }
    }
    if (!hasContent) {
      return {
        ok: false,
        reason: `Required section "${headingLine(heading)}" must contain content.`,
      };
    }
  }

  return { ok: true, markdown: trimmed };
}
