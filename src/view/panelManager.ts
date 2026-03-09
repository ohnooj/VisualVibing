import * as vscode from "vscode";

import { VisualizationPayload } from "../contracts";
import { VisualVibingLogger } from "../logging/logger";
import { createNonce, getPanelHtml } from "./panelHtml";

type PanelInboundMessage =
  | {
      type: "ready";
    }
  | {
      type: "openEvidence";
      evidence: {
        path: string;
        lineHint?: number;
      };
    };

export class GraphPanelManager {
  private panel: vscode.WebviewPanel | undefined;
  private latestPayload: VisualizationPayload | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly logger: VisualVibingLogger
  ) {}

  showGraph(payload: VisualizationPayload): void {
    this.latestPayload = payload;
    const panel = this.ensurePanel();
    panel.reveal(vscode.ViewColumn.Beside, true);
    this.logger.info("panel.showGraph", {
      intent: payload.intent,
      nodeCount: payload.nodes.length,
      edgeCount: payload.edges.length,
      title: payload.title
    });
    this.postRenderMessage(payload);
  }

  showWelcomePanel(): void {
    const panel = this.ensurePanel();
    panel.reveal(vscode.ViewColumn.Beside, true);
    this.logger.info("panel.showWelcome", {
      hasLatestPayload: Boolean(this.latestPayload)
    });

    if (this.latestPayload) {
      this.postRenderMessage(this.latestPayload);
    }
  }

  reopenLastGraph(): void {
    if (!this.latestPayload) {
      this.logger.warn("panel.reopenLastGraph.missingPayload");
      void vscode.window.showInformationMessage("No Visual Vibing graph has been generated yet.");
      return;
    }

    const panel = this.ensurePanel();
    panel.reveal(vscode.ViewColumn.Beside, true);
    this.logger.info("panel.reopenLastGraph", {
      intent: this.latestPayload.intent,
      title: this.latestPayload.title
    });
    this.postRenderMessage(this.latestPayload);
  }

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) {
      return this.panel;
    }

    this.panel = vscode.window.createWebviewPanel(
      "visualVibingGraph",
      "Visual Vibing Graph",
      {
        viewColumn: vscode.ViewColumn.Beside,
        preserveFocus: true
      },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")]
      }
    );
    this.panel.iconPath = new vscode.ThemeIcon("graph-line");
    this.panel.webview.html = getPanelHtml(this.panel.webview, this.extensionUri, createNonce());
    this.panel.onDidDispose(() => {
      this.logger.info("panel.dispose");
      this.panel = undefined;
    });
    this.panel.webview.onDidReceiveMessage((message: PanelInboundMessage) => {
      void this.handleMessage(message);
    });
    this.logger.info("panel.create");

    return this.panel;
  }

  private postRenderMessage(payload: VisualizationPayload): void {
    void this.panel?.webview.postMessage({
      type: "renderGraph",
      payload
    });
  }

  private async handleMessage(message: PanelInboundMessage): Promise<void> {
    if (message.type === "ready") {
      this.logger.info("panel.ready");
      if (this.latestPayload) {
        this.postRenderMessage(this.latestPayload);
      }
      return;
    }

    if (message.type === "openEvidence") {
      this.logger.info("panel.openEvidence", {
        path: message.evidence.path,
        lineHint: message.evidence.lineHint
      });
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      if (!workspaceFolder) {
        this.logger.warn("panel.openEvidence.noWorkspace");
        return;
      }

      const uri = vscode.Uri.joinPath(workspaceFolder.uri, ...message.evidence.path.split("/"));
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document, {
        preview: true
      });

      if (typeof message.evidence.lineHint === "number") {
        const position = new vscode.Position(Math.max(message.evidence.lineHint - 1, 0), 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
      }
    }
  }
}
