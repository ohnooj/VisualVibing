import * as path from "node:path";

import ts from "typescript";

import { CollectedFile, EvidenceRef, GraphEdge, GraphNode, WorkspaceGraph } from "../contracts";

interface AggregateEdge {
  sourceId: string;
  targetId: string;
  kind: GraphEdge["kind"];
  labels: Set<string>;
  payloads: Set<string>;
  evidence: EvidenceRef[];
  confidence: GraphEdge["confidence"];
}

interface FileContext {
  file: CollectedFile;
  moduleId: string;
  importedSymbolTargets: Map<string, string>;
  preferredLabels: Set<string>;
}

const HTTP_SYMBOLS = new Set(["fetch", "axios", "request", "post", "put", "patch", "delete", "get"]);
const FILESYSTEM_SYMBOLS = new Set(["readFile", "writeFile", "appendFile", "createReadStream", "createWriteStream"]);
const GENERIC_LABELS = new Set([
  "app",
  "controller",
  "handler",
  "helpers",
  "index",
  "main",
  "service",
  "services",
  "utils"
]);

export function buildWorkspaceGraph(files: CollectedFile[]): WorkspaceGraph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, AggregateEdge>();
  const relativeFileToModule = new Map<string, string>();

  for (const file of files) {
    const moduleId = getModuleId(file.relativePath);
    relativeFileToModule.set(file.relativePath, moduleId);
    ensureNode(nodes, {
      id: moduleId,
      label: getModuleLabel(file.relativePath),
      displayLabel: getModuleLabel(file.relativePath),
      kind: inferModuleKind(file.relativePath),
      path: file.relativePath,
      responsibility: inferResponsibility(file.relativePath)
    });
  }

  for (const file of files) {
    const sourceFile = ts.createSourceFile(
      file.path,
      file.content,
      ts.ScriptTarget.Latest,
      true,
      inferScriptKind(file.path)
    );

    const context: FileContext = {
      file,
      moduleId: getModuleId(file.relativePath),
      importedSymbolTargets: new Map<string, string>(),
      preferredLabels: new Set<string>()
    };

    collectPreferredNodeLabels(sourceFile, context);
    collectImports(sourceFile, context, files, relativeFileToModule, nodes, edges);
    collectCalls(sourceFile, context, nodes, edges);
    applyPreferredDisplayLabel(context, nodes);
  }

  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()].map(materializeEdge),
    summary: {
      analyzedFiles: files.length,
      truncated: false,
      rootPaths: [...new Set(files.map((file) => file.rootPath))]
    }
  };
}

function collectImports(
  sourceFile: ts.SourceFile,
  context: FileContext,
  files: CollectedFile[],
  relativeFileToModule: Map<string, string>,
  nodes: Map<string, GraphNode>,
  edges: Map<string, AggregateEdge>
): void {
  sourceFile.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) {
      return;
    }

    const importPath = node.moduleSpecifier.text;
    const resolvedModuleId = resolveImportTarget(context.file, importPath, files, relativeFileToModule);

    if (!resolvedModuleId) {
      const externalNodeId = ensureExternalNode(nodes, importPath);
      addEdge(edges, {
        sourceId: context.moduleId,
        targetId: externalNodeId,
        kind: "imports",
        label: importPath,
        confidence: "medium",
        evidence: [makeEvidence(context.file.relativePath, node, importPath)]
      });
      collectImportedBindings(node, externalNodeId, context.importedSymbolTargets);
      return;
    }

    addEdge(edges, {
      sourceId: context.moduleId,
      targetId: resolvedModuleId,
      kind: "imports",
      label: trimFileExtension(path.basename(importPath)),
      confidence: "high",
      evidence: [makeEvidence(context.file.relativePath, node, importPath)]
    });
    collectImportedBindings(node, resolvedModuleId, context.importedSymbolTargets);
  });
}

function collectCalls(
  sourceFile: ts.SourceFile,
  context: FileContext,
  nodes: Map<string, GraphNode>,
  edges: Map<string, AggregateEdge>
): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const call = describeCall(node.expression);
      const payload = summarizeArguments(node.arguments);
      const evidence = [makeEvidence(context.file.relativePath, node, call.expression)];

      if (call.objectName && context.importedSymbolTargets.has(call.objectName)) {
        addEdge(edges, {
          sourceId: context.moduleId,
          targetId: context.importedSymbolTargets.get(call.objectName) ?? context.moduleId,
          kind: "calls",
          label: call.expression,
          payload,
          confidence: "high",
          evidence
        });
        context.preferredLabels.add(call.methodName);
      } else if (context.importedSymbolTargets.has(call.expression)) {
        addEdge(edges, {
          sourceId: context.moduleId,
          targetId: context.importedSymbolTargets.get(call.expression) ?? context.moduleId,
          kind: "calls",
          label: call.expression,
          payload,
          confidence: "high",
          evidence
        });
        context.preferredLabels.add(call.expression);
      } else if (HTTP_SYMBOLS.has(call.methodName) || HTTP_SYMBOLS.has(call.expression)) {
        const httpNodeId = ensureBoundaryNode(nodes, "http", "HTTP Boundary", "Network requests and responses.");
        addEdge(edges, {
          sourceId: context.moduleId,
          targetId: httpNodeId,
          kind: "http",
          label: call.expression,
          payload,
          confidence: "medium",
          evidence
        });
      } else if (FILESYSTEM_SYMBOLS.has(call.methodName) || FILESYSTEM_SYMBOLS.has(call.expression)) {
        const fsNodeId = ensureBoundaryNode(
          nodes,
          "filesystem",
          "Filesystem",
          "Reads or writes files on disk."
        );
        addEdge(edges, {
          sourceId: context.moduleId,
          targetId: fsNodeId,
          kind: "filesystem",
          label: call.expression,
          payload,
          confidence: "medium",
          evidence
        });
      }
    }

    if (
      ts.isPropertyAccessExpression(node) &&
      node.expression.getText(sourceFile) === "process" &&
      node.name.getText(sourceFile) === "env"
    ) {
      const configNodeId = ensureBoundaryNode(nodes, "config", "Configuration", "Environment variables and config reads.");
      addEdge(edges, {
        sourceId: context.moduleId,
        targetId: configNodeId,
        kind: "config",
        label: "process.env",
        confidence: "high",
        evidence: [makeEvidence(context.file.relativePath, node, "process.env")]
      });
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
}

function collectPreferredNodeLabels(sourceFile: ts.SourceFile, context: FileContext): void {
  sourceFile.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (hasExportModifier(node) || isMeaningfulSymbol(node.name.text)) {
        context.preferredLabels.add(node.name.text);
      }
      return;
    }

    if (ts.isClassDeclaration(node) && node.name) {
      if (hasExportModifier(node) || isMeaningfulSymbol(node.name.text)) {
        context.preferredLabels.add(node.name.text);
      }
      return;
    }

    if (ts.isVariableStatement(node) && hasExportModifier(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && isMeaningfulSymbol(declaration.name.text)) {
          context.preferredLabels.add(declaration.name.text);
        }
      }
    }
  });
}

function applyPreferredDisplayLabel(
  context: FileContext,
  nodes: Map<string, GraphNode>
): void {
  const node = nodes.get(context.moduleId);
  if (!node) {
    return;
  }

  const preferredLabel = selectPreferredLabel(context.preferredLabels, node.label);
  node.displayLabel = preferredLabel;
  node.symbol = preferredLabel !== node.label ? preferredLabel : node.symbol;
}

function resolveImportTarget(
  file: CollectedFile,
  importPath: string,
  files: CollectedFile[],
  relativeFileToModule: Map<string, string>
): string | undefined {
  if (!importPath.startsWith(".")) {
    return undefined;
  }

  const directory = path.posix.dirname(file.relativePath);
  const base = path.posix.normalize(path.posix.join(directory, importPath));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    path.posix.join(base, "index.ts"),
    path.posix.join(base, "index.tsx"),
    path.posix.join(base, "index.js"),
    path.posix.join(base, "index.jsx")
  ];

  for (const candidate of candidates) {
    const match = relativeFileToModule.get(candidate);
    if (match) {
      return match;
    }
  }

  const exact = files.find((candidate) => candidate.relativePath === base);
  return exact ? getModuleId(exact.relativePath) : undefined;
}

function collectImportedBindings(
  node: ts.ImportDeclaration,
  targetId: string,
  targetMap: Map<string, string>
): void {
  const clause = node.importClause;
  if (!clause) {
    return;
  }

  if (clause.name) {
    targetMap.set(clause.name.text, targetId);
  }

  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    for (const element of clause.namedBindings.elements) {
      targetMap.set(element.name.text, targetId);
    }
  }

  if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
    targetMap.set(clause.namedBindings.name.text, targetId);
  }
}

function addEdge(
  edges: Map<string, AggregateEdge>,
  edge: {
    sourceId: string;
    targetId: string;
    kind: GraphEdge["kind"];
    label: string;
    payload?: string;
    evidence: EvidenceRef[];
    confidence: GraphEdge["confidence"];
  }
): void {
  const key = `${edge.sourceId}=>${edge.targetId}:${edge.kind}`;
  const aggregate = edges.get(key) ?? {
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    kind: edge.kind,
    labels: new Set<string>(),
    payloads: new Set<string>(),
    evidence: [],
    confidence: edge.confidence
  };

  aggregate.labels.add(edge.label);
  if (edge.payload) {
    aggregate.payloads.add(edge.payload);
  }

  aggregate.evidence.push(...edge.evidence);
  aggregate.confidence = strongerConfidence(aggregate.confidence, edge.confidence);
  edges.set(key, aggregate);
}

function materializeEdge(edge: AggregateEdge): GraphEdge {
  const label = [...edge.labels].slice(0, 3).join(", ");
  const payload = [...edge.payloads].slice(0, 2).join(" | ") || undefined;

  return {
    id: `${edge.sourceId}:${edge.targetId}:${edge.kind}`,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    kind: edge.kind,
    label,
    payload,
    evidence: dedupeEvidence(edge.evidence).slice(0, 4),
    confidence: edge.confidence
  };
}

function strongerConfidence(
  left: GraphEdge["confidence"],
  right: GraphEdge["confidence"]
): GraphEdge["confidence"] {
  const order = ["low", "medium", "high"];
  return order.indexOf(left) >= order.indexOf(right) ? left : right;
}

function describeCall(expression: ts.LeftHandSideExpression): {
  expression: string;
  methodName: string;
  objectName?: string;
} {
  if (ts.isPropertyAccessExpression(expression)) {
    return {
      expression: expression.getText(),
      methodName: expression.name.getText(),
      objectName: expression.expression.getText()
    };
  }

  return {
    expression: expression.getText(),
    methodName: expression.getText()
  };
}

function summarizeArguments(argumentsList: ts.NodeArray<ts.Expression>): string | undefined {
  const parts = argumentsList
    .slice(0, 3)
    .map((argument) => normalizeValue(argument.getText()))
    .filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : undefined;
}

function normalizeValue(value: string): string {
  return value.replace(/\s+/g, " ").slice(0, 40);
}

function makeEvidence(relativePath: string, node: ts.Node, excerpt: string): EvidenceRef {
  const sourceFile = node.getSourceFile();
  const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());

  return {
    path: relativePath,
    lineHint: line + 1,
    excerpt: normalizeValue(excerpt)
  };
}

function ensureNode(nodes: Map<string, GraphNode>, node: GraphNode): void {
  if (!nodes.has(node.id)) {
    nodes.set(node.id, node);
  }
}

function ensureExternalNode(nodes: Map<string, GraphNode>, importPath: string): string {
  const label = importPath.split("/")[0];
  const id = `external:${label}`;
  ensureNode(nodes, {
    id,
    label,
    displayLabel: label,
    kind: "external",
    responsibility: "External package or runtime dependency."
  });
  return id;
}

function ensureBoundaryNode(
  nodes: Map<string, GraphNode>,
  kind: GraphNode["kind"],
  label: string,
  responsibility: string
): string {
  const id = `${kind}:${label.toLowerCase().replace(/\s+/g, "-")}`;
  ensureNode(nodes, {
    id,
    label,
    displayLabel: label,
    kind,
    responsibility
  });
  return id;
}

function getModuleId(relativePath: string): string {
  return `module:${getModuleLabel(relativePath).toLowerCase()}`;
}

function getModuleLabel(relativePath: string): string {
  const parts = relativePath.split("/");
  const srcIndex = parts.indexOf("src");
  const workingParts = srcIndex >= 0 ? parts.slice(srcIndex + 1) : parts;

  if (workingParts.length <= 1) {
    return trimFileExtension(workingParts[0] ?? relativePath);
  }

  return trimFileExtension(workingParts[0]);
}

function selectPreferredLabel(candidates: Set<string>, fallback: string): string {
  const ranked = [...candidates]
    .map((candidate) => candidate.trim())
    .filter(Boolean)
    .filter((candidate) => isMeaningfulSymbol(candidate))
    .sort((left, right) => {
      const scoreDifference = scoreSymbol(right) - scoreSymbol(left);
      return scoreDifference !== 0 ? scoreDifference : left.localeCompare(right);
    });

  return ranked[0] ?? fallback;
}

function scoreSymbol(value: string): number {
  const normalized = value.toLowerCase();
  let score = 0;

  if (/[A-Z]/.test(value)) {
    score += 4;
  }

  if (/^[a-z]+([A-Z][a-z0-9]+)+$/.test(value)) {
    score += 4;
  }

  if (normalized.includes("get") || normalized.includes("load") || normalized.includes("create")) {
    score += 2;
  }

  if (normalized.includes("service") || normalized.includes("controller")) {
    score -= 2;
  }

  if (GENERIC_LABELS.has(normalized)) {
    score -= 6;
  }

  score += Math.min(value.length, 18) / 10;
  return score;
}

function isMeaningfulSymbol(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized.length > 1 && !GENERIC_LABELS.has(normalized);
}

function hasExportModifier(node: ts.Node): boolean {
  return (ts.getCombinedModifierFlags(node as ts.Declaration) & ts.ModifierFlags.Export) !== 0;
}

function inferModuleKind(relativePath: string): GraphNode["kind"] {
  if (/config|env|settings/.test(relativePath)) {
    return "config";
  }

  return "module";
}

function inferResponsibility(relativePath: string): string {
  if (/component|view|page|screen/.test(relativePath)) {
    return "UI-facing code for rendering or presentation.";
  }

  if (/route|controller|handler|api/.test(relativePath)) {
    return "Entry points that receive requests or events.";
  }

  if (/service|usecase|domain/.test(relativePath)) {
    return "Business logic and orchestration.";
  }

  if (/store|state|reducer/.test(relativePath)) {
    return "State management and data propagation.";
  }

  if (/repo|repository|dao|model|db/.test(relativePath)) {
    return "Persistence and data access.";
  }

  if (/config|env|settings/.test(relativePath)) {
    return "Configuration and environment access.";
  }

  return "Module in the analyzed workspace.";
}

function trimFileExtension(value: string): string {
  return value.replace(/\.(tsx?|jsx?)$/, "");
}

function dedupeEvidence(evidence: EvidenceRef[]): EvidenceRef[] {
  const seen = new Set<string>();
  const result: EvidenceRef[] = [];

  for (const item of evidence) {
    const key = `${item.path}:${item.lineHint}:${item.excerpt}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}

function inferScriptKind(filePath: string): ts.ScriptKind {
  if (filePath.endsWith(".tsx")) {
    return ts.ScriptKind.TSX;
  }

  if (filePath.endsWith(".jsx")) {
    return ts.ScriptKind.JSX;
  }

  if (filePath.endsWith(".js")) {
    return ts.ScriptKind.JS;
  }

  return ts.ScriptKind.TS;
}
