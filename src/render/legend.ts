import { DiagramSelection, EvidenceRef } from "../contracts";

export function renderEvidence(selection: DiagramSelection): string {
  const evidence = new Map<string, EvidenceRef>();

  for (const edge of selection.edges) {
    for (const item of edge.evidence) {
      const key = `${item.path}:${item.lineHint}:${item.excerpt}`;
      if (!evidence.has(key)) {
        evidence.set(key, item);
      }
    }
  }

  const items = [...evidence.values()].slice(0, 8);

  if (items.length === 0) {
    return "- No direct evidence references were captured for this scoped graph.";
  }

  return items
    .map((item) => {
      const location = item.lineHint ? `${item.path}:${item.lineHint}` : item.path;
      return `- \`${location}\`${item.excerpt ? ` - \`${item.excerpt}\`` : ""}`;
    })
    .join("\n");
}
