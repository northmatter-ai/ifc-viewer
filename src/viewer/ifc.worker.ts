/**
 * IFC → Fragments conversion, off the main thread.
 *
 * web-ifc parsing and geometry generation are CPU heavy; a 50 MB file can take
 * tens of seconds. Running the That Open `IfcImporter` here keeps the UI
 * responsive. The worker receives the File, converts it, and transfers the
 * resulting Fragments buffer back (zero-copy). Nothing ever leaves the browser.
 */
import { IfcImporter } from "@thatopen/fragments";
import type { WorkerRequest, WorkerResponse } from "./ifc-messages";

const SUPPORTED_SCHEMAS = ["IFC2X3", "IFC4", "IFC4X1", "IFC4X2", "IFC4X3"];

function post(msg: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, { transfer });
}

/** Reads the STEP header and throws a readable error for non-IFC input. */
function checkHeader(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 8192));
  if (!head.trimStart().startsWith("ISO-10303-21")) {
    throw new UserFacingError(
      "This is not an IFC file. IFC files are plain-text STEP files that start with ISO-10303-21.",
    );
  }
  const match = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(head);
  const schema = match ? match[1].toUpperCase() : "";
  if (!schema) {
    throw new UserFacingError("The file has no FILE_SCHEMA in its header, so it can't be read.");
  }
  const supported = SUPPORTED_SCHEMAS.some((s) => schema.startsWith(s));
  if (!supported) {
    throw new UserFacingError(
      `Schema ${schema} isn't supported. Supported: IFC2X3, IFC4 and IFC4X3.`,
    );
  }
  return schema;
}

class UserFacingError extends Error {}

// Progress weights: geometry dominates conversion time.
const PHASES: Record<string, [number, number]> = {
  geometries: [0.0, 0.7],
  attributes: [0.7, 0.85],
  relations: [0.85, 0.95],
  conversion: [0.95, 1.0],
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { file, wasmPath } = event.data;
  try {
    post({ type: "progress", value: 0, stage: "Reading file" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const schema = checkHeader(bytes);
    post({ type: "schema", schema });

    const importer = new IfcImporter();
    importer.wasm = { path: wasmPath, absolute: true };

    let last = 0;
    const out = await importer.process({
      bytes,
      progressCallback: (progress, data) => {
        const [a, b] = PHASES[data.process] ?? [0, 1];
        const value = Math.max(last, Math.min(1, a + (b - a) * progress));
        if (value - last < 0.005 && data.state !== "finish") return;
        last = value;
        post({ type: "progress", value, stage: STAGE_LABELS[data.process] ?? "Converting" });
      },
    });

    if (!out || out.byteLength === 0) {
      throw new UserFacingError("The file was read but contains no geometry to show.");
    }
    // Copy into a standalone buffer we can transfer.
    const buffer = out.byteOffset === 0 && out.byteLength === out.buffer.byteLength
      ? (out.buffer as ArrayBuffer)
      : out.slice().buffer;
    post({ type: "done", buffer }, [buffer]);
  } catch (err) {
    const message = err instanceof UserFacingError
      ? err.message
      : `The file couldn't be converted. It may be damaged or use features web-ifc can't read. (${String((err as Error)?.message ?? err)})`;
    post({ type: "error", message });
  }
};

const STAGE_LABELS: Record<string, string> = {
  geometries: "Building geometry",
  attributes: "Reading properties",
  relations: "Linking structure",
  conversion: "Finishing",
};
