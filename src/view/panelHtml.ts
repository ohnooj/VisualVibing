import * as vscode from "vscode";

export function getPanelHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  nonce: string
): string {
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", "graphPanel.js"));
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", "graphPanel.css"));

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; img-src ${webview.cspSource} https:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link href="${styleUri}" rel="stylesheet" />
    <title>Visual Vibing Graph</title>
  </head>
  <body>
    <div class="shell">
      <header class="topbar">
        <div>
          <p class="eyebrow">Visual Vibing</p>
          <h1 id="title">Waiting for a graph</h1>
          <p id="query" class="subtle">Run @visualvibing in chat to render the latest visualization.</p>
        </div>
        <div class="meta">
          <span id="intentChip" class="chip">No data</span>
          <span id="timeChip" class="chip">Idle</span>
        </div>
      </header>
      <main class="content">
        <section class="canvas-pane">
          <div id="graphCanvas" class="graph-canvas">
            <button id="fitButton" type="button" class="fit-button">Fit</button>
            <div id="hoverCard" class="hover-card hidden"></div>
            <div id="welcomeState" class="welcome-state">
              <h2>How to Run Visual Vibing</h2>
              <p class="copy">
                Ask <code>@visualvibing</code> in Chat to generate the architecture or data flow view for this workspace.
              </p>
              <ol class="welcome-steps">
                <li>Open Chat or use the command palette entry <code>Visual Vibing</code>.</li>
                <li>Run <code>@visualvibing /architecture explain this repo</code>.</li>
                <li>Or run <code>@visualvibing /dataflow where does this value come from</code>.</li>
              </ol>
            </div>
            <div id="graphStage" class="graph-stage">
              <div id="graphViewport" class="graph-viewport">
                <svg id="edgesSvg" class="edges-layer"></svg>
                <div id="nodesLayer" class="nodes-layer"></div>
              </div>
            </div>
          </div>
        </section>
        <aside class="inspector-pane">
          <section class="panel-block">
            <h2>Summary</h2>
            <p id="summaryText" class="copy">
              Open Chat and ask <code>@visualvibing</code> about the repo. The grounded explanation and graph will appear here.
            </p>
          </section>
          <section class="panel-block">
            <h2>Selection</h2>
            <div id="selectionDetails" class="copy subtle">
              After the first graph loads, hover or click a node or edge to inspect it.
            </div>
          </section>
          <section class="panel-block">
            <h2>Evidence</h2>
            <ul id="evidenceList" class="detail-list">
              <li class="subtle">Evidence links will appear after the first query runs.</li>
            </ul>
          </section>
        </aside>
      </main>
    </div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
}

export function createNonce(): string {
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";

  for (let index = 0; index < 32; index += 1) {
    result += possible.charAt(Math.floor(Math.random() * possible.length));
  }

  return result;
}
