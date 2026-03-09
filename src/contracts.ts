export type DiagramIntent = "architecture" | "dataflow";

export type GraphNodeKind =
  | "module"
  | "external"
  | "config"
  | "http"
  | "filesystem";

export type GraphEdgeKind = "imports" | "calls" | "dataflow" | "config" | "http" | "filesystem";

export interface EvidenceRef {
  path: string;
  symbol?: string;
  lineHint?: number;
  excerpt?: string;
}

export interface GraphNode {
  id: string;
  label: string;
  displayLabel: string;
  kind: GraphNodeKind;
  path?: string;
  symbol?: string;
  responsibility: string;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: GraphEdgeKind;
  label: string;
  payload?: string;
  evidence: EvidenceRef[];
  confidence: "high" | "medium" | "low";
}

export interface WorkspaceGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary: {
    analyzedFiles: number;
    truncated: boolean;
    rootPaths: string[];
  };
}

export interface DiagramSelection {
  intent: DiagramIntent;
  query: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  matchedTerms: string[];
  reasoning: string[];
  truncated: boolean;
}

export interface DiagramArtifact {
  mermaid: string;
  nodeDetails: string;
  edgeDetails: string;
  evidence: string;
}

export interface VisualizationNode {
  id: string;
  label: string;
  displayLabel: string;
  kind: GraphNodeKind;
  responsibility: string;
  path?: string;
  degree: number;
  rank: number;
  order: number;
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface VisualizationPoint {
  x: number;
  y: number;
}

export interface VisualizationEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: GraphEdgeKind;
  label: string;
  payload?: string;
  confidence: "high" | "medium" | "low";
  evidence: EvidenceRef[];
  routePoints: VisualizationPoint[];
  sourcePortIndex: number;
  targetPortIndex: number;
  sourcePortCount: number;
  targetPortCount: number;
  laneIndex: number;
  laneCount: number;
  isLongEdge: boolean;
  isSameRankEdge: boolean;
}

export interface VisualizationPayload {
  title: string;
  intent: DiagramIntent;
  query: string;
  summary: string;
  truncated: boolean;
  generatedAt: string;
  width: number;
  height: number;
  nodes: VisualizationNode[];
  edges: VisualizationEdge[];
  evidence: EvidenceRef[];
}

export interface AnalysisSettings {
  maxFiles: number;
  excludeGlobs: string[];
  maxNodes: number;
  showEvidence: boolean;
}

export interface CollectedFile {
  path: string;
  rootPath: string;
  relativePath: string;
  content: string;
  mtimeMs: number;
}
