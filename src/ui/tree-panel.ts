/**
 * Spatial tree: Project → Site → Building → Storey → elements, per model.
 * Rendered lazily (children appear on expand) so huge models stay fast.
 */
import { h, svg } from "./dom";
import { icons } from "./icons";
import { prettyClass, type ModelEntry, type ModelStore, type TreeNode } from "../viewer/model-store";

const PAGE = 300;

export interface TreeActions {
  select(entry: ModelEntry, node: TreeNode): void;
  remove(entry: ModelEntry): void;
}

interface RenderedRow {
  entry: ModelEntry;
  node: TreeNode;
  row: HTMLElement;
  eye: HTMLButtonElement;
}

export class TreePanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private expanded = new Set<string>();
  private shown = new Map<string, number>();
  private rows: RenderedRow[] = [];
  private selected: { modelId: string; localId: number | null; key?: string } | null = null;

  constructor(private store: ModelStore, private actions: TreeActions) {
    this.body = h("div", { class: "panel__body" });
    this.el = h(
      "div",
      { class: "panel__inner", style: "display:contents" },
      h("div", { class: "panel__head" }, h("h2", { class: "panel__title" }, "Model")),
      this.body,
    );
  }

  /** Expands the top spatial levels of a newly loaded model. */
  expandDefaults(entry: ModelEntry) {
    // Open Project → Site → Building; storeys stay closed until asked.
    const walk = (n: TreeNode, depth: number) => {
      if (depth <= 0) return;
      const cat = (n.category ?? "").toUpperCase();
      if (n !== entry.root && (n.localId === null || cat === "IFCBUILDINGSTOREY")) return;
      this.expanded.add(this.k(entry, n));
      n.children.forEach((c) => walk(c, depth - 1));
    };
    walk(entry.root, 4);
  }

  render() {
    this.rows = [];
    this.body.replaceChildren();
    if (!this.store.entries.size) {
      this.body.append(h("p", { class: "small" }, "No model open."));
      return;
    }
    for (const entry of this.store.entries.values()) {
      const list = h("ul", { class: "tree tree__model", role: "tree", "aria-label": entry.name });
      list.append(this.renderNode(entry, entry.root, true));
      this.body.append(list);
    }
  }

  /** Updates eye icons and dimming without rebuilding. */
  refreshStates() {
    for (const r of this.rows) this.applyState(r);
  }

  setSelection(modelId: string | null, localId: number | null) {
    this.selected = modelId ? { modelId, localId } : null;
    for (const r of this.rows) {
      const on = !!this.selected && r.entry.id === this.selected.modelId && r.node.localId !== null && r.node.localId === this.selected.localId;
      r.row.classList.toggle("is-selected", on);
      r.row.setAttribute("aria-selected", String(on));
    }
  }

  private pruneRows() {
    this.rows = this.rows.filter((r) => r.row.isConnected);
  }

  private k(entry: ModelEntry, node: TreeNode) {
    return `${entry.id}::${node.key}`;
  }

  private renderNode(entry: ModelEntry, node: TreeNode, isModelRoot = false): HTMLElement {
    const key = this.k(entry, node);
    const hasChildren = node.children.length > 0;
    const open = this.expanded.has(key);
    const li = h("li", { role: "treeitem", "aria-expanded": hasChildren ? String(open) : null });

    const toggle = h(
      "button",
      {
        type: "button",
        class: `tree__toggle${hasChildren ? "" : " tree__toggle--leaf"}`,
        "aria-label": open ? "Collapse" : "Expand",
        "aria-expanded": String(open),
        tabindex: hasChildren ? 0 : -1,
      },
      svg(icons.chevron),
    );

    const { name, meta } = this.labels(entry, node, isModelRoot);
    const text = h(
      "span",
      { class: "tree__text" },
      h("span", { class: "tree__name", title: name }, name),
      meta ? h("span", { class: "tree__meta" }, meta) : null,
    );

    const eye = h("button", { type: "button", class: "icon-btn icon-btn--sm eye" }) as HTMLButtonElement;
    const row = h(
      "div",
      { class: `tree__row${isModelRoot ? " tree__row--model" : ""}` },
      toggle,
      text,
      eye,
    );

    if (isModelRoot) {
      row.append(
        h(
          "button",
          {
            type: "button",
            class: "icon-btn icon-btn--sm",
            "aria-label": `Close ${entry.name}`,
            title: "Close model",
            onclick: (e: Event) => {
              e.stopPropagation();
              this.actions.remove(entry);
            },
          },
          svg(icons.close),
        ),
      );
    }

    const rendered: RenderedRow = { entry, node, row, eye };
    this.rows.push(rendered);
    this.applyState(rendered);
    if (this.selected && this.selected.modelId === entry.id && node.localId !== null && node.localId === this.selected.localId) {
      row.classList.add("is-selected");
    }

    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      if (hasChildren) void this.toggle(entry, node, li, isModelRoot);
    });
    eye.addEventListener("click", async (e) => {
      e.stopPropagation();
      const ids = this.store.nodeIds(node);
      const state = this.store.stateOf(entry, ids);
      await this.store.setVisible(entry, ids, state !== "visible");
    });
    row.addEventListener("click", () => this.actions.select(entry, node));
    row.addEventListener("dblclick", () => {
      if (hasChildren) void this.toggle(entry, node, li, isModelRoot);
    });

    li.append(row);
    if (hasChildren && open) li.append(this.renderChildren(entry, node));
    return li;
  }

  private renderChildren(entry: ModelEntry, node: TreeNode) {
    const key = this.k(entry, node);
    const ul = h("ul", { class: "tree", role: "group" });
    const limit = this.shown.get(key) ?? PAGE;
    node.children.slice(0, limit).forEach((c) => ul.append(this.renderNode(entry, c)));
    const rest = node.children.length - limit;
    if (rest > 0) {
      ul.append(
        h(
          "li",
          { class: "tree__more" },
          h(
            "button",
            {
              type: "button",
              class: "link",
              onclick: async () => {
                const next = limit + PAGE;
                this.shown.set(key, next);
                await this.store.loadNames(entry, idsOf(node.children.slice(limit, next)));
                ul.replaceWith(this.renderChildren(entry, node));
                this.pruneRows();
              },
            },
            `Show ${Math.min(rest, PAGE)} more of ${rest}`,
          ),
        ),
      );
    }
    return ul;
  }

  private async toggle(entry: ModelEntry, node: TreeNode, li: HTMLElement, isModelRoot: boolean) {
    const key = this.k(entry, node);
    if (this.expanded.has(key)) this.expanded.delete(key);
    else {
      this.expanded.add(key);
      const limit = this.shown.get(key) ?? PAGE;
      await this.store.loadNames(entry, idsOf(node.children.slice(0, limit)));
    }
    // Drop rows of the old subtree, then re-render this node in place.
    const fresh = this.renderNode(entry, node, isModelRoot);
    li.replaceWith(fresh);
    this.pruneRows();
    (fresh.querySelector(".tree__toggle") as HTMLElement | null)?.focus();
  }

  private labels(entry: ModelEntry, node: TreeNode, isModelRoot: boolean) {
    if (isModelRoot) {
      return { name: entry.name, meta: entry.schema };
    }
    const cls = prettyClass(node.category);
    if (node.localId === null) {
      return { name: cls || "Group", meta: String(node.children.length) };
    }
    const name = entry.names.get(node.localId);
    return name ? { name, meta: cls } : { name: cls || `#${node.localId}`, meta: "" };
  }

  private applyState(r: RenderedRow) {
    const state = this.store.stateOf(r.entry, this.store.nodeIds(r.node));
    const visible = state !== "hidden";
    r.eye.replaceChildren(svg(state === "hidden" ? icons.eyeOff : icons.eye));
    r.eye.setAttribute("aria-pressed", String(visible));
    r.eye.setAttribute("aria-label", visible ? "Hide" : "Show");
    r.eye.style.opacity = state === "mixed" ? "0.6" : "";
    r.row.classList.toggle("is-hidden", state === "hidden");
  }
}

function idsOf(nodes: TreeNode[]) {
  return nodes.map((n) => n.localId).filter((id): id is number => id !== null);
}
