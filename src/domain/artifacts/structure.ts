import { fromMarkdown } from "mdast-util-from-markdown";
import type { Heading, RootContent } from "mdast";

import type { RequiredHeading } from "./types";

export interface StructureTarget {
  readonly title: string;
  readonly requiredHeadings: readonly RequiredHeading[];
}

export type StructureValidationResult =
  | { ok: true; markdown: string }
  | { ok: false; reason: string };

function headingLine(heading: RequiredHeading): string {
  return `${"#".repeat(heading.level)} ${heading.text}`;
}

function canonicalHeadingLine(level: number, text: string): string {
  return text.length > 0 ? `${"#".repeat(level)} ${text}` : "#".repeat(level);
}

interface TextishNode {
  type: string;
  value?: string;
  alt?: string | null;
  children?: readonly TextishNode[];
}

function nodeText(node: TextishNode): string {
  if (typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "image") {
    return node.alt ?? "";
  }
  if (Array.isArray(node.children)) {
    return node.children.map(nodeText).join("");
  }
  return "";
}

/** Plain heading text as rendered by CommonMark (inline formatting stripped). */
function headingText(heading: Heading): string {
  return nodeText(heading as unknown as TextishNode).replace(/\s+/g, " ").trim();
}

interface ParsedHeading {
  /** Index of the heading in the root's child list. */
  nodeIndex: number;
  level: number;
  text: string;
  line: string;
}

/**
 * Checks that Markdown keeps the Artifact's title heading as its first
 * non-empty line, keeps exactly the required top-level headings at their
 * defined levels in their defined order, allows extra subheadings only inside
 * required sections, and gives every required section narrative content.
 *
 * Headings are parsed with the same CommonMark semantics the preview uses, so
 * indented ATX headings, closing hashes, Setext underlines, and fences of any
 * length or tilde character are recognized correctly. Headings nested inside
 * blockquotes or lists are not top-level sections. Fenced code counts as
 * section content.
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

  const root = fromMarkdown(trimmed);
  const headings: ParsedHeading[] = [];
  root.children.forEach((child: RootContent, nodeIndex) => {
    if (child.type === "heading") {
      const text = headingText(child);
      headings.push({
        nodeIndex,
        level: child.depth,
        text,
        line: canonicalHeadingLine(child.depth, text),
      });
    }
  });

  const titleHeading = headings[0];
  if (
    !titleHeading ||
    titleHeading.nodeIndex !== 0 ||
    titleHeading.level !== 1 ||
    titleHeading.text !== target.title
  ) {
    return { ok: false, reason: `First line must be the title heading "${titleLine}".` };
  }
  const sectionHeadings = headings.slice(1);

  const required = target.requiredHeadings;
  const matchedNodeIndexes: number[] = [];
  let nextRequiredIndex = 0;

  for (const heading of sectionHeadings) {
    const nextRequired = required[nextRequiredIndex];
    if (
      nextRequired &&
      heading.level === nextRequired.level &&
      heading.text === nextRequired.text
    ) {
      matchedNodeIndexes[nextRequiredIndex] = heading.nodeIndex;
      nextRequiredIndex += 1;
      continue;
    }

    const matchesRequired = required.some(
      (candidate) => candidate.level === heading.level && candidate.text === heading.text,
    );
    if (matchesRequired) {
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
    const startNodeIndex = matchedNodeIndexes[requiredIndex];
    let endNodeIndex = root.children.length;
    for (let index = startNodeIndex + 1; index < root.children.length; index += 1) {
      const child = root.children[index];
      if (child.type === "heading" && child.depth <= heading.level) {
        endNodeIndex = index;
        break;
      }
    }

    let hasContent = false;
    for (let index = startNodeIndex + 1; index < endNodeIndex; index += 1) {
      if (root.children[index].type === "heading") {
        continue;
      }
      hasContent = true;
      break;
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
