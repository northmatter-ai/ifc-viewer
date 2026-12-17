/** Selected element: IFC class, Name, GlobalId, attributes and property sets. */
import { h, svg } from "./dom";
import { icons } from "./icons";
import { readProperties, type PropertyRow } from "../viewer/properties";
import type { ModelEntry, ModelStore } from "../viewer/model-store";

export interface PropsActions {
  close(): void;
  hide(entry: ModelEntry, ids: number[]): void;
  isolate(entry: ModelEntry, ids: number[]): void;
}

export class PropsPanel {
  readonly el: HTMLElement;
  private token = 0;

  constructor(private store: ModelStore, private actions: PropsActions) {
    this.el = h("div", { style: "display:contents" });
  }

  async show(entry: ModelEntry, localId: number, ids: number[]) {
    const token = ++this.token;
    this.el.replaceChildren(
      this.head("Loading…", "", null),
      h("div", { class: "panel__body" }, h("p", { class: "small" }, "Reading properties")),
    );
    let props;
    try {
      props = await readProperties(entry.model, localId);
    } catch (err) {
      if (token !== this.token) return;
      this.el.replaceChildren(
        this.head("Unavailable", "", null),
        h("div", { class: "panel__body" }, h("p", { class: "small" }, `Properties couldn't be read. ${(err as Error).message}`)),
      );
      return;
    }
    if (token !== this.token) return;

    const body = h("div", { class: "panel__body" });
    body.append(this.actionLinks(entry, ids));

    if (props.attributes.length) body.append(group("Attributes", props.attributes, true));
    for (const pset of props.psets) body.append(group(pset.name, pset.rows, true));
    if (!props.psets.length) body.append(h("p", { class: "small props__empty" }, "No property sets."));

    this.el.replaceChildren(this.head(props.name || props.ifcClass || `#${localId}`, props.ifcClass, props.globalId), body);
  }

  /** For category groups in the tree (no single item). */
  showGroup(entry: ModelEntry, title: string, ids: number[]) {
    ++this.token;
    const body = h(
      "div",
      { class: "panel__body" },
      this.actionLinks(entry, ids),
      h("p", { class: "small props__empty" }, `${ids.length.toLocaleString()} ${ids.length === 1 ? "element" : "elements"} in ${entry.name}.`),
    );
    this.el.replaceChildren(this.head(title, "Group", null), body);
  }

  private head(title: string, ifcClass: string, guid: string | null) {
    const copy = guid
      ? h(
          "button",
          {
            type: "button",
            class: "icon-btn icon-btn--sm",
            "aria-label": "Copy GlobalId",
            onclick: async (e: Event) => {
              const btn = e.currentTarget as HTMLElement;
              try {
                await navigator.clipboard.writeText(guid);
                btn.replaceChildren(svg(icons.check));
                setTimeout(() => btn.replaceChildren(svg(icons.copy)), 1200);
              } catch {
                /* clipboard may be blocked; ignore */
              }
            },
          },
          svg(icons.copy),
        )
      : null;
    return h(
      "div",
      { class: "panel__head" },
      h(
        "div",
        {},
        ifcClass ? h("div", { class: "label" }, ifcClass) : null,
        h("h2", { class: "panel__title" }, title),
        guid ? h("div", { class: "props__guid" }, h("span", {}, guid), copy) : null,
      ),
      h(
        "button",
        { type: "button", class: "icon-btn", "aria-label": "Close properties", onclick: () => this.actions.close() },
        svg(icons.close),
      ),
    );
  }

  private actionLinks(entry: ModelEntry, ids: number[]) {
    const geomIds = ids;
    return h(
      "div",
      { class: "panel__actions" },
      geomIds.length
        ? h("button", { type: "button", class: "link", onclick: () => this.actions.isolate(entry, geomIds) }, "Isolate")
        : null,
      geomIds.length
        ? h("button", { type: "button", class: "link", onclick: () => this.actions.hide(entry, geomIds) }, "Hide")
        : null,
      this.store.anyHidden
        ? h("button", { type: "button", class: "link", onclick: () => this.store.showAll() }, "Show all")
        : null,
    );
  }
}

function group(title: string, rows: PropertyRow[], open: boolean) {
  const details = h(
    "details",
    { class: "props__group", open },
    h("summary", {}, h("span", { class: "label" }, title), svg(icons.chevron)),
    h(
      "dl",
      { class: "props__rows" },
      rows.map((r) => h("div", { class: "props__row" }, h("dt", {}, r.name), h("dd", {}, r.value || "—"))),
    ),
  );
  return details;
}
