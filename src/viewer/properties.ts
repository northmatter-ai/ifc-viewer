/** Reads the attributes and property sets of one item for the side panel. */
import type { FragmentsModel, ItemData } from "@thatopen/fragments";
import { attrString, prettyClass } from "./model-store";

export interface PropertyRow {
  name: string;
  value: string;
}

export interface PropertyGroup {
  name: string;
  rows: PropertyRow[];
}

export interface ItemProperties {
  ifcClass: string;
  name: string;
  globalId: string;
  attributes: PropertyRow[];
  psets: PropertyGroup[];
}

const SKIP_ATTRS = new Set(["Name", "GlobalId", "OwnerHistory", "ObjectPlacement", "Representation"]);

export async function readProperties(model: FragmentsModel, localId: number): Promise<ItemProperties> {
  const [data] = await model.getItemsData([localId], {
    attributesDefault: true,
    relations: {
      IsDefinedBy: { attributes: true, relations: true },
      DefinesOccurrence: { attributes: false, relations: false },
      IsTypedBy: { attributes: true, relations: false },
    },
    relationsDefault: { attributes: false, relations: false },
  });

  const item = data ?? {};
  const category = attrString(item, "_category");
  const attributes: PropertyRow[] = [];
  for (const [key, raw] of Object.entries(item)) {
    if (key.startsWith("_") || SKIP_ATTRS.has(key) || Array.isArray(raw)) continue;
    const value = formatValue((raw as { value?: unknown })?.value);
    if (value) attributes.push({ name: key, value });
  }
  const typeName = readTypeName(item);
  if (typeName) attributes.unshift({ name: "Type", value: typeName });
  attributes.unshift({ name: "Local ID", value: String(localId) });

  return {
    ifcClass: prettyClass(category),
    name: attrString(item, "Name"),
    globalId: attrString(item, "_guid") || attrString(item, "GlobalId"),
    attributes,
    psets: readPsets(item),
  };
}

/** The element's type object (IfcRelDefinesByType), when present. */
function readTypeName(item: ItemData): string {
  const sources = [item.IsTypedBy, item.IsDefinedBy].filter(Array.isArray) as ItemData[][];
  for (const list of sources) {
    for (const def of list) {
      if (/TYPE$/i.test(attrString(def, "_category"))) {
        return attrString(def, "Name") || prettyClass(attrString(def, "_category"));
      }
    }
  }
  return "";
}

/** Extracts IfcPropertySet / IfcElementQuantity groups from IsDefinedBy. */
function readPsets(item: ItemData): PropertyGroup[] {
  const groups: PropertyGroup[] = [];
  const defs = item.IsDefinedBy;
  if (!Array.isArray(defs)) return groups;

  for (const def of defs) {
    const name = attrString(def, "Name") || prettyClass(attrString(def, "_category"));
    const rows: PropertyRow[] = [];
    const props = (def.HasProperties ?? def.Quantities) as ItemData[] | undefined;
    if (Array.isArray(props)) {
      for (const p of props) {
        const pname = attrString(p, "Name");
        if (!pname) continue;
        rows.push({ name: pname, value: propertyValue(p) });
      }
    }
    if (rows.length) groups.push({ name, rows });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

const QUANTITY_KEYS = [
  "NominalValue", "LengthValue", "AreaValue", "VolumeValue", "CountValue", "WeightValue",
  "TimeValue", "EnumerationValues", "ListValues", "UpperBoundValue", "LowerBoundValue",
];

function propertyValue(p: ItemData): string {
  for (const key of QUANTITY_KEYS) {
    const raw = p[key];
    if (raw === undefined) continue;
    if (Array.isArray(raw)) {
      const vals = raw.map((r) => formatValue((r as unknown as { value?: unknown }).value)).filter(Boolean);
      if (vals.length) return vals.join(", ");
      continue;
    }
    const v = formatValue((raw as { value?: unknown }).value);
    if (v) return v;
  }
  return "";
}

export function formatValue(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 1000) / 1000);
  }
  if (Array.isArray(v)) return v.map(formatValue).filter(Boolean).join(", ");
  if (typeof v === "object") return "";
  const s = String(v);
  if (s === ".T.") return "True";
  if (s === ".F.") return "False";
  return s;
}
