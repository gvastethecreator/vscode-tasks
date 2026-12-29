import * as vscode from "vscode";
import { createHash } from "node:crypto";
import {
  buildSnapshot,
  isTaskRunning,
  panelState,
  rememberSnapshot,
  readSettings,
  runningTasks,
  type BuiltItem,
  type LoadSnapshot,
} from "./load.ts";
import { joinLabelEmoji, splitLabelEmoji } from "./emoji.ts";
import { disposeLog, log } from "./log.ts";
import { openSettingsPanel, postPanelState } from "./panel.ts";
import {
  isPanelMessageForKnownTask,
  parsePanelMessage,
  SUPPORT_URL,
  type PanelMessage,
} from "./panelState.ts";
import { DEFAULT_MENU_LABEL } from "./overflowButton.ts";
import {
  openTaskSource,
  changeStatusbarSettings,
  updateStatusbarSetting,
  updateTaskStatusbar,
} from "./persist.ts";
import { RefreshCoordinator } from "./refreshCoordinator.ts";
import { RecentTasks } from "./recentTasks.ts";
import { sameTask } from "./match.ts";
import {
  disposeTaskTerminalState,
  controlExecution,
  runOrFocusTask,
  watchTaskTerminals,
} from "./taskActions.ts";
import {
  applyRunningState,
  disposeStatusBar,
  OpenPanelCommand,
  RunTaskCommand,
  SelectTaskCommand,
  showTaskMenu,
  syncStatusBar,
  statusBarPreview,
} from "./statusBar.ts";

let items: BuiltItem[] = [];
let workspaceState: vscode.Memento;
const ORDER_KEY = "launchTasks.buttonOrder";

function reference({ identity }: BuiltItem): string {
  return createHash("sha256").update(identity.sourceUri + "\0" + identity.fingerprint).digest("hex");
}

async function resetButtons(mode: "inherit" | "defaults"): Promise<void> {
  if (await changeStatusbarSettings(mode) === vscode.ConfigurationTarget.Workspace) {
    await workspaceState.update(ORDER_KEY, undefined);
  }
}

async function arrange(message: Extract<PanelMessage, { type: "putOnBar" | "moveLeft" | "moveRight" }>): Promise<void> {
  const bar = statusBarPreview();
  const target = items.find(item => item.key === message.key);
  const settings = readSettings();
  if (!target || settings.compact || !bar.available.includes(target.key)) {
    throw new Error("This task is unavailable for the active file.");
  }
  const visible = bar.buttons.map(button => button.key);
  const at = visible.indexOf(target.key);
  const next = items.slice();
  const from = next.indexOf(target);
  if (message.type === "putOnBar") {
    if (at >= 0) return;
    if (visible.length >= 10) throw new Error("Take a button off the bar to free a slot first.");
    // Reserve a slot before editing a task source. Never save an open document.
    if (visible.length >= settings.limit) await updateStatusbarSetting("limit", visible.length + 1);
    if (target.attrs.hide) await updateTaskStatusbar(message.key, { hide: false });
    next.splice(from, 1);
    const last = next.findIndex(item => item.key === visible.at(-1));
    next.splice(last + 1, 0, target);
  } else {
    const neighbor = visible[at + (message.type === "moveLeft" ? -1 : 1)];
    const to = next.findIndex(item => item.key === neighbor);
    if (at < 0 || to < 0) return;
    next[from] = next[to];
    next[to] = target;
  }
  await workspaceState.update(ORDER_KEY, next.map(reference));
  if (items.includes(target)) {
    items = next;
    syncStatusBar(items, true);
    postPanelState(panelState());
  }
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let coordinator: RefreshCoordinator<LoadSnapshot> | undefined;
let panelMessageQueue: Promise<void> = Promise.resolve();

function asTask(value: unknown): vscode.Task | undefined {
  if (value && typeof value === "object" && "name" in value && "definition" in value) {
    return value as vscode.Task;
  }
}

function applySnapshot(snapshot: LoadSnapshot): void {
  const ranks = new Map(workspaceState.get<string[]>(ORDER_KEY, []).map((id, i) => [id, i]));
  items = ranks.size ? snapshot.items
    .map(item => ({ item, rank: ranks.get(reference(item)) ?? ranks.size }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item) : snapshot.items;
  rememberSnapshot(snapshot);
  syncStatusBar(items, snapshot.panel.hasWorkspace);
  postPanelState(snapshot.panel);
}

function reportRefreshFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  log("Failed to load tasks: " + message);
}

function requestRefresh(delay = 100): void {
  if (refreshTimer !== undefined) {
    clearTimeout(refreshTimer);
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    coordinator?.request();
  }, delay);
}

async function handlePanelMessage(message: PanelMessage): Promise<void> {
  try {
    switch (message.type) {
      case "ready":
        postPanelState(panelState());
        return;
      case "setDefaultHide":
        await updateStatusbarSetting("default.hide", message.enabled);
        break;
      case "setDefaultColor":
        await updateStatusbarSetting("default.color", message.color || undefined);
        break;
      case "setLimit":
        await updateStatusbarSetting("limit", message.limit);
        break;
      case "setCompact":
        await updateStatusbarSetting("compact", message.enabled);
        break;
      case "setSelectLabel":
        await updateStatusbarSetting("select.label", message.label.trim() || DEFAULT_MENU_LABEL);
        break;
      case "setSelectShowLabel":
        await updateStatusbarSetting("select.showLabel", message.enabled);
        break;
      case "setSelectColor":
        await updateStatusbarSetting("select.color", message.color || undefined);
        break;
      case "setSelectIcon":
        await updateStatusbarSetting("select.icon", message.icon || undefined);
        break;
      case "setRunningIndicator":
        await updateStatusbarSetting("running.indicator", message.enabled);
        break;
      case "setRunningHighlight":
        await updateStatusbarSetting("running.highlight", message.enabled);
        break;
      case "putOnBar":
      case "moveLeft":
      case "moveRight":
        await arrange(message);
        break;
      case "setTaskHide":
        await updateTaskStatusbar(message.key, { hide: message.hide });
        break;
      case "setTaskLabel": {
        const row = panelState().tasks.find((task) => task.key === message.key);
        const typed = splitLabelEmoji(message.label);
        const label = joinLabelEmoji(typed.emoji || row?.emoji || "", typed.text);
        await updateTaskStatusbar(message.key, { label });
        break;
      }
      case "setTaskEmoji": {
        const row = panelState().tasks.find((task) => task.key === message.key);
        const label = joinLabelEmoji(message.emoji, row?.label || row?.title || "");
        await updateTaskStatusbar(message.key, { label });
        break;
      }
      case "setTaskColor":
        await updateTaskStatusbar(message.key, { color: message.color.trim() });
        break;
      case "openTaskSource":
        await openTaskSource(message.key);
        return;
      case "resetSettings":
        await resetButtons("inherit");
        break;
      case "setDefaults":
        await resetButtons("defaults");
        break;
      case "openUrl":
        if (message.url === SUPPORT_URL) {
          await vscode.env.openExternal(vscode.Uri.parse(SUPPORT_URL));
        }
        return;
    }
    requestRefresh(0);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    log(text);
    postPanelState(panelState());
    // Do not await: the toast settles only on dismiss and would stall the message queue.
    void vscode.window.showErrorMessage(text);
  }
}

function receivePanelMessage(value: unknown): void {
  const message = parsePanelMessage(value);
  if (!message) {
    log("Ignored invalid settings panel message.");
    return;
  }
  if (!isPanelMessageForKnownTask(message, panelState().tasks)) {
    log("Ignored settings panel message for an unknown task.");
    return;
  }
  panelMessageQueue = panelMessageQueue.then(
    () => handlePanelMessage(message),
    () => handlePanelMessage(message),
  );
}

function isTaskSource(document: vscode.TextDocument): boolean {
  const path = document.uri.path.toLowerCase();
  if (path.endsWith("/.vscode/tasks.json")) {
    return true;
  }
  if (!path.endsWith(".code-workspace")) {
    return false;
  }
  const workspaceFile = vscode.workspace.workspaceFile;
  return workspaceFile?.path.toLowerCase().endsWith(".code-workspace") === true &&
    workspaceFile.toString() === document.uri.toString();
}

export function activate(context: vscode.ExtensionContext): void {
  workspaceState = context.workspaceState;
  const recentTasks = new RecentTasks(context.workspaceState);
  coordinator = new RefreshCoordinator(buildSnapshot, applySnapshot, reportRefreshFailure);
  const taskWatcher = vscode.workspace.createFileSystemWatcher("**/.vscode/tasks.json");
  const workspaceFile = vscode.workspace.workspaceFile?.path.toLowerCase().endsWith(".code-workspace")
    ? vscode.workspace.workspaceFile
    : undefined;
  const workspaceWatcher = workspaceFile
    ? vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(
          vscode.Uri.joinPath(workspaceFile, ".."),
          "*.code-workspace",
        ),
      )
    : undefined;
  context.subscriptions.push(
    vscode.commands.registerCommand(RunTaskCommand, (value: unknown) => {
      const task = asTask(value);
      if (task) {
        runOrFocusTask(task);
      } else {
        log("Ignored invalid task command argument.");
      }
    }),
    vscode.commands.registerCommand(SelectTaskCommand, async () => {
      const value = await showTaskMenu(recentTasks.keys);
      if (value?.type === "settings") {
        await vscode.commands.executeCommand(OpenPanelCommand);
      } else if (value?.type === "run") {
        runOrFocusTask(value.task);
      } else if (value?.type === "execution") {
        await controlExecution(value.execution, value.restart);
      } else if (value?.type === "clearRecent") {
        await recentTasks.clear();
      }
    }),
    vscode.commands.registerCommand(OpenPanelCommand, () => {
      openSettingsPanel(context, panelState, receivePanelMessage);
    }),
    vscode.commands.registerCommand("launchTasks.resetSettings", async () => {
      await resetButtons("inherit");
      requestRefresh(0);
    }),
    vscode.commands.registerCommand("launchTasks.setDefaults", async () => {
      await resetButtons("defaults");
      requestRefresh(0);
    }),
    watchTaskTerminals(),
    vscode.tasks.onDidStartTask((event) => {
      if (items.some((item) => sameTask(item.task, event.execution.task))) {
        void recentTasks.remember(event.execution.task).catch(() => {
          void vscode.window.showWarningMessage("The task started, but its recent reference could not be saved.");
        });
      }
    }),
    taskWatcher,
    taskWatcher.onDidCreate(() => requestRefresh()),
    taskWatcher.onDidChange(() => requestRefresh()),
    taskWatcher.onDidDelete(() => requestRefresh()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("tasks.statusbar")) {
        requestRefresh();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => requestRefresh()),
    // fetchTasks returns saved config, so refresh on save instead of every keystroke.
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (isTaskSource(document)) {
        requestRefresh(180);
      }
    }),
    vscode.tasks.onDidStartTask((event) => {
      applyRunningState(
        event.execution.task,
        items,
        isTaskRunning(event.execution.task, runningTasks()),
      );
      postPanelState(panelState());
    }),
    vscode.tasks.onDidEndTask((event) => {
      applyRunningState(
        event.execution.task,
        items,
        isTaskRunning(
          event.execution.task,
          vscode.tasks.taskExecutions
            .filter((execution) => execution !== event.execution)
            .map((execution) => execution.task),
        ),
      );
      postPanelState(panelState());
    }),
  );
  if (workspaceWatcher) {
    context.subscriptions.push(
      workspaceWatcher,
      workspaceWatcher.onDidCreate(() => requestRefresh()),
      workspaceWatcher.onDidChange(() => requestRefresh()),
      workspaceWatcher.onDidDelete(() => requestRefresh()),
    );
  }
  requestRefresh(0);
}

export function deactivate(): void {
  if (refreshTimer !== undefined) {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
  }
  coordinator?.dispose();
  coordinator = undefined;
  disposeTaskTerminalState();
  disposeStatusBar();
  disposeLog();
}
