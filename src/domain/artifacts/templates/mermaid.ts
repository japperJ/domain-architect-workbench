import type { ArtifactContext } from "../types";

const MAX_LABEL_LENGTH = 48;

/**
 * Makes a value safe to place inside a quoted Mermaid flowchart node label.
 * Characters that can terminate or restructure a node are removed, whitespace
 * is collapsed, and long labels are truncated so diagrams stay readable.
 */
export function sanitizeMermaidLabel(value: string, fallback = "Unnamed item"): string {
  const cleaned = value
    // Undo the Markdown inline escaping applied when the Artifact context is
    // sanitized, so the diagram label reflects the original Intake text.
    .replace(/\\([\\`*_[\]<>#~|+\-=.)])/g, "$1")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["\\`[\]{}()<>|#;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length === 0) {
    return fallback;
  }
  if (cleaned.length <= MAX_LABEL_LENGTH) {
    return cleaned;
  }
  return cleaned.slice(0, MAX_LABEL_LENGTH).trimEnd();
}

function affectedSystemLabels(ctx: ArtifactContext): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  ctx.affectedSystems.forEach((system, index) => {
    const label = sanitizeMermaidLabel(system, `Affected system ${index + 1}`);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  });
  return labels;
}

function declareNodes(lines: string[], labels: readonly string[]): void {
  labels.forEach((label, index) => {
    lines.push(`  N${index + 1}["${label}"]`);
  });
}

function chainNodes(lines: string[], labels: readonly string[]): void {
  for (let index = 0; index < labels.length - 1; index += 1) {
    lines.push(`  N${index + 1} --> N${index + 2}`);
  }
}

export function asIsFlowchart(ctx: ArtifactContext): string {
  const labels = affectedSystemLabels(ctx);
  if (labels.length === 0) {
    return [
      "flowchart LR",
      '  U["Client or Caller"] --> A["Affected Component"]',
      '  A --> D["Downstream System"]',
    ].join("\n");
  }
  const lines = ["flowchart LR"];
  declareNodes(lines, labels);
  chainNodes(lines, labels);
  return lines.join("\n");
}

export function toBeFlowchart(ctx: ArtifactContext): string {
  const labels = affectedSystemLabels(ctx);
  if (labels.length === 0) {
    return [
      "flowchart LR",
      '  U["Client or Caller"] --> C["Changed Component"]',
      '  C --> D["Downstream System"]',
      '  C -.-> N["To confirm: new or changed capability"]',
    ].join("\n");
  }
  const lines = ["flowchart LR"];
  declareNodes(lines, labels);
  chainNodes(lines, labels);
  lines.push(`  N${labels.length} -.-> P["To confirm: new or changed step"]`);
  return lines.join("\n");
}

export function contextMapFlowchart(ctx: ArtifactContext): string {
  const labels = affectedSystemLabels(ctx);
  if (labels.length === 0) {
    return [
      "flowchart LR",
      '  C1["Core Context"]',
      '  C2["Supporting Context"]',
      '  C3["External Context"]',
      '  C1 -.->|"To confirm relationship"| C2',
      '  C2 -.->|"To confirm relationship"| C3',
    ].join("\n");
  }

  const lines = ["flowchart LR"];
  declareNodes(lines, labels);
  if (labels.length === 1) {
    lines.push('  N1 -.->|"To confirm relationship"| P["To confirm: neighbouring context"]');
    return lines.join("\n");
  }
  if (labels.length <= 4) {
    for (let left = 0; left < labels.length; left += 1) {
      for (let right = left + 1; right < labels.length; right += 1) {
        lines.push(`  N${left + 1} -.->|"To confirm relationship"| N${right + 1}`);
      }
    }
    return lines.join("\n");
  }
  for (let index = 0; index < labels.length - 1; index += 1) {
    lines.push(`  N${index + 1} -.->|"To confirm relationship"| N${index + 2}`);
  }
  return lines.join("\n");
}

export function targetArchitectureFlowchart(ctx: ArtifactContext): string {
  const labels = affectedSystemLabels(ctx);
  if (labels.length === 0) {
    return [
      "flowchart TB",
      '  C["Client or Caller"] --> E["Entry Point or API"]',
      '  E --> S["Changed Component"]',
      '  S --> D["Data Store"]',
      '  S --> X["Downstream System"]',
      '  S -.-> P["To confirm: integration or data store"]',
    ].join("\n");
  }
  const lines = ["flowchart TB"];
  declareNodes(lines, labels);
  chainNodes(lines, labels);
  lines.push(`  N${labels.length} -.-> P["To confirm: integration or data store"]`);
  return lines.join("\n");
}
