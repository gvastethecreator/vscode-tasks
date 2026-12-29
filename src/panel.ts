import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { TASK_CODICONS } from "./codicons.ts";
import { menuIconMarkup } from "./menuIconSvg.ts";
import { SUPPORT_URL, type PanelState } from "./panelState.ts";
import { statusBarPreview } from "./statusBar.ts";

let panel: vscode.WebviewPanel | undefined;

export function openSettingsPanel(
  context: vscode.ExtensionContext,
  getState: () => PanelState,
  onMessage: (message: unknown) => void,
): void {
  if (panel) {
    panel.reveal(vscode.ViewColumn.Beside);
    postPanelState(getState());
    return;
  }

  const mediaRoot = vscode.Uri.joinPath(context.extensionUri, "media");
  panel = vscode.window.createWebviewPanel(
    "launchTasks.settings",
    "Launch Tasks",
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: false,
      localResourceRoots: [mediaRoot],
    },
  );
  panel.webview.html = renderHtml(panel.webview, mediaRoot);
  const messages = panel.webview.onDidReceiveMessage(onMessage);
  const editor = vscode.window.onDidChangeActiveTextEditor(() => postPanelState(getState()));
  const owned = panel;
  context.subscriptions.push(owned);
  panel.onDidDispose(() => {
    messages.dispose();
    editor.dispose();
    const index = context.subscriptions.indexOf(owned);
    if (index >= 0) {
      context.subscriptions.splice(index, 1);
    }
    panel = undefined;
  });
}

export function postPanelState(state: PanelState): void {
  void panel?.webview.postMessage({ type: "state", ...state, bar: statusBarPreview() });
}

function renderHtml(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
  const nonce = randomBytes(24).toString("base64url");
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, "panel.css"));
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, "panel.js"));
  const csp = [
    "default-src 'none'",
    "style-src " + webview.cspSource,
    "script-src 'nonce-" + nonce + "'",
  ].join("; ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Launch Tasks</title>
  <link rel="stylesheet" href="${styleUri}">
</head>
<body>
<main hidden>
<div><h1></h1><p id="line" role="status"></p><p id="diagnostics" hidden></p></div>
<section class="window" aria-label="Status bar and task menu">
<div class="editor"><div class="lines" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><div class="menu" role="group" aria-label="In the menu"></div></div>
<div class="bar"><div id="items"></div>
<div class="slots" role="group" aria-label="Slots on the bar"><button type="button" id="less" aria-label="One slot less"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 7.5h10v1H3z"/></svg></button><output></output><button type="button" id="more" aria-label="One slot more"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5C8 1.22386 7.77614 1 7.5 1C7.22386 1 7 1.22386 7 1.5V7H1.5C1.22386 7 1 7.22386 1 7.5C1 7.77614 1.22386 8 1.5 8H7V13.5C7 13.7761 7.22386 14 7.5 14C7.77614 14 8 13.7761 8 13.5V8H13.5C13.7761 8 14 7.77614 14 7.5C14 7.22386 13.7761 7 13.5 7H8V1.5Z"/></svg></button></div></div>
</section>
<section class="edit" aria-label="Selected button">
<div class="name"><button type="button" id="face" aria-haspopup="true"></button><input id="label" maxlength="40" spellcheck="false"><div class="order" role="group" aria-label="Button order"><button id="before" type="button" aria-label="Move left" title="Move left"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8.00023H3.70701L7.85301 3.85423C8.04801 3.65923 8.04801 3.34223 7.85301 3.14723C7.65801 2.95223 7.34101 2.95223 7.14601 3.14723L2.14601 8.14723C1.95101 8.34223 1.95101 8.65923 2.14601 8.85423L7.14601 13.8542C7.24401 13.9522 7.37201 14.0002 7.50001 14.0002C7.62801 14.0002 7.75601 13.9512 7.85401 13.8542C8.04901 13.6592 8.04901 13.3422 7.85401 13.1472L3.70801 9.00123H13.501C13.777 9.00123 14.001 8.77723 14.001 8.50123C14.001 8.22523 13.777 8.00123 13.501 8.00123L13.5 8.00023Z"/></svg></button><button id="after" type="button" aria-label="Move right" title="Move right"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.854 8.14576L8.854 3.14576C8.659 2.95076 8.342 2.95076 8.147 3.14576C7.952 3.34076 7.952 3.65776 8.147 3.85276L12.293 7.99876H2.5C2.224 7.99876 2 8.22276 2 8.49876C2 8.77476 2.224 8.99876 2.5 8.99876H12.293L8.147 13.1448C7.952 13.3398 7.952 13.6568 8.147 13.8518C8.245 13.9498 8.373 13.9978 8.501 13.9978C8.629 13.9978 8.757 13.9488 8.855 13.8518L13.855 8.85176C14.05 8.65676 14.05 8.33976 13.855 8.14476L13.854 8.14576Z"/></svg></button></div><button type="button" class="act main" id="toggle"></button><button type="button" class="act" id="source">Open definition</button></div>
<p id="details" hidden></p>
<div class="faces" role="group" aria-label="Pick one" hidden></div>
<div class="swatches" role="group" aria-label="Color"></div>
</section>
<section class="switches" aria-label="Behavior">
<button type="button" role="switch" data-key="RunningIndicator" aria-checked="false"><span class="box"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg></span><span>Mark what is running<small>A dot for background tasks, a spinner for short ones</small></span></button>
<button type="button" role="switch" data-key="Compact" aria-checked="false"><span class="box"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg></span><span>Menu only<small>One button for every task</small></span></button>
<button type="button" role="switch" data-key="RunningHighlight" aria-checked="false"><span class="box"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg></span><span>Highlight what is running<small>Use the status bar warning color</small></span></button>
<button type="button" role="switch" data-key="DefaultHide" aria-checked="false"><span class="box"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg></span><span>Start unconfigured tasks in the menu<small>Applies when a task has no visibility rule</small></span></button>
</section>
<details><summary>Default task color</summary>
  <div class="default"><input type="color" id="defaultPicker" aria-label="Pick the default color"><input id="defaultColor" maxlength="80" spellcheck="false" placeholder="Theme color or #hex" aria-label="Default task color"></div>
</details>
<footer><button id="inherit" type="button">Use inherited settings…</button><button type="button" id="factory">Factory defaults…</button><a href="${SUPPORT_URL}" id="supportLink">Star it on GitHub</a></footer>
</main>
<template id="glyphs">${TASK_CODICONS.map(id => `<span data-id="${id}">${menuIconMarkup(id)}</span>`).join("")}<span data-id="down"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.854 8.146C13.659 7.951 13.342 7.951 13.147 8.146L9.00096 12.292V2.5C9.00096 2.224 8.77696 2 8.50096 2C8.22496 2 8.00096 2.224 8.00096 2.5V12.293L3.85496 8.147C3.65996 7.952 3.34296 7.952 3.14796 8.147C2.95296 8.342 2.95296 8.659 3.14796 8.854L8.14796 13.854C8.24596 13.952 8.37396 14 8.50196 14C8.62996 14 8.75796 13.951 8.85596 13.854L13.856 8.854C14.051 8.659 14.051 8.342 13.856 8.147L13.854 8.146Z"/></svg></span></template>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
