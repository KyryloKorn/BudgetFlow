import { Worker } from "node:worker_threads";
import { ImportFileError, type RawRow } from "../domain/import-parser.ts";

export type FileKind = "csv" | "xlsx";
export type WorkerAnswer = { rows: RawRow[] } | { problem: string };

const workerFile = new URL("./import-worker.ts", import.meta.url);
const maxMemoryMb = 160;
const maxMilliseconds = 10_000;

const tooHeavy = () =>
  new ImportFileError("The file is too large or too complex. Import a simpler file with fewer rows.");

let lastJob: Promise<unknown> = Promise.resolve();

/**
 * Reads an uploaded file in a separate thread with its own memory and time limit.
 * An Excel file is compressed, so a small upload can grow until the server runs
 * out of memory; here only the thread stops. Files are read one after another,
 * so many uploads at once do not add up either.
 */
export function readUploadedFile(data: Buffer, kind: FileKind): Promise<RawRow[]> {
  const job = lastJob.then(() => runWorker(data, kind));
  lastJob = job.catch(() => undefined);
  return job;
}

function runWorker(data: Buffer, kind: FileKind): Promise<RawRow[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerFile, {
      workerData: { data, kind },
      resourceLimits: { maxOldGenerationSizeMb: maxMemoryMb },
      env: {},
    });
    const timer = setTimeout(() => {
      reject(tooHeavy());
      void worker.terminate();
    }, maxMilliseconds);
    worker.once("message", (answer: WorkerAnswer) => {
      if ("rows" in answer) resolve(answer.rows);
      else reject(new ImportFileError(answer.problem));
    });
    worker.once("error", (error: NodeJS.ErrnoException) => {
      reject(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? tooHeavy() : error);
    });
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(tooHeavy());
    });
  });
}
