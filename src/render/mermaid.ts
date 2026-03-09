import { DiagramIntent, DiagramSelection, GraphEdge, GraphNode } from "../contracts";

export function renderMermaid(selection: DiagramSelection): string {
  const direction = "TD";
  const lines = [`flowchart ${direction}`];

  for (const node of selection.nodes) {
    lines.push(`  ${sanitize(node.id)}["${escapeLabel(node.displayLabel)}"]`);
  }

  for (const edge of selection.edges) {
    lines.push(
      `  ${sanitize(edge.sourceId)} -->|${escapeLabel(renderEdgeLabel(edge, selection.intent))}| ${sanitize(edge.targetId)}`
    );
  }

  return lines.join("\n");
}

export function renderNodeDetails(nodes: GraphNode[]): string {
  if (nodes.length === 0) {
    return "- No relevant nodes were found in the current workspace scope.";
  }

  return nodes
    .map((node) => `- **${node.displayLabel}**: ${node.responsibility}${node.path ? ` (${node.path})` : ""}`)
    .join("\n");
}

export function renderEdgeDetails(edges: GraphEdge[]): string {
  if (edges.length === 0) {
    return "- No relevant edges were found in the current workspace scope.";
  }

  return edges
    .map((edge) => {
      const payload = edge.payload ? ` Payload: \`${edge.payload}\`.` : "";
      return `- **${edge.label}** (${edge.kind}, ${edge.confidence} confidence).${payload}`;
    })
    .join("\n");
}

function renderEdgeLabel(edge: GraphEdge, intent: DiagramIntent): string {
  if (intent === "architecture") {
    return edge.kind === "imports" ? `imports: ${edge.label}` : edge.kind;
  }

  return edge.payload ? `${edge.label} | ${edge.payload}` : edge.label;
}

function sanitize(value: string): string {
  return value.replace(/[^a-zA-Z0-9_]/g, "_");
}

function escapeLabel(value: string): string {
  return value.replace(/"/g, '\\"');
}
