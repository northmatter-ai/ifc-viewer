/** Hide, show or isolate elements by IFC class (walls, slabs…) across all models. */
import { h, svg } from "./dom";
import { icons } from "./icons";
import { prettyClass, type ModelStore } from "../viewer/model-store";

export class ClassesPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;

  constructor(private store: ModelStore) {
    this.body = h("div", { class: "panel__body" });
    this.el = h(
      "div",
      { style: "display:contents" },
      h("div", { class: "panel__head" }, h("h2", { class: "panel__title" }, "Classes")),
      this.body,
    );
  }

  render() {
    const summary = this.store.classSummary();
    if (!summary.length) {
      this.body.replaceChildren(h("p", { class: "small" }, "No model open."));
      return;
    }
    const top = h(
      "div",
      { class: "panel__toolbar" },
      h("span", { class: "small" }, `${summary.length} ${summary.length === 1 ? "class" : "classes"}`),
      this.store.anyHidden
        ? h("button", { type: "button", class: "link", onclick: () => this.store.showAll() }, "Show all")
        : null,
    );
    const list = h("ul", { class: "classes" });
    for (const [cat, count] of summary) {
      const state = this.store.classState(cat);
      const visible = state !== "hidden";
      const eye = h(
        "button",
        {
          type: "button",
          class: "icon-btn icon-btn--sm eye",
          "aria-pressed": String(visible),
          "aria-label": `${visible ? "Hide" : "Show"} ${prettyClass(cat)}`,
          style: state === "mixed" ? "opacity:.6" : null,
          onclick: () => this.store.setClassVisible(cat, !visible),
        },
        svg(visible ? icons.eye : icons.eyeOff),
      );
      list.append(
        h(
          "li",
          { class: `classes__row${visible ? "" : " is-hidden"}` },
          eye,
          h("span", { class: "classes__name", title: cat }, prettyClass(cat)),
          h("span", { class: "classes__count" }, count.toLocaleString()),
          h(
            "button",
            { type: "button", class: "link classes__isolate", onclick: () => this.store.isolateClass(cat) },
            "Isolate",
          ),
        ),
      );
    }
    this.body.replaceChildren(top, list);
  }
}
