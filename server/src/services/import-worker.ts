import { parentPort, workerData } from "node:worker_threads";
import { ImportFileError, readImportFile } from "../domain/import-parser.ts";
import type { FileKind, WorkerAnswer } from "./import-file.ts";

const { data, kind } = workerData as { data: Uint8Array; kind: FileKind };

async function read(): Promise<WorkerAnswer> {
  try {
    return { rows: await readImportFile(Buffer.from(data), kind) };
  } catch (error) {
    if (error instanceof ImportFileError) return { problem: error.message };
    throw error;
  }
}

parentPort?.postMessage(await read());
