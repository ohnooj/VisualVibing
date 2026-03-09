import * as vscode from "vscode";

import { extractQueryTerms } from "../chat/intent";
import { AnalysisSettings, DiagramIntent, GraphEdge, GraphNode, WorkspaceGraph } from "../contracts";
import { collectFilesFromRoots } from "./fileCollector";
import { buildWorkspaceGraph } from "./tsGraphBuilder";

interface GraphCacheEntry {
  signature: string;
  graph: WorkspaceGraph;
}

let cache: GraphCacheEntry | undefined;

export async function analyzeWorkspace(
  prompt: string,
  settings: AnalysisSettings,
  references: readonly vscode.ChatPromptReference[]
): Promise<WorkspaceGraph> {
  const workspaceFolders = vscode.workspace.workspaceFolders ?? [];

  if (workspaceFolders.length === 0) {
    return {
      nodes: [],
      edges: [],
      summary: {
        analyzedFiles: 0,
        truncated: false,
        rootPaths: []
      }
    };
  }

  const preferredPaths = [...extractPreferredPaths(references), ...extractActiveEditorPaths()];
  const queryTerms = extractQueryTerms(prompt);
  const rootPaths = workspaceFolders.map((folder) => folder.uri.fsPath);
  const collected = await collectFilesFromRoots(rootPaths, {
    maxFiles: settings.maxFiles,
    excludeGlobs: settings.excludeGlobs,
    preferredPaths,
    queryTerms
  });
  const signature = collected.files
    .map((file) => `${file.relativePath}:${Math.trunc(file.mtimeMs)}`)
    .join("|");

  if (cache?.signature === signature) {
    return {
      ...cache.graph,
      summary: {
        ...cache.graph.summary,
        truncated: collected.truncated
      }
    };
  }

  const graph = buildWorkspaceGraph(collected.files);
  graph.summary.truncated = collected.truncated;
  cache = { signature, graph };
  return graph;
}

export function selectDiagram(
  graph: WorkspaceGraph,
  prompt: string,
  intent: DiagramIntent,
  maxNodes: number
): { nodes: GraphNode[]; edges: GraphEdge[]; matchedTerms: string[]; reasoning: string[] } {
  const matchedTerms = extractQueryTerms(prompt);
  const allowedEdgeKinds =
    intent === "architecture"
      ? new Set<GraphEdge["kind"]>(["imports", "config", "http", "filesystem"])
      : new Set<GraphEdge["kind"]>(["calls", "dataflow", "config", "http", "filesystem", "imports"]);
  const scoredNodes = graph.nodes
    .map((node) => ({
      node,
      score: scoreNode(node, matchedTerms)
    }))
    .sort(
      (left, right) =>
        right.score - left.score || left.node.displayLabel.localeCompare(right.node.displayLabel)
    );

  const selectedIds = new Set<string>();
  const reasoning: string[] = [];

  for (const { node, score } of scoredNodes) {
    if (selectedIds.size >= maxNodes) {
      break;
    }

    if (score > 0 || selectedIds.size < Math.min(3, scoredNodes.length)) {
      selectedIds.add(node.id);
      if (score > 0) {
        reasoning.push(`Matched ${node.displayLabel} for query terms in its label, path, or responsibility.`);
      }
    }
  }

  const rankedEdges = graph.edges
    .filter((edge) => allowedEdgeKinds.has(edge.kind))
    .filter((edge) => selectedIds.has(edge.sourceId) || selectedIds.has(edge.targetId))
    .sort((left, right) => scoreEdge(right, selectedIds, matchedTerms) - scoreEdge(left, selectedIds, matchedTerms));

  for (const edge of rankedEdges) {
    if (selectedIds.size >= maxNodes && selectedIds.has(edge.sourceId) && selectedIds.has(edge.targetId)) {
      continue;
    }

    selectedIds.add(edge.sourceId);
    selectedIds.add(edge.targetId);

    if (selectedIds.size >= maxNodes) {
      break;
    }
  }

  const nodes = graph.nodes.filter((node) => selectedIds.has(node.id));
  const edges = graph.edges.filter(
    (edge) =>
      allowedEdgeKinds.has(edge.kind) && selectedIds.has(edge.sourceId) && selectedIds.has(edge.targetId)
  );

  if (reasoning.length === 0) {
    reasoning.push("No exact query-term match was found, so the graph is centered on the highest-connectivity modules.");
  }

  return {
    nodes,
    edges: edges.slice(0, Math.max(maxNodes * 2, 8)),
    matchedTerms,
    reasoning
  };
}

function extractPreferredPaths(references: readonly vscode.ChatPromptReference[]): string[] {
  const result: string[] = [];

  for (const reference of references) {
    const value = reference.value;
    if (value instanceof vscode.Uri) {
      result.push(value.fsPath.replace(/\\/g, "/"));
    } else if (value instanceof vscode.Location) {
      result.push(value.uri.fsPath.replace(/\\/g, "/"));
    }
  }

  return result;
}

function extractActiveEditorPaths(): string[] {
  const activeEditor = vscode.window.activeTextEditor;
  return activeEditor ? [activeEditor.document.uri.fsPath.replace(/\\/g, "/")] : [];
}

function scoreNode(node: GraphNode, matchedTerms: string[]): number {
  const haystack = [node.displayLabel, node.label, node.path, node.responsibility]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  let score = 0;

  for (const term of matchedTerms) {
    if (haystack.includes(term)) {
      score += 5;
    }
  }

  if (node.kind === "config" || node.kind === "http" || node.kind === "filesystem") {
    score += 1;
  }

  return score;
}

function scoreEdge(edge: GraphEdge, selectedIds: Set<string>, matchedTerms: string[]): number {
  let score = 0;
  if (selectedIds.has(edge.sourceId)) {
    score += 2;
  }

  if (selectedIds.has(edge.targetId)) {
    score += 2;
  }

  const haystack = `${edge.label} ${edge.payload ?? ""}`.toLowerCase();
  for (const term of matchedTerms) {
    if (haystack.includes(term)) {
      score += 3;
    }
  }

  if (edge.confidence === "high") {
    score += 2;
  }

  return score;
}
