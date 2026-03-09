interface LayeredNodeLike {
  id: string;
  rank: number;
  displayLabel: string;
}

interface LayeredEdgeLike {
  id: string;
  sourceId: string;
  targetId: string;
}

export interface OrderingGraph<TNode extends LayeredNodeLike, TEdge extends LayeredEdgeLike> {
  nodes: TNode[];
  edges: TEdge[];
}

export function optimizeRankOrdering<TNode extends LayeredNodeLike, TEdge extends LayeredEdgeLike>(
  graph: OrderingGraph<TNode, TEdge>,
  passes = 4
): Map<number, string[]> {
  let current = buildInitialRankOrdering(graph.nodes);
  let best = cloneRankOrdering(current);
  let bestCrossings = countAllCrossings(graph, current);

  for (let index = 0; index < passes; index += 1) {
    current = sweepOrdering(graph, current, "down");
    current = sweepOrdering(graph, current, "up");
    const currentCrossings = countAllCrossings(graph, current);
    if (currentCrossings < bestCrossings) {
      best = cloneRankOrdering(current);
      bestCrossings = currentCrossings;
    }
  }

  return best;
}

function buildInitialRankOrdering<TNode extends LayeredNodeLike>(nodes: TNode[]): Map<number, string[]> {
  const ordering = new Map<number, string[]>();

  for (const node of nodes) {
    const rankNodes = ordering.get(node.rank) ?? [];
    rankNodes.push(node.id);
    ordering.set(node.rank, rankNodes);
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const [rank, rankNodes] of ordering.entries()) {
    rankNodes.sort((leftId, rightId) => compareNodes(nodeById, leftId, rightId));
    ordering.set(rank, rankNodes);
  }

  return ordering;
}

function sweepOrdering<TNode extends LayeredNodeLike, TEdge extends LayeredEdgeLike>(
  graph: OrderingGraph<TNode, TEdge>,
  currentOrdering: Map<number, string[]>,
  direction: "down" | "up"
): Map<number, string[]> {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const nextOrdering = cloneRankOrdering(currentOrdering);
  const ranks = [...nextOrdering.keys()].sort((left, right) => left - right);
  const targetRanks = direction === "down" ? ranks.slice(1) : ranks.slice(0, -1).reverse();

  for (const rank of targetRanks) {
    const adjacentRank = direction === "down" ? rank - 1 : rank + 1;
    const adjacentNodes = nextOrdering.get(adjacentRank);
    const rankNodes = nextOrdering.get(rank);
    if (!adjacentNodes || !rankNodes) {
      continue;
    }

    const adjacentIndex = new Map(adjacentNodes.map((nodeId, index) => [nodeId, index]));
    const currentIndex = new Map(rankNodes.map((nodeId, index) => [nodeId, index]));

    rankNodes.sort((leftId, rightId) => {
      const leftMedian = computeNeighborMedian(graph, nodeById, leftId, adjacentRank, adjacentIndex, direction);
      const rightMedian = computeNeighborMedian(graph, nodeById, rightId, adjacentRank, adjacentIndex, direction);

      if (leftMedian !== rightMedian) {
        return leftMedian - rightMedian;
      }

      const leftCurrent = currentIndex.get(leftId) ?? 0;
      const rightCurrent = currentIndex.get(rightId) ?? 0;
      if (leftCurrent !== rightCurrent) {
        return leftCurrent - rightCurrent;
      }

      return compareNodes(nodeById, leftId, rightId);
    });
  }

  return nextOrdering;
}

function computeNeighborMedian<TNode extends LayeredNodeLike, TEdge extends LayeredEdgeLike>(
  graph: OrderingGraph<TNode, TEdge>,
  nodeById: Map<string, TNode>,
  nodeId: string,
  adjacentRank: number,
  adjacentIndex: Map<string, number>,
  direction: "down" | "up"
): number {
  const neighborIndexes = graph.edges
    .filter((edge) => {
      const sourceRank = nodeById.get(edge.sourceId)?.rank ?? 0;
      const targetRank = nodeById.get(edge.targetId)?.rank ?? 0;
      if (direction === "down") {
        return edge.targetId === nodeId && sourceRank === adjacentRank && targetRank !== sourceRank;
      }

      return edge.sourceId === nodeId && targetRank === adjacentRank && targetRank !== sourceRank;
    })
    .map((edge) => adjacentIndex.get(direction === "down" ? edge.sourceId : edge.targetId))
    .filter((value): value is number => typeof value === "number")
    .sort((left, right) => left - right);

  if (neighborIndexes.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  const middle = Math.floor(neighborIndexes.length / 2);
  if (neighborIndexes.length % 2 === 1) {
    return neighborIndexes[middle];
  }

  return (neighborIndexes[middle - 1] + neighborIndexes[middle]) / 2;
}

function countAllCrossings<TNode extends LayeredNodeLike, TEdge extends LayeredEdgeLike>(
  graph: OrderingGraph<TNode, TEdge>,
  ordering: Map<number, string[]>
): number {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const ranks = [...ordering.keys()].sort((left, right) => left - right);
  let crossings = 0;

  for (const rank of ranks) {
    const sourceOrder = new Map((ordering.get(rank) ?? []).map((nodeId, index) => [nodeId, index]));
    const targetOrder = new Map((ordering.get(rank + 1) ?? []).map((nodeId, index) => [nodeId, index]));
    const edges = graph.edges.filter((edge) => {
      const sourceRank = nodeById.get(edge.sourceId)?.rank ?? 0;
      const targetRank = nodeById.get(edge.targetId)?.rank ?? 0;
      return sourceRank === rank && targetRank === rank + 1;
    });

    for (let leftIndex = 0; leftIndex < edges.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < edges.length; rightIndex += 1) {
        const leftEdge = edges[leftIndex];
        const rightEdge = edges[rightIndex];
        const leftSource = sourceOrder.get(leftEdge.sourceId) ?? 0;
        const rightSource = sourceOrder.get(rightEdge.sourceId) ?? 0;
        const leftTarget = targetOrder.get(leftEdge.targetId) ?? 0;
        const rightTarget = targetOrder.get(rightEdge.targetId) ?? 0;
        if ((leftSource < rightSource && leftTarget > rightTarget) ||
          (leftSource > rightSource && leftTarget < rightTarget)) {
          crossings += 1;
        }
      }
    }
  }

  return crossings;
}

function compareNodes<TNode extends LayeredNodeLike>(
  nodeById: Map<string, TNode>,
  leftId: string,
  rightId: string
): number {
  const leftLabel = nodeById.get(leftId)?.displayLabel ?? leftId;
  const rightLabel = nodeById.get(rightId)?.displayLabel ?? rightId;
  return leftLabel.localeCompare(rightLabel) || leftId.localeCompare(rightId);
}

function cloneRankOrdering(ordering: Map<number, string[]>): Map<number, string[]> {
  return new Map([...ordering.entries()].map(([rank, nodeIds]) => [rank, [...nodeIds]]));
}
