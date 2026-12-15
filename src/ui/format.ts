const timestampFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return timestampFormatter.format(date);
}

export function revisionSourceLabel(source: string): string {
  switch (source) {
    case "generated":
      return "Generated";
    case "regenerated":
      return "Regenerated";
    case "edited":
      return "Edited";
    case "restored":
      return "Restored";
    default:
      return source;
  }
}

export function aiOutcomeLabel(outcome: string): string {
  switch (outcome) {
    case "not_requested":
      return "Not requested";
    case "applied":
      return "Applied";
    case "partial_fallback":
      return "Partially tailored with Fallback";
    case "fallback":
      return "Fallback to Deterministic Pack";
    default:
      return outcome;
  }
}

/** True when AI Tailoring was requested and at least one Artifact fell back. */
export function isAiFallbackOutcome(outcome: string): boolean {
  return outcome === "partial_fallback" || outcome === "fallback";
}
