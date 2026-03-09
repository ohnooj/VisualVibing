import * as vscode from "vscode";

import { analyzeWorkspace, selectDiagram } from "../analysis/workspace";
import { AnalysisSettings, DiagramSelection } from "../contracts";
import { explainSelection } from "../llm/explain";
import { VisualVibingLogger } from "../logging/logger";
import { buildVisualizationPayload } from "../view/layout";
import { GraphPanelManager } from "../view/panelManager";
import { classifyIntent } from "./intent";

export function createParticipant(
  context: vscode.ExtensionContext,
  panelManager: GraphPanelManager,
  logger: VisualVibingLogger
): vscode.ChatParticipant {
  const participant = vscode.chat.createChatParticipant(
    "local-dev.visual-vibing.visualVibing",
    async (request, chatContext, response, token) => {
      const settings = readSettings();
      const intent = classifyIntent(request.prompt, request.command);
      logger.info("chat.request.start", {
        command: request.command,
        intent,
        prompt: truncateValue(request.prompt, 400),
        referenceCount: request.references.length,
        historyLength: chatContext.history.length
      });

      try {
        response.progress("Analyzing the workspace for grounded repo structure.");
        const graph = await analyzeWorkspace(request.prompt, settings, request.references);
        logger.info("chat.request.analysisComplete", {
          intent,
          analyzedFiles: graph.summary.analyzedFiles,
          nodeCount: graph.nodes.length,
          edgeCount: graph.edges.length,
          truncated: graph.summary.truncated
        });

        if (graph.nodes.length === 0) {
          response.markdown(
            "I couldn't find any TypeScript or JavaScript files to analyze in the current workspace."
          );
          logger.warn("chat.request.noGraph", {
            intent,
            prompt: truncateValue(request.prompt, 200)
          });
          return {
            metadata: {
              intent,
              nodes: 0,
              edges: 0
            }
          };
        }

        response.progress("Selecting the modules and edges most relevant to your query.");
        const selected = selectDiagram(graph, request.prompt, intent, settings.maxNodes);
        const selection: DiagramSelection = {
          intent,
          query: request.prompt,
          nodes: selected.nodes,
          edges: selected.edges,
          matchedTerms: selected.matchedTerms,
          reasoning: selected.reasoning,
          truncated: graph.summary.truncated
        };
        logger.info("chat.request.selectionComplete", {
          intent,
          selectedNodes: selection.nodes.length,
          selectedEdges: selection.edges.length,
          matchedTerms: selection.matchedTerms
        });

        response.progress("Using the selected chat model to explain the grounded graph.");
        const explanation = await explainSelection(request, chatContext, selection, token);
        logger.info("chat.request.explanationComplete", {
          intent,
          explanationLength: explanation.length
        });

        response.markdown(renderResponseMarkdown(explanation, selection.truncated));
        panelManager.showGraph(buildVisualizationPayload(selection, explanation));

        if (settings.showEvidence) {
          streamEvidenceReferences(selection, response);
          logger.info("chat.request.evidenceStreamed", {
            intent
          });
        }

        logger.info("chat.request.complete", {
          intent,
          nodeCount: selection.nodes.length,
          edgeCount: selection.edges.length,
          truncated: selection.truncated
        });
        return {
          metadata: {
            intent,
            nodes: selection.nodes.length,
            edges: selection.edges.length,
            truncated: selection.truncated
          }
        };
      } catch (error) {
        logger.error("chat.request.failed", {
          intent,
          message: getErrorMessage(error)
        });
        return {
          errorDetails: {
            message: "Visual Vibing failed while building the explanation and graph. Check the log file for details."
          },
          metadata: {
            intent
          }
        };
      }
    }
  );

  participant.iconPath = new vscode.ThemeIcon("graph-line");
  participant.followupProvider = {
    provideFollowups(result: vscode.ChatResult) {
      const intent = result.metadata?.intent === "dataflow" ? "dataflow" : "architecture";
      if (intent === "dataflow") {
        return [
          {
            prompt: "Show the architecture around the same feature.",
            label: "Show architecture"
          },
          {
            prompt: "Which boundary is the most likely bug source here?",
            label: "Find bug boundary"
          }
        ];
      }

      return [
        {
          prompt: "Show the data flow for the most important value in this architecture.",
          label: "Show data flow"
        },
        {
          prompt: "Which boundary should I inspect first if behavior is wrong?",
          label: "Find bug boundary"
        }
      ];
    }
  };
  context.subscriptions.push(participant);
  return participant;
}

function renderResponseMarkdown(explanation: string, truncated: boolean): string {
  if (!truncated) {
    return explanation;
  }

  return `${explanation}\n\nThe graph window shows a scoped view because the workspace exceeded the configured analysis limit.`;
}

function streamEvidenceReferences(
  selection: DiagramSelection,
  response: vscode.ChatResponseStream
): void {
  const seen = new Set<string>();

  for (const edge of selection.edges) {
    for (const evidence of edge.evidence) {
      if (!evidence.lineHint) {
        continue;
      }

      const key = `${evidence.path}:${evidence.lineHint}`;
      if (seen.has(key)) {
        continue;
      }

      const uri = resolveWorkspaceUri(evidence.path);
      if (!uri) {
        continue;
      }

      seen.add(key);
      response.reference(
        new vscode.Location(uri, new vscode.Position(Math.max(evidence.lineHint - 1, 0), 0))
      );

      if (seen.size >= 4) {
        return;
      }
    }
  }
}

function resolveWorkspaceUri(relativePath: string): vscode.Uri | undefined {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    return undefined;
  }

  return vscode.Uri.joinPath(workspaceFolder.uri, ...relativePath.split("/"));
}

function readSettings(): AnalysisSettings {
  const configuration = vscode.workspace.getConfiguration("visualVibing");
  return {
    maxFiles: configuration.get<number>("analysis.maxFiles", 150),
    excludeGlobs: configuration.get<string[]>("analysis.excludeGlobs", [
      "node_modules",
      "out",
      "dist",
      "build",
      ".git",
      ".vscode-test"
    ]),
    maxNodes: configuration.get<number>("diagram.maxNodes", 12),
    showEvidence: configuration.get<boolean>("debug.showEvidence", true)
  };
}

function truncateValue(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }

  return String(error);
}
