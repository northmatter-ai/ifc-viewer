import type { FragmentsModel } from "@thatopen/fragments";
import type { Engine } from "./engine";
import type { WorkerRequest, WorkerResponse } from "./ifc-messages";

export interface LoadCallbacks {
  onProgress(value: number, stage: string): void;
}

export class LoadCancelled extends Error {
  constructor() {
    super("Loading cancelled");
  }
}

export class LoadError extends Error {}

export interface LoadedModel {
  model: FragmentsModel;
  name: string;
  schema: string;
}

/** Absolute URL of public/wasm/, resolved against the page so any base path works. */
function wasmFolder() {
  return new URL(`${import.meta.env.BASE_URL}wasm/`, window.location.href).href;
}

let modelCounter = 0;

/**
 * Converts an IFC file in a Web Worker, then hands the Fragments buffer to the
 * engine. Returns a cancel function alongside the promise.
 */
export function loadIfc(engine: Engine, file: File, cb: LoadCallbacks) {
  let worker: Worker | null = new Worker(new URL("./ifc.worker.ts", import.meta.url), {
    type: "module",
  });
  let rejectFn: ((e: Error) => void) | null = null;
  let cancelled = false;

  const promise = new Promise<LoadedModel>((resolve, reject) => {
    rejectFn = reject;
    let schema = "";
    worker!.onmessage = async (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === "progress") {
        // Conversion is ~90% of the work; leave the rest for building meshes.
        cb.onProgress(msg.value * 0.9, msg.stage);
      } else if (msg.type === "schema") {
        schema = msg.schema;
      } else if (msg.type === "error") {
        cleanup();
        reject(new LoadError(msg.message));
      } else if (msg.type === "done") {
        cleanup();
        if (cancelled) return;
        try {
          cb.onProgress(0.92, "Preparing view");
          const name = file.name.replace(/\.ifc$/i, "");
          const modelId = `${name}#${++modelCounter}`;
          const model = await engine.fragments.core.load(msg.buffer, { modelId });
          await engine.fragments.core.update(true);
          cb.onProgress(1, "Done");
          resolve({ model, name, schema });
        } catch (err) {
          reject(new LoadError(`The model was converted but couldn't be displayed. (${(err as Error).message})`));
        }
      }
    };
    worker!.onerror = (e) => {
      cleanup();
      reject(new LoadError(`The converter stopped unexpectedly. ${e.message ?? ""}`.trim()));
    };
    const req: WorkerRequest = { file, wasmPath: wasmFolder() };
    worker!.postMessage(req);
  });

  function cleanup() {
    worker?.terminate();
    worker = null;
  }

  function cancel() {
    if (!worker) return;
    cancelled = true;
    cleanup();
    rejectFn?.(new LoadCancelled());
  }

  return { promise, cancel };
}

export function isIfcFile(file: File) {
  return /\.ifc$/i.test(file.name);
}
