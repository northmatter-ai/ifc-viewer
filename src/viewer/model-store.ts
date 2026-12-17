/**
 * Keeps per-model metadata (spatial tree, item names, IFC classes) and a single
 * source of truth for visibility, shared by the model tree and the class list.
 */
import type { FragmentsModel, SpatialTreeItem, ItemData } from "@thatopen/fragments";
import type { Engine } from "./engine";

export interface TreeNode {
  /** Stable key within the model. */
  key: string;
  localId: number | null;
  /** IFC class, e.g. IFCWALL. Category group nodes have a class but no localId. */
  category: string | null;
  children: TreeNode[];
  /** All localIds at or below this node (computed lazily). */
  _ids?: number[];
}

export interface ModelEntry {
  id: string;
  name: string;
  schema: string;
  model: FragmentsModel;
  root: TreeNode;
  /** Every item with geometry. */
  geometryIds: number[];
  /** IFC class -> items with geometry. */
  classes: Map<string, number[]>;
  hidden: Set<number>;
  names: Map<number, string>;
}

type Listener = () => void;

export class ModelStore {
  readonly entries = new Map<string, ModelEntry>();
  private listeners = new Set<Listener>();

  constructor(private engine: Engine) {}

  onChange(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  async add(model: FragmentsModel, name: string, schema: string) {
    const [spatial, geometryIds, geometryCats] = await Promise.all([
      model.getSpatialStructure(),
      model.getItemsIdsWithGeometry(),
      model.getItemsWithGeometryCategories(),
    ]);
    const classes = await groupByClass(model, geometryIds, geometryCats);
    const root = buildTree(spatial);

    const entry: ModelEntry = {
      id: model.modelId,
      name,
      schema,
      model,
      root,
      geometryIds,
      classes,
      hidden: new Set(),
      names: new Map(),
    };
    this.entries.set(entry.id, entry);
    // Names for the top of the tree (project → storeys) up front; the rest lazily.
    await this.loadNames(entry, collectSpatialIds(entry.root, 4));
    this.emit();
    return entry;
  }

  async remove(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    await this.engine.removeModel(id);
    this.emit();
  }

  /** Fetches Name attributes for the given items, if not cached. */
  async loadNames(entry: ModelEntry, ids: number[]) {
    const missing = ids.filter((id) => !entry.names.has(id));
    if (!missing.length) return;
    const CHUNK = 2000;
    for (let i = 0; i < missing.length; i += CHUNK) {
      const slice = missing.slice(i, i + CHUNK);
      const data = await entry.model.getItemsData(slice, {
        attributesDefault: false,
        attributes: ["Name", "LongName"],
        relationsDefault: { attributes: false, relations: false },
      });
      data.forEach((item, idx) => {
        entry.names.set(slice[idx], attrString(item, "Name") || attrString(item, "LongName") || "");
      });
    }
  }

  // ---------- visibility ----------

  nodeIds(node: TreeNode): number[] {
    if (node._ids) return node._ids;
    const ids: number[] = [];
    const walk = (n: TreeNode) => {
      if (n.localId !== null) ids.push(n.localId);
      n.children.forEach(walk);
    };
    walk(node);
    node._ids = ids;
    return ids;
  }

  /** "visible" | "hidden" | "mixed" for a set of ids in a model. */
  stateOf(entry: ModelEntry, ids: number[]): "visible" | "hidden" | "mixed" {
    if (!entry.hidden.size) return "visible";
    let hidden = 0;
    for (const id of ids) if (entry.hidden.has(id)) hidden++;
    if (hidden === 0) return "visible";
    return hidden === ids.length ? "hidden" : "mixed";
  }

  async setVisible(entry: ModelEntry, ids: number[], visible: boolean) {
    for (const id of ids) visible ? entry.hidden.delete(id) : entry.hidden.add(id);
    await entry.model.setVisible(ids, visible);
    await this.engine.fragments.core.update(true);
    this.emit();
  }

  /** Hides or shows one IFC class across all models. */
  async setClassVisible(category: string, visible: boolean) {
    for (const entry of this.entries.values()) {
      const ids = entry.classes.get(category);
      if (!ids) continue;
      for (const id of ids) visible ? entry.hidden.delete(id) : entry.hidden.add(id);
      await entry.model.setVisible(ids, visible);
    }
    await this.engine.fragments.core.update(true);
    this.emit();
  }

  /** Shows only the given class (across all models). */
  async isolateClass(category: string) {
    for (const entry of this.entries.values()) {
      const keep = new Set(entry.classes.get(category) ?? []);
      entry.hidden = new Set(entry.geometryIds.filter((id) => !keep.has(id)));
      await entry.model.setVisible(undefined, false);
      if (keep.size) await entry.model.setVisible([...keep], true);
    }
    await this.engine.fragments.core.update(true);
    this.emit();
  }

  /** Shows only the given items in one model. */
  async isolateItems(entry: ModelEntry, ids: number[]) {
    for (const other of this.entries.values()) {
      if (other === entry) continue;
      other.hidden = new Set(other.geometryIds);
      await other.model.setVisible(undefined, false);
    }
    const keep = new Set(ids);
    entry.hidden = new Set(entry.geometryIds.filter((id) => !keep.has(id)));
    await entry.model.setVisible(undefined, false);
    await entry.model.setVisible(ids, true);
    await this.engine.fragments.core.update(true);
    this.emit();
  }

  async showAll() {
    for (const entry of this.entries.values()) {
      entry.hidden.clear();
      await entry.model.setVisible(undefined, true);
    }
    await this.engine.fragments.core.update(true);
    this.emit();
  }

  get anyHidden() {
    for (const e of this.entries.values()) if (e.hidden.size) return true;
    return false;
  }

  /** IFC class -> total count across models. */
  classSummary() {
    const out = new Map<string, number>();
    for (const e of this.entries.values()) {
      for (const [cat, ids] of e.classes) out.set(cat, (out.get(cat) ?? 0) + ids.length);
    }
    return [...out.entries()].sort((a, b) => b[1] - a[1]);
  }

  classState(category: string): "visible" | "hidden" | "mixed" {
    let total = 0;
    let hidden = 0;
    for (const e of this.entries.values()) {
      const ids = e.classes.get(category);
      if (!ids) continue;
      total += ids.length;
      for (const id of ids) if (e.hidden.has(id)) hidden++;
    }
    if (hidden === 0) return "visible";
    return hidden === total ? "hidden" : "mixed";
  }
}

/**
 * IFC class -> items with geometry. The two arrays from Fragments are
 * index-aligned; if that ever changes, fall back to a category query.
 */
async function groupByClass(model: FragmentsModel, ids: number[], cats: (string | null)[]) {
  const classes = new Map<string, number[]>();
  if (ids.length === cats.length) {
    ids.forEach((id, i) => {
      const cat = cats[i];
      if (!cat) return;
      const list = classes.get(cat);
      list ? list.push(id) : classes.set(cat, [id]);
    });
    return classes;
  }
  const unique = [...new Set(cats.filter((c): c is string => !!c))];
  if (!unique.length) return classes;
  const byCat = await model.getItemsOfCategories(unique.map((c) => new RegExp(`^${c}$`)));
  const geom = new Set(ids);
  for (const [cat, list] of Object.entries(byCat)) {
    const withGeom = list.filter((id) => geom.has(id));
    if (withGeom.length) classes.set(cat, withGeom);
  }
  return classes;
}

/**
 * Spatial classes whose category groups are flattened, so the tree reads
 * Project → Site → Building → Storey rather than showing a group per level.
 */
const SPATIAL = /^IFC(PROJECT|SITE|BUILDING|BUILDINGSTOREY|FACILITY|FACILITYPART|BRIDGE|BRIDGEPART|ROAD|ROADPART|RAILWAY|RAILWAYPART|MARINEFACILITY|MARINEPART|SPATIALZONE|EXTERNALSPATIALELEMENT)$/i;

/**
 * Converts That Open's spatial structure (category group → item nodes) into a
 * tree where each item carries its own IFC class.
 */
function buildTree(spatial: SpatialTreeItem): TreeNode {
  let n = 0;
  const convert = (item: SpatialTreeItem, inherited: string | null): TreeNode[] => {
    const children = item.children ?? [];
    if (item.localId === null) {
      const cat = item.category;
      const kids = children.flatMap((c) => convert(c, cat));
      if (!cat || SPATIAL.test(cat) || kids.length === 1) return kids;
      return [{ key: `g${n++}`, localId: null, category: cat, children: kids }];
    }
    return [
      {
        key: `i${item.localId}-${n++}`,
        localId: item.localId,
        category: item.category ?? inherited,
        children: children.flatMap((c) => convert(c, null)),
      },
    ];
  };
  const nodes = convert(spatial, null);
  return nodes.length === 1 ? nodes[0] : { key: "root", localId: null, category: null, children: nodes };
}

/** Spatial elements down to `depth` levels (project, site, building, storey…). */
function collectSpatialIds(root: TreeNode, depth: number): number[] {
  const out: number[] = [];
  const walk = (n: TreeNode, d: number) => {
    if (n.localId !== null) out.push(n.localId);
    if (d <= 0) return;
    for (const c of n.children) if (c.localId !== null || d > 1) walk(c, d - 1);
  };
  walk(root, depth);
  return out;
}

export function attrString(item: ItemData | undefined, name: string): string {
  const a = item?.[name] as { value?: unknown } | undefined;
  if (!a || Array.isArray(a) || a.value === undefined || a.value === null) return "";
  return String(a.value);
}

/** "IFCWALLSTANDARDCASE" -> "IfcWallStandardCase" using the schema casing where known. */
export function prettyClass(cat: string | null | undefined): string {
  if (!cat) return "";
  const upper = cat.toUpperCase();
  if (!upper.startsWith("IFC")) return cat;
  const known = CLASS_WORDS[upper];
  if (known) return known;
  // Fallback: Ifc + Capitalised remainder.
  return "Ifc" + upper.slice(3).charAt(0) + upper.slice(4).toLowerCase();
}

/** Readable names for the classes people meet most often. */
const CLASS_WORDS: Record<string, string> = Object.fromEntries(
  [
    "IfcProject", "IfcSite", "IfcBuilding", "IfcBuildingStorey", "IfcSpace", "IfcWall",
    "IfcWallStandardCase", "IfcSlab", "IfcRoof", "IfcBeam", "IfcColumn", "IfcDoor", "IfcWindow",
    "IfcStair", "IfcStairFlight", "IfcRamp", "IfcRampFlight", "IfcRailing", "IfcCovering",
    "IfcCurtainWall", "IfcPlate", "IfcMember", "IfcFooting", "IfcPile", "IfcFurnishingElement",
    "IfcFurniture", "IfcBuildingElementProxy", "IfcOpeningElement", "IfcFlowSegment",
    "IfcFlowFitting", "IfcFlowTerminal", "IfcFlowController", "IfcDistributionElement",
    "IfcDistributionFlowElement", "IfcDuctSegment", "IfcDuctFitting", "IfcPipeSegment",
    "IfcPipeFitting", "IfcAirTerminal", "IfcLightFixture", "IfcSanitaryTerminal", "IfcValve",
    "IfcPump", "IfcTank", "IfcCableSegment", "IfcCableCarrierSegment", "IfcCableCarrierFitting",
    "IfcCableFitting", "IfcElectricAppliance", "IfcOutlet", "IfcSwitchingDevice", "IfcBridge",
    "IfcBridgePart", "IfcRoad", "IfcRoadPart", "IfcRailway", "IfcRailwayPart", "IfcFacility",
    "IfcFacilityPart", "IfcAlignment", "IfcCourse", "IfcPavement", "IfcKerb", "IfcEarthworksFill",
    "IfcEarthworksCut", "IfcGeographicElement", "IfcTransportElement", "IfcVirtualElement",
    "IfcReinforcingBar", "IfcReinforcingMesh", "IfcTendon", "IfcBearing", "IfcRail", "IfcTrackElement",
    "IfcAnnotation", "IfcGrid", "IfcElementAssembly", "IfcChimney", "IfcShadingDevice",
    "IfcMechanicalFastener", "IfcDiscreteAccessory", "IfcSolarDevice", "IfcSpaceHeater",
    "IfcUnitaryEquipment", "IfcFan", "IfcBoiler", "IfcChiller", "IfcFireSuppressionTerminal",
    "IfcSensor", "IfcAlarm", "IfcCommunicationsAppliance", "IfcLamp", "IfcBuiltElement",
    "IfcSignal", "IfcSign", "IfcDeepFoundation", "IfcCaissonFoundation", "IfcGeotechnicalStratum",
  ].map((n) => [n.toUpperCase(), n]),
);
