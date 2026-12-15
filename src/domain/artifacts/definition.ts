import { sanitizeArtifactContext } from "./templates/helpers";
import type { ArtifactContext, ArtifactDefinition, ArtifactGroup, RequiredHeading } from "./types";

type HeadingText<H extends readonly RequiredHeading[]> = H[number]["text"];

type SectionsFor<H extends readonly RequiredHeading[]> = {
  [K in HeadingText<H>]: string;
};

export interface ArtifactSpec<H extends readonly RequiredHeading[]> {
  key: string;
  title: string;
  group: ArtifactGroup;
  position: number;
  purpose: string;
  requiredHeadings: H;
  includesMermaid: boolean;
  sections: (ctx: ArtifactContext) => SectionsFor<H>;
}

/**
 * Defines an Artifact Definition whose rendered Markdown is structurally
 * guaranteed to contain the title heading followed by every required heading
 * at its defined level and in catalog order.
 */
export function defineArtifact<const H extends readonly RequiredHeading[]>(
  spec: ArtifactSpec<H>,
): ArtifactDefinition {
  return {
    key: spec.key,
    title: spec.title,
    group: spec.group,
    position: spec.position,
    purpose: spec.purpose,
    requiredHeadings: spec.requiredHeadings,
    includesMermaid: spec.includesMermaid,
    render(ctx: ArtifactContext): string {
      const safeCtx = sanitizeArtifactContext(ctx);
      const sections = spec.sections(safeCtx) as Record<string, string | undefined>;
      const parts = [`# ${spec.title}`];
      for (const heading of spec.requiredHeadings) {
        const body = sections[heading.text];
        if (typeof body !== "string" || body.trim().length === 0) {
          throw new Error(
            `Artifact "${spec.key}" has no content for required heading "${heading.text}".`,
          );
        }
        parts.push(`${"#".repeat(heading.level)} ${heading.text}\n\n${body.trim()}`);
      }
      return `${parts.join("\n\n")}\n`;
    },
  };
}
