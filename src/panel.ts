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
  <main class="page">
    <header>
      <span>Launch Tasks</span>
      <span id="workspace"></span>
    </header>
    <section aria-labelledby="barTitle">
      <h1 id="barTitle">Status bar</h1>
      <p class="muted" id="statusLine" role="status"></p>
      <div class="preview-bar" id="preview" role="group" aria-label="Current status bar"></div>
    </section>

    <section aria-label="Workspace tasks">
      <div id="diagnostics" role="alert"></div>
      <div id="taskList" class="task-list"></div>
    </section>

    <details id="appearance">
      <summary>Appearance and limits <span id="slotCount"></span></summary>
      <div class="bar-card">
        <div class="toggles">
          <label class="option"><input id="defaultHide" type="checkbox"> Hide new tasks by default</label>
          <label class="option"><input id="compact" type="checkbox"> Menu only</label>
          <label class="option"><input id="runningIndicator" type="checkbox"> Running indicator</label>
          <label class="option"><input id="runningHighlight" type="checkbox"> Highlight running</label>
        </div>
        <div class="fields">
          <label class="field"><span>Task limit</span><input id="limit" type="number" min="0" max="10"></label>
          <div class="field">
            <span>Menu icon</span>
            <div class="icon-picker">
              <button type="button" class="icon-trigger" id="pickIcon" aria-label="Menu icon" aria-haspopup="listbox" aria-expanded="false" aria-controls="iconMenu">
                <span id="pickIconGlyph" aria-hidden="true"></span>
                <span id="pickIconId"></span>
              </button>
              <div class="icon-menu" id="iconMenu" hidden role="listbox" aria-label="Menu icons">${iconOptionsHtml()}</div>
            </div>
          </div>
          <div class="field">
            <span>Menu label</span>
            <span class="label-row">
              <label class="option"><input id="showSelectLabel" type="checkbox"> Show</label>
              <input id="selectLabel" type="text" maxlength="40" spellcheck="false" aria-label="Menu label">
            </span>
          </div>
          <label class="field">
            <span>Default color</span>
            <span class="color-row"><input id="defaultPicker" type="color" aria-label="Default color"><input id="defaultColor" type="text" maxlength="80" spellcheck="false" placeholder="Default"></span>
          </label>
          <label class="field">
            <span>Menu color</span>
            <span class="color-row"><input id="selectPicker" type="color" aria-label="Menu color"><input id="selectColor" type="text" maxlength="80" spellcheck="false" placeholder="Default"></span>
          </label>
        </div>
      </div>
    </details>

    <div class="footer">
      <div class="footer-actions">
        <button type="button" class="cmd secondary" id="resetSettings">Use inherited settings…</button>
        <button type="button" class="cmd secondary" id="setDefaults">Restore defaults…</button>
      </div>
      <p class="support">
        <a href="${SUPPORT_URL}" id="supportLink">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
          Star on GitHub
        </a>
      </p>
    </div>
    <div class="emoji-menu" id="emojiMenu" hidden role="listbox" aria-label="Emojis"></div>
  </main>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function iconOptionsHtml(): string {
  return TASK_CODICONS.map((id) => {
    return `<button type="button" class="icon-option" role="option" data-icon="${id}" title="${id}" aria-label="${id}" aria-selected="false">${menuIconMarkup(id)}</button>`;
  }).join("");
}
