import {
  DiagramSelection,
  GraphEdge,
  VisualizationEdge,
  VisualizationNode,
  VisualizationPayload,
  VisualizationPoint
} from "../contracts";
import { optimizeRankOrdering } from "./crossingReduction";

const PADDING_X = 120;
const PADDING_Y = 96;
const NODE_WIDTH = 180;
const NODE_HEIGHT = 68;
const NODE_GAP_X = 72;
const ROW_GAP = 190;
const SLOT_GAP_X = NODE_WIDTH + NODE_GAP_X;
const MIN_WIDTH = 900;
const MIN_HEIGHT = 540;
const EDGE_LANE_GAP = 18;
const PORT_SPACING = 18;
const ROUTE_CURVE_MIN = 34;
const ROUTE_CURVE_MAX = 78;
const SAME_RANK_OFFSET_X = 92;
const SAME_RANK_OFFSET_Y = 36;

interface LayeredNode {
  id: string;
  rank: number;
  displayLabel: string;
  isVirtual: boolean;
}

interface LayeredEdge {
  id: string;
  originalEdgeId: string;
  sourceId: string;
  targetId: string;
}

interface LayeredGraph {
  nodes: LayeredNode[];
  edges: LayeredEdge[];
  nodeById: Map<string, LayeredNode>;
  chainsByOriginalEdge: Map<string, string[]>;
  segmentsByOriginalEdge: Map<string, LayeredEdge[]>;
}

interface PortAssignment {
  sourcePortIndex: number;
  targetPortIndex: number;
  sourcePortCount: number;
  targetPortCount: number;
}

interface SegmentLane {
  laneIndex: number;
  laneCount: number;
}

export function buildTopologicalVisualization(
  selection: DiagramSelection,
  explanation: string,
  degreeByNode: Map<string, number>,
  nodeRanks: Map<string, number>
): Omit<VisualizationPayload, "title" | "intent" | "query" | "summary" | "truncated" | "generatedAt" | "evidence"> {
  const layeredGraph = buildLayeredGraph(selection, nodeRanks);
  const rankOrdering = optimizeRankOrdering(layeredGraph);
  const canvas = buildCanvas(rankOrdering);
  const visibleNodes = selection.nodes.map((node) => {
    const position = canvas.positions.get(node.id) ?? { x: PADDING_X, y: PADDING_Y };
    return {
      id: node.id,
      label: node.label,
      displayLabel: node.displayLabel,
      kind: node.kind,
      responsibility: node.responsibility,
      path: node.path,
      degree: degreeByNode.get(node.id) ?? 0,
      rank: nodeRanks.get(node.id) ?? 0,
      order: canvas.orderByNode.get(node.id) ?? 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      x: position.x,
      y: position.y
    };
  });
  const nodeById = new Map(visibleNodes.map((node) => [node.id, node]));
  const segmentLaneById = assignSegmentLanes(layeredGraph, canvas.orderByNode);
  const portByEdgeId = assignVisibleEdgePorts(selection, layeredGraph, canvas.orderByNode);
  const edges = selection.edges.map((edge) =>
    buildVisibleEdge(edge, layeredGraph, nodeById, canvas.positions, segmentLaneById, portByEdgeId.get(edge.id))
  );

  return {
    width: canvas.width,
    height: canvas.height,
    nodes: visibleNodes,
    edges
  };
}

function buildVisibleEdge(
  edge: GraphEdge,
  layeredGraph: LayeredGraph,
  nodeById: Map<string, VisualizationNode>,
  positions: Map<string, VisualizationPoint>,
  segmentLaneById: Map<string, SegmentLane>,
  port: PortAssignment | undefined
): VisualizationEdge {
  const chain = layeredGraph.chainsByOriginalEdge.get(edge.id) ?? [edge.sourceId, edge.targetId];
  const segments = layeredGraph.segmentsByOriginalEdge.get(edge.id) ?? [];
  const sourceRank = layeredGraph.nodeById.get(edge.sourceId)?.rank ?? 0;
  const targetRank = layeredGraph.nodeById.get(edge.targetId)?.rank ?? sourceRank;
  const sourceNode = nodeById.get(edge.sourceId);
  const targetNode = nodeById.get(edge.targetId);
  const ports = port ?? { sourcePortIndex: 0, targetPortIndex: 0, sourcePortCount: 1, targetPortCount: 1 };
  const routePoints =
    sourceNode && targetNode
      ? sourceRank === targetRank
        ? buildSameRankRoute(sourceNode, targetNode, ports)
        : buildRankedRoute(chain, segments, layeredGraph, positions, sourceNode, targetNode, ports, segmentLaneById)
      : [];
  const lane = segments.length > 0 ? (segmentLaneById.get(segments[0].id) ?? { laneIndex: 0, laneCount: 1 }) : {
    laneIndex: 0,
    laneCount: 1
  };

  return {
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    kind: edge.kind,
    label: edge.label,
    payload: edge.payload,
    confidence: edge.confidence,
    evidence: edge.evidence,
    routePoints,
    sourcePortIndex: ports.sourcePortIndex,
    targetPortIndex: ports.targetPortIndex,
    sourcePortCount: ports.sourcePortCount,
    targetPortCount: ports.targetPortCount,
    laneIndex: lane.laneIndex,
    laneCount: lane.laneCount,
    isLongEdge: chain.length > 2,
    isSameRankEdge: sourceRank === targetRank
  };
}

function buildLayeredGraph(selection: DiagramSelection, nodeRanks: Map<string, number>): LayeredGraph {
  const nodes: LayeredNode[] = selection.nodes.map((node) => ({
    id: node.id,
    rank: nodeRanks.get(node.id) ?? 0,
    displayLabel: node.displayLabel,
    isVirtual: false
  }));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edges: LayeredEdge[] = [];
  const chainsByOriginalEdge = new Map<string, string[]>();
  const segmentsByOriginalEdge = new Map<string, LayeredEdge[]>();

  for (const edge of selection.edges) {
    const sourceRank = nodeRanks.get(edge.sourceId) ?? 0;
    const targetRank = nodeRanks.get(edge.targetId) ?? sourceRank;
    const chain = [edge.sourceId];
    const segments: LayeredEdge[] = [];
    let previousId = edge.sourceId;

    for (let rank = sourceRank + 1; rank < targetRank; rank += 1) {
      const virtualId = `virtual:${edge.id}:${rank}`;
      const virtualNode: LayeredNode = {
        id: virtualId,
        rank,
        displayLabel: virtualId,
        isVirtual: true
      };
      nodes.push(virtualNode);
      nodeById.set(virtualId, virtualNode);
      chain.push(virtualId);

      const segment: LayeredEdge = {
        id: `${edge.id}:segment:${segments.length}`,
        originalEdgeId: edge.id,
        sourceId: previousId,
        targetId: virtualId
      };
      edges.push(segment);
      segments.push(segment);
      previousId = virtualId;
    }

    chain.push(edge.targetId);
    const finalSegment: LayeredEdge = {
      id: `${edge.id}:segment:${segments.length}`,
      originalEdgeId: edge.id,
      sourceId: previousId,
      targetId: edge.targetId
    };
    edges.push(finalSegment);
    segments.push(finalSegment);
    chainsByOriginalEdge.set(edge.id, chain);
    segmentsByOriginalEdge.set(edge.id, segments);
  }

  return {
    nodes,
    edges,
    nodeById,
    chainsByOriginalEdge,
    segmentsByOriginalEdge
  };
}

function buildCanvas(rankOrdering: Map<number, string[]>): {
  width: number;
  height: number;
  positions: Map<string, VisualizationPoint>;
  orderByNode: Map<string, number>;
} {
  const ranks = [...rankOrdering.keys()].sort((left, right) => left - right);
  const maxSlots = ranks.reduce((max, rank) => Math.max(max, rankOrdering.get(rank)?.length ?? 0), 1);
  const width = Math.max(MIN_WIDTH, PADDING_X * 2 + Math.max(maxSlots - 1, 0) * SLOT_GAP_X + NODE_WIDTH);
  const height = Math.max(MIN_HEIGHT, PADDING_Y * 2 + Math.max(ranks.length - 1, 0) * ROW_GAP + NODE_HEIGHT);
  const positions = new Map<string, VisualizationPoint>();
  const orderByNode = new Map<string, number>();

  ranks.forEach((rank) => {
    const nodeIds = rankOrdering.get(rank) ?? [];
    const rankWidth = Math.max(0, (nodeIds.length - 1) * SLOT_GAP_X) + NODE_WIDTH;
    const startX = (width - rankWidth) / 2 + NODE_WIDTH / 2;
    nodeIds.forEach((nodeId, index) => {
      positions.set(nodeId, {
        x: startX + index * SLOT_GAP_X,
        y: PADDING_Y + rank * ROW_GAP
      });
      orderByNode.set(nodeId, index);
    });
  });

  return { width, height, positions, orderByNode };
}

function buildRankedRoute(
  chain: string[],
  segments: LayeredEdge[],
  layeredGraph: LayeredGraph,
  positions: Map<string, VisualizationPoint>,
  sourceNode: VisualizationNode,
  targetNode: VisualizationNode,
  ports: PortAssignment,
  segmentLaneById: Map<string, SegmentLane>
): VisualizationPoint[] {
  const points: VisualizationPoint[] = [];

  segments.forEach((segment, index) => {
    const sourceLayerNode = layeredGraph.nodeById.get(segment.sourceId);
    const targetLayerNode = layeredGraph.nodeById.get(segment.targetId);
    const sourcePosition = positions.get(segment.sourceId);
    const targetPosition = positions.get(segment.targetId);
    if (!sourceLayerNode || !targetLayerNode || !sourcePosition || !targetPosition) {
      return;
    }

    const lane = segmentLaneById.get(segment.id) ?? { laneIndex: 0, laneCount: 1 };
    const start = sourceLayerNode.isVirtual || index > 0
      ? sourcePosition
      : getBottomPort(sourceNode, ports.sourcePortIndex, ports.sourcePortCount);
    const end = targetLayerNode.isVirtual || index < segments.length - 1
      ? targetPosition
      : getTopPort(targetNode, ports.targetPortIndex, ports.targetPortCount);
    appendRoutePoints(points, buildAdjacentRoute(start, end, lane));
  });

  if (points.length === 0 && chain.length > 1) {
    const fallbackStart = getBottomPort(sourceNode, ports.sourcePortIndex, ports.sourcePortCount);
    const fallbackEnd = getTopPort(targetNode, ports.targetPortIndex, ports.targetPortCount);
    return buildAdjacentRoute(fallbackStart, fallbackEnd, { laneIndex: 0, laneCount: 1 });
  }

  return points;
}

function assignSegmentLanes(layeredGraph: LayeredGraph, orderByNode: Map<string, number>): Map<string, SegmentLane> {
  const groups = new Map<string, LayeredEdge[]>();
  for (const edge of layeredGraph.edges) {
    const sourceRank = layeredGraph.nodeById.get(edge.sourceId)?.rank ?? 0;
    const targetRank = layeredGraph.nodeById.get(edge.targetId)?.rank ?? sourceRank;
    const groupKey = `${sourceRank}:${targetRank}`;
    const group = groups.get(groupKey) ?? [];
    group.push(edge);
    groups.set(groupKey, group);
  }

  const laneBySegmentId = new Map<string, SegmentLane>();
  for (const group of groups.values()) {
    group.sort((left, right) => {
      const leftSource = orderByNode.get(left.sourceId) ?? 0;
      const rightSource = orderByNode.get(right.sourceId) ?? 0;
      if (leftSource !== rightSource) {
        return leftSource - rightSource;
      }
      const leftTarget = orderByNode.get(left.targetId) ?? 0;
      const rightTarget = orderByNode.get(right.targetId) ?? 0;
      if (leftTarget !== rightTarget) {
        return leftTarget - rightTarget;
      }
      return left.id.localeCompare(right.id);
    });

    group.forEach((edge, index) => {
      laneBySegmentId.set(edge.id, {
        laneIndex: index,
        laneCount: group.length
      });
    });
  }

  return laneBySegmentId;
}

function assignVisibleEdgePorts(
  selection: DiagramSelection,
  layeredGraph: LayeredGraph,
  orderByNode: Map<string, number>
): Map<string, PortAssignment> {
  const outgoing = groupEdgesBy(selection.edges, (edge) => edge.sourceId);
  const incoming = groupEdgesBy(selection.edges, (edge) => edge.targetId);
  const sourcePorts = indexPorts(outgoing, layeredGraph, orderByNode, "outgoing");
  const targetPorts = indexPorts(incoming, layeredGraph, orderByNode, "incoming");
  const result = new Map<string, PortAssignment>();

  for (const edge of selection.edges) {
    result.set(edge.id, {
      sourcePortIndex: sourcePorts.indexByEdgeId.get(edge.id) ?? 0,
      targetPortIndex: targetPorts.indexByEdgeId.get(edge.id) ?? 0,
      sourcePortCount: sourcePorts.countByNodeId.get(edge.sourceId) ?? 1,
      targetPortCount: targetPorts.countByNodeId.get(edge.targetId) ?? 1
    });
  }

  return result;
}

function buildAdjacentRoute(start: VisualizationPoint, end: VisualizationPoint, lane: SegmentLane): VisualizationPoint[] {
  const laneOffset = (lane.laneIndex - (lane.laneCount - 1) / 2) * EDGE_LANE_GAP;
  const verticalSpan = Math.max(end.y - start.y, ROW_GAP / 2);
  const curveDepth = clamp(verticalSpan * 0.28, ROUTE_CURVE_MIN, ROUTE_CURVE_MAX);

  return [
    start,
    { x: start.x + laneOffset, y: start.y + curveDepth },
    { x: end.x + laneOffset, y: end.y - curveDepth },
    end
  ];
}

function buildSameRankRoute(source: VisualizationNode, target: VisualizationNode, ports: PortAssignment): VisualizationPoint[] {
  const start = getRightPort(source, ports.sourcePortIndex, ports.sourcePortCount);
  const end = getLeftPort(target, ports.targetPortIndex, ports.targetPortCount);
  const outerX = Math.max(start.x, end.x) + SAME_RANK_OFFSET_X + ports.sourcePortIndex * 10;
  const direction = source.y <= target.y ? 1 : -1;

  return [
    start,
    { x: outerX, y: start.y - SAME_RANK_OFFSET_Y },
    { x: outerX, y: end.y + direction * SAME_RANK_OFFSET_Y },
    end
  ];
}

function getBottomPort(node: VisualizationNode, portIndex: number, portCount: number): VisualizationPoint {
  return { x: node.x + computePortOffset(portIndex, portCount), y: node.y + node.height / 2 };
}

function getTopPort(node: VisualizationNode, portIndex: number, portCount: number): VisualizationPoint {
  return { x: node.x + computePortOffset(portIndex, portCount), y: node.y - node.height / 2 };
}

function getLeftPort(node: VisualizationNode, portIndex: number, portCount: number): VisualizationPoint {
  return { x: node.x - node.width / 2, y: node.y + computePortOffset(portIndex, portCount) };
}

function getRightPort(node: VisualizationNode, portIndex: number, portCount: number): VisualizationPoint {
  return { x: node.x + node.width / 2, y: node.y + computePortOffset(portIndex, portCount) };
}

function computePortOffset(portIndex: number, portCount: number): number {
  return portCount <= 1 ? 0 : (portIndex - (portCount - 1) / 2) * PORT_SPACING;
}

function indexPorts(
  edgeGroups: Map<string, GraphEdge[]>,
  layeredGraph: LayeredGraph,
  orderByNode: Map<string, number>,
  mode: "incoming" | "outgoing"
): { indexByEdgeId: Map<string, number>; countByNodeId: Map<string, number> } {
  const indexByEdgeId = new Map<string, number>();
  const countByNodeId = new Map<string, number>();

  for (const [nodeId, edges] of edgeGroups.entries()) {
    const sortedEdges = [...edges].sort((left, right) => {
      const leftOrder = adjacentAnchorOrder(left, layeredGraph, orderByNode, mode);
      const rightOrder = adjacentAnchorOrder(right, layeredGraph, orderByNode, mode);
      return leftOrder - rightOrder || left.id.localeCompare(right.id);
    });
    countByNodeId.set(nodeId, sortedEdges.length);
    sortedEdges.forEach((edge, index) => {
      indexByEdgeId.set(edge.id, index);
    });
  }

  return { indexByEdgeId, countByNodeId };
}

function adjacentAnchorOrder(
  edge: GraphEdge,
  layeredGraph: LayeredGraph,
  orderByNode: Map<string, number>,
  mode: "incoming" | "outgoing"
): number {
  const chain = layeredGraph.chainsByOriginalEdge.get(edge.id) ?? [edge.sourceId, edge.targetId];
  const anchorId = mode === "outgoing" ? chain[Math.min(1, chain.length - 1)] : chain[Math.max(chain.length - 2, 0)];
  return orderByNode.get(anchorId) ?? 0;
}

function groupEdgesBy(edges: GraphEdge[], keySelector: (edge: GraphEdge) => string): Map<string, GraphEdge[]> {
  const result = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const key = keySelector(edge);
    const group = result.get(key) ?? [];
    group.push(edge);
    result.set(key, group);
  }
  return result;
}

function appendRoutePoints(target: VisualizationPoint[], nextPoints: VisualizationPoint[]): void {
  nextPoints.forEach((point, index) => {
    const lastPoint = target[target.length - 1];
    if (index === 0 && lastPoint && lastPoint.x === point.x && lastPoint.y === point.y) {
      return;
    }
    target.push(point);
  });
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
