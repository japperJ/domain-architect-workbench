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
