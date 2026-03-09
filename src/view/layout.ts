import { DiagramSelection, EvidenceRef, VisualizationPayload } from "../contracts";
import { buildTopologicalVisualization } from "./topologyLayout";

interface SccResult {
  components: string[][];
  componentByNode: Map<string, number>;
}

export function buildVisualizationPayload(
  selection: DiagramSelection,
  explanation: string
): VisualizationPayload {
  const nodeRanks = computeTopologicalRanks(selection);
  const degreeByNode = computeDegrees(selection);
  const topology = buildTopologicalVisualization(selection, explanation, degreeByNode, nodeRanks);
  const evidence = dedupeEvidence(selection.edges.flatMap((edge) => edge.evidence)).slice(0, 12);

  return {
    title: selection.intent === "dataflow" ? "Visual Vibing Data Flow" : "Visual Vibing Architecture",
    intent: selection.intent,
    query: selection.query,
    summary: explanation,
    truncated: selection.truncated,
    generatedAt: new Date().toISOString(),
    width: topology.width,
    height: topology.height,
    nodes: topology.nodes,
    edges: topology.edges,
    evidence
  };
}

function computeTopologicalRanks(selection: DiagramSelection): Map<string, number> {
  const scc = findStronglyConnectedComponents(selection);
  const componentOutgoing = new Map<number, Set<number>>();
  const indegree = new Map<number, number>();
  const rankByComponent = new Map<number, number>();

  for (let index = 0; index < scc.components.length; index += 1) {
    componentOutgoing.set(index, new Set<number>());
    indegree.set(index, 0);
    rankByComponent.set(index, 0);
  }

  for (const edge of selection.edges) {
    const sourceComponent = scc.componentByNode.get(edge.sourceId);
    const targetComponent = scc.componentByNode.get(edge.targetId);
    if (sourceComponent === undefined || targetComponent === undefined || sourceComponent === targetComponent) {
      continue;
    }

    const targets = componentOutgoing.get(sourceComponent);
    if (targets && !targets.has(targetComponent)) {
      targets.add(targetComponent);
      indegree.set(targetComponent, (indegree.get(targetComponent) ?? 0) + 1);
    }
  }

  const queue = [...componentOutgoing.keys()]
    .filter((componentId) => (indegree.get(componentId) ?? 0) === 0)
    .sort((left, right) => compareComponentIds(scc, left, right));

  while (queue.length > 0) {
    const currentComponent = queue.shift();
    if (currentComponent === undefined) {
      continue;
    }

    const currentRank = rankByComponent.get(currentComponent) ?? 0;
    for (const targetComponent of componentOutgoing.get(currentComponent) ?? []) {
      const nextRank = Math.max(rankByComponent.get(targetComponent) ?? 0, currentRank + 1);
      rankByComponent.set(targetComponent, nextRank);
      indegree.set(targetComponent, (indegree.get(targetComponent) ?? 1) - 1);
      if ((indegree.get(targetComponent) ?? 0) <= 0) {
        queue.push(targetComponent);
        queue.sort((left, right) => compareComponentIds(scc, left, right));
      }
    }
  }

  const rankByNode = new Map<string, number>();
  for (const [nodeId, componentId] of scc.componentByNode.entries()) {
    rankByNode.set(nodeId, rankByComponent.get(componentId) ?? 0);
  }

  return rankByNode;
}

function findStronglyConnectedComponents(selection: DiagramSelection): SccResult {
  const outgoing = new Map<string, string[]>();
  for (const node of selection.nodes) {
    outgoing.set(node.id, []);
  }
  for (const edge of selection.edges) {
    outgoing.get(edge.sourceId)?.push(edge.targetId);
  }

  const indices = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  const componentByNode = new Map<string, number>();
  let index = 0;

  const visit = (nodeId: string): void => {
    indices.set(nodeId, index);
    lowLinks.set(nodeId, index);
    index += 1;
    stack.push(nodeId);
    onStack.add(nodeId);

    for (const targetId of outgoing.get(nodeId) ?? []) {
      if (!indices.has(targetId)) {
        visit(targetId);
        lowLinks.set(nodeId, Math.min(lowLinks.get(nodeId) ?? 0, lowLinks.get(targetId) ?? 0));
      } else if (onStack.has(targetId)) {
        lowLinks.set(nodeId, Math.min(lowLinks.get(nodeId) ?? 0, indices.get(targetId) ?? 0));
      }
    }

    if ((lowLinks.get(nodeId) ?? 0) !== (indices.get(nodeId) ?? 0)) {
      return;
    }

    const component: string[] = [];
    while (stack.length > 0) {
      const member = stack.pop();
      if (!member) {
        break;
      }
      onStack.delete(member);
      component.push(member);
      if (member === nodeId) {
        break;
      }
    }

    component.sort();
    const componentIndex = components.length;
    components.push(component);
    for (const member of component) {
      componentByNode.set(member, componentIndex);
    }
  };

  for (const node of selection.nodes.map((item) => item.id).sort()) {
    if (!indices.has(node)) {
      visit(node);
    }
  }

  return {
    components,
    componentByNode
  };
}

function compareComponentIds(scc: SccResult, left: number, right: number): number {
  const leftLabel = scc.components[left]?.[0] ?? "";
  const rightLabel = scc.components[right]?.[0] ?? "";
  return leftLabel.localeCompare(rightLabel);
}

function computeDegrees(selection: DiagramSelection): Map<string, number> {
  const result = new Map<string, number>();

  for (const node of selection.nodes) {
    result.set(node.id, 0);
  }

  for (const edge of selection.edges) {
    result.set(edge.sourceId, (result.get(edge.sourceId) ?? 0) + 1);
    result.set(edge.targetId, (result.get(edge.targetId) ?? 0) + 1);
  }

  return result;
}

function dedupeEvidence(items: EvidenceRef[]): EvidenceRef[] {
  const seen = new Set<string>();
  const result: EvidenceRef[] = [];

  for (const item of items) {
    const key = `${item.path}:${item.lineHint}:${item.excerpt}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}
