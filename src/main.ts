import "@fontsource/outfit/300.css";
import "@fontsource/outfit/600.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "./styles/tokens.css";
import "./styles/app.css";

import { Engine, SELECT, type Tool } from "./viewer/engine";
import { loadIfc, isIfcFile, LoadCancelled } from "./viewer/loader";
import { ModelStore, prettyClass, type ModelEntry, type TreeNode } from "./viewer/model-store";
import { TreePanel } from "./ui/tree-panel";
import { ClassesPanel } from "./ui/classes-panel";
import { PropsPanel } from "./ui/props-panel";
import { $, h, svg } from "./ui/dom";
import { icons } from "./ui/icons";
import { initAnalytics } from "./analytics";

initAnalytics();

// ---------- elements ----------
const workspace = $("workspace");
const leftPanel = $("left-panel");
const rightPanel = $("right-panel");
const nav = $("nav");
const fileInput = $("file-input") as HTMLInputElement;
const openBtn = $("open-btn");
const emptyEl = $("empty");
const toolbar = $("toolbar");
const toolHint = $("tool-hint");
const dropzone = $("dropzone");
const themeBtn = $("theme-toggle");
const progressEl = $("progress");
const alertEl = $("alert");

const mobile = window.matchMedia("(max-width: 820px)");

// ---------- engine & state ----------
const engine = new Engine($("canvas"));
const store = new ModelStore(engine);

type PanelName = "tree" | "classes";
let leftOpen: PanelName | null = null;
let selection: { entry: ModelEntry; localId: number | null; ids: number[] } | null = null;
let pendingSelection: { entry: ModelEntry; node: TreeNode; ids: number[] } | null = null;

const tree = new TreePanel(store, {
  select: (entry, node) => selectFromTree(entry, node),
  remove: (entry) => void removeModel(entry),
});
const classes = new ClassesPanel(store);
const props = new PropsPanel(store, {
  close: () => void engine.highlighter.clear(SELECT),
  hide: (entry, ids) => void store.setVisible(entry, ids, false).then(() => engine.highlighter.clear(SELECT)),
  isolate: (entry, ids) => void store.isolateItems(entry, ids),
});

store.onChange(() => {
  tree.refreshStates();
  if (leftOpen === "classes") classes.render();
  if (selection) refreshPropsActions();
});

// ---------- nav ----------
const navItems: Record<PanelName, HTMLButtonElement> = {
  tree: navButton("tree", "Model", icons.tree),
  classes: navButton("classes", "Classes", icons.classes),
};
nav.append(navItems.tree, navItems.classes);

function navButton(name: PanelName, label: string, icon: string) {
  return h(
    "button",
    { type: "button", class: "appnav__item", "aria-current": "false", disabled: true, onclick: () => toggleLeft(name) },
    svg(icon),
    h("span", {}, label),
  ) as HTMLButtonElement;
}

function toggleLeft(name: PanelName) {
  setLeft(leftOpen === name ? null : name);
}

function setLeft(name: PanelName | null) {
  leftOpen = name;
  for (const [k, btn] of Object.entries(navItems)) btn.setAttribute("aria-current", String(k === name));
  if (!name) {
    leftPanel.hidden = true;
  } else {
    if (mobile.matches) rightPanel.hidden = true;
    leftPanel.hidden = false;
    if (name === "tree") {
      leftPanel.replaceChildren(tree.el);
      leftPanel.setAttribute("aria-label", "Model tree");
    } else {
      classes.render();
      leftPanel.replaceChildren(classes.el);
      leftPanel.setAttribute("aria-label", "IFC classes");
    }
  }
  syncSheetState();
}

function syncSheetState() {
  workspace.classList.toggle("has-sheet", mobile.matches && (!leftPanel.hidden || !rightPanel.hidden));
}
mobile.addEventListener("change", syncSheetState);

// ---------- toolbar ----------
const toolButtons: Partial<Record<Tool, HTMLButtonElement>> = {};

function toolButton(label: string, icon: string, onclick: () => void, tool?: Tool) {
  const btn = h(
    "button",
    { type: "button", class: "tool", "aria-label": label, "aria-pressed": tool ? "false" : null, onclick },
    svg(icon),
    h("span", {}, label),
  ) as HTMLButtonElement;
  if (tool) toolButtons[tool] = btn;
  return btn;
}

toolbar.append(
  toolButton("Fit", icons.fit, () => void engine.fit()),
  h("span", { class: "tool-sep", "aria-hidden": "true" }),
  toolButton("Section", icons.section, () => engine.setTool("section"), "section"),
  toolButton("Measure", icons.measure, () => engine.setTool("measure"), "measure"),
  h("span", { class: "tool-sep", "aria-hidden": "true" }),
  toolButton("Screenshot", icons.camera, () => void screenshot()),
);

engine.onToolChange.add((tool: Tool) => {
  for (const [k, btn] of Object.entries(toolButtons)) btn!.setAttribute("aria-pressed", String(k === tool));
  if (tool === "select") {
    toolHint.hidden = true;
    return;
  }
  const text =
    tool === "section"
      ? mobile.matches
        ? "Double-tap a surface to cut."
        : "Double-click a surface to cut. Drag the arrow to move the plane."
      : mobile.matches
        ? "Double-tap two points to measure."
        : "Double-click two points to measure. Esc cancels.";
  toolHint.replaceChildren(
    h("span", {}, text),
    h(
      "button",
      {
        type: "button",
        class: "link",
        onclick: () => (tool === "section" ? engine.clearSections() : engine.clearMeasurements()),
      },
      "Clear",
    ),
  );
  toolHint.hidden = false;
});

async function screenshot() {
  const blob = await engine.screenshot();
  const first = [...store.entries.values()][0];
  const a = h("a", {
    href: URL.createObjectURL(blob),
    download: `${first ? first.name : "ifc-view"}.png`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- theme ----------
function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function applyTheme(theme: "light" | "dark", persist = false) {
  document.documentElement.dataset.theme = theme;
  if (persist) {
    try {
      localStorage.setItem("ifc-viewer-theme", theme);
    } catch {
      /* private mode */
    }
  }
  engine.applyTheme({
    background: cssVar("--scene-bg"),
    grid: cssVar("--scene-grid"),
    selection: cssVar("--scene-select"),
    measure: cssVar("--ink"),
  });
  const next = theme === "dark" ? "Light" : "Navy";
  themeBtn.replaceChildren(svg(theme === "dark" ? icons.sun : icons.moon));
  themeBtn.setAttribute("aria-label", `Switch to ${next} theme`);
  themeBtn.setAttribute("title", `${next} theme`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", cssVar("--surface"));
}

themeBtn.addEventListener("click", () =>
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true),
);
applyTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");

// ---------- selection ----------
engine.highlighter.events[SELECT].onHighlight.add(async (map) => {
  if (pendingSelection) {
    const { entry, node, ids } = pendingSelection;
    pendingSelection = null;
    showSelection(entry, node.localId, ids, node);
    return;
  }
  const [modelId, set] = Object.entries(map).find(([, s]) => s.size > 0) ?? [];
  const entry = modelId ? store.entries.get(modelId) : undefined;
  if (!entry || !set) return;
  const localId = set.values().next().value as number;
  showSelection(entry, localId, [...set]);
});

engine.highlighter.events[SELECT].onClear.add(() => {
  if (pendingSelection) return;
  clearSelection();
});

function showSelection(entry: ModelEntry, localId: number | null, ids: number[], node?: TreeNode) {
  selection = { entry, localId, ids };
  tree.setSelection(entry.id, localId);
  if (mobile.matches) setLeft(null);
  rightPanel.hidden = false;
  rightPanel.replaceChildren(props.el);
  if (localId !== null) void props.show(entry, localId, ids);
  else props.showGroup(entry, prettyClass(node?.category) || "Group", ids);
  syncSheetState();
}

function clearSelection() {
  selection = null;
  tree.setSelection(null, null);
  rightPanel.hidden = true;
  syncSheetState();
}

function refreshPropsActions() {
  if (!selection) return;
  const { entry, localId, ids } = selection;
  if (localId !== null) void props.show(entry, localId, ids);
}

async function selectFromTree(entry: ModelEntry, node: TreeNode) {
  const geom = new Set(entry.geometryIds);
  const ids = store.nodeIds(node).filter((id) => geom.has(id));
  if (!ids.length) {
    pendingSelection = null;
    await engine.highlighter.clear(SELECT);
    showSelection(entry, node.localId, [], node);
    return;
  }
  pendingSelection = { entry, node, ids };
  await engine.highlighter.highlightByID(SELECT, { [entry.id]: new Set(ids) }, true, false);
  // If the highlighter didn't fire (e.g. disabled while a tool is active), show anyway.
  if (pendingSelection) {
    pendingSelection = null;
    showSelection(entry, node.localId, ids, node);
  }
}

// ---------- loading ----------
let currentCancel: (() => void) | null = null;
const queue: File[] = [];
let busy = false;

function showProgress(value: number, stage: string, fileName: string) {
  progressEl.hidden = false;
  const pct = Math.round(value * 100);
  $("progress-fill").style.width = `${pct}%`;
  $("progress-label").textContent = `${stage} · ${fileName}`;
  $("progress-pct").textContent = `${pct}%`;
}

function showError(title: string, message: string) {
  $("alert-title").textContent = title;
  $("alert-body").textContent = message;
  alertEl.hidden = false;
}

function hideError() {
  alertEl.hidden = true;
}

$("alert-close").append(svg(icons.close));
$("alert-close").addEventListener("click", hideError);
$("alert-retry").addEventListener("click", () => {
  hideError();
  fileInput.click();
});
$("progress-cancel").addEventListener("click", () => {
  queue.length = 0;
  currentCancel?.();
});

function enqueue(files: Iterable<File>) {
  const list = [...files];
  const rejected = list.filter((f) => !isIfcFile(f));
  const accepted = list.filter(isIfcFile);
  if (rejected.length) {
    showError(
      "Only .ifc files can be opened.",
      rejected.length === 1
        ? `"${rejected[0].name}" isn't an IFC file.`
        : `${rejected.length} files weren't IFC files: ${rejected.map((f) => f.name).join(", ")}.`,
    );
  }
  if (!accepted.length) return;
  if (!rejected.length) hideError();
  queue.push(...accepted);
  void drain();
}

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const file = queue.shift()!;
    await loadOne(file);
  }
  busy = false;
  progressEl.hidden = true;
  updateChrome();
}

async function loadOne(file: File) {
  emptyEl.hidden = true;
  const started = performance.now();
  showProgress(0, "Reading file", file.name);
  const { promise, cancel } = loadIfc(engine, file, {
    onProgress: (v, stage) => showProgress(v, stage, file.name),
  });
  currentCancel = cancel;
  try {
    const { model, name, schema } = await promise;
    const entry = await store.add(model, name, schema);
    tree.expandDefaults(entry);
    tree.render();
    await engine.fit();
    if (store.entries.size === 1 && !mobile.matches) setLeft("tree");
    if (!entry.geometryIds.length) {
      showError(
        "Nothing to show in 3D.",
        `"${file.name}" opened, but it has no elements with geometry. The file may be incomplete.`,
      );
    }
    console.info(`[ifc-viewer] ${file.name} (${schema}) loaded in ${((performance.now() - started) / 1000).toFixed(1)}s`);
  } catch (err) {
    if (err instanceof LoadCancelled) return;
    console.error(err);
    showError(`"${file.name}" didn't open.`, (err as Error).message);
  } finally {
    currentCancel = null;
    updateChrome();
  }
}

async function removeModel(entry: ModelEntry) {
  if (selection?.entry === entry) clearSelection();
  await store.remove(entry.id);
  tree.render();
  if (leftOpen === "classes") classes.render();
  updateChrome();
  if (!store.entries.size) {
    engine.clearSections();
    engine.clearMeasurements();
    engine.setTool("select");
    await engine.fit();
  }
}

/** Shows or hides UI that only makes sense with a model open. */
function updateChrome() {
  const has = store.entries.size > 0;
  emptyEl.hidden = has || busy;
  toolbar.hidden = !has;
  openBtn.hidden = !has;
  for (const btn of Object.values(navItems)) btn.disabled = !has;
  if (!has) {
    setLeft(null);
    toolHint.hidden = true;
  }
}

// ---------- file input & drag and drop ----------
$("choose-btn").addEventListener("click", () => fileInput.click());
openBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files?.length) enqueue(fileInput.files);
  fileInput.value = "";
});

let dragDepth = 0;
const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");

window.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  dropzone.hidden = false;
});
window.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer!.dropEffect = "copy";
});
window.addEventListener("dragleave", (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropzone.hidden = true;
});
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropzone.hidden = true;
  if (e.dataTransfer?.files.length) enqueue(e.dataTransfer.files);
});

updateChrome();

// Exposed for debugging and automated tests.
declare global {
  interface Window {
    ifcViewer?: { engine: Engine; store: ModelStore; open(files: File[]): void };
  }
}
window.ifcViewer = { engine, store, open: (files) => enqueue(files) };
