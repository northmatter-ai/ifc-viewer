/** Messages exchanged between the main thread and the IFC worker. */

export interface WorkerRequest {
  file: File;
  /** Absolute URL of the folder that holds web-ifc.wasm (with trailing slash). */
  wasmPath: string;
}

export type WorkerResponse =
  | { type: "progress"; value: number; stage: string }
  | { type: "schema"; schema: string }
  | { type: "done"; buffer: ArrayBuffer }
  | { type: "error"; message: string };
