import * as vscode from "vscode";

import { createParticipant } from "./chat/participant";
import { VisualVibingLogger } from "./logging/logger";
import { GraphPanelManager } from "./view/panelManager";

export function activate(context: vscode.ExtensionContext): void {
  const logger = new VisualVibingLogger(context.globalStorageUri);
  const panelManager = new GraphPanelManager(context.extensionUri, logger);
  logger.info("extension.activate", {
    extensionUri: context.extensionUri.fsPath,
    globalStorageUri: context.globalStorageUri.fsPath
  });
  createParticipant(context, panelManager, logger);

  const startChatCommand = vscode.commands.registerCommand(
    "visualVibing.startChat",
    async () => {
      logger.info("command.startChat");
      panelManager.showWelcomePanel();

      try {
        await vscode.commands.executeCommand(
          "workbench.action.chat.open",
          "@visualvibing /architecture explain this repo",
          true
        );
        logger.info("command.startChat.chatOpened");
      } catch (error) {
        logger.warn("command.startChat.chatOpenFailed", {
          message: getErrorMessage(error)
        });
        void vscode.window.showInformationMessage(
          "Visual Vibing opened its graph window. Open Chat and ask @visualvibing /architecture explain this repo."
        );
      }
    }
  );
  const reopenGraphCommand = vscode.commands.registerCommand(
    "visualVibing.reopenLastGraph",
    () => {
      logger.info("command.reopenLastGraph");
      panelManager.reopenLastGraph();
    }
  );
  const openLogCommand = vscode.commands.registerCommand(
    "visualVibing.openLogFile",
    async () => {
      logger.info("command.openLogFile");
      await logger.openLogFile();
    }
  );

  context.subscriptions.push(startChatCommand, reopenGraphCommand, openLogCommand, logger);
}

export function deactivate(): void {}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }

  return String(error);
}
