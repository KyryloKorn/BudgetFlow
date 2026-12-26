import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ImportFileError, type RawRow } from "../domain/import-parser.ts";

export type FileKind = "csv" | "xlsx";
export type ReaderJob = { data: Uint8Array; kind: FileKind };
export type ReaderAnswer = { rows: RawRow[] } | { problem: string };

/** The exit code for a mistake in our own code, unlike a file that needs too much. */
export const readerFailed = 2;

const readerFile = fileURLToPath(new URL("./import-reader.ts", import.meta.url));
const maxMemoryMb = 160;
const maxMilliseconds = 10_000;

const tooHeavy = () =>
  new ImportFileError("The file is too large or too complex. Import a simpler file with fewer rows.");

let lastJob: Promise<unknown> = Promise.resolve();

/**
 * Reads an uploaded file in a process of its own with a memory and time limit.
 * An Excel file is compressed, so a small upload can grow until the memory is
 * full. A worker thread is not enough here: Node may stop the whole server when a
 * thread runs out of memory. Files are read one after another, so many uploads at
 * once do not add up either.
 */
export function readUploadedFile(data: Buffer, kind: FileKind): Promise<RawRow[]> {
  const job = lastJob.then(() => runReader({ data, kind }));
  lastJob = job.catch(() => undefined);
  return job;
}

function runReader(job: ReaderJob): Promise<RawRow[]> {
  return new Promise((resolve, reject) => {
    const reader = fork(readerFile, {
      execArgv: [`--max-old-space-size=${maxMemoryMb}`],
      // The reader handles files from outside, so it gets none of the server's secrets.
      env: process.env["SystemRoot"] ? { SystemRoot: process.env["SystemRoot"] } : {},
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      timeout: maxMilliseconds,
      killSignal: "SIGKILL",
    });
    reader.once("message", (answer) => {
      const result = answer as ReaderAnswer;
      if ("rows" in result) resolve(result.rows);
      else reject(new ImportFileError(result.problem));
    });
    reader.once("error", reject);
    // After an answer this changes nothing, because a promise settles only once.
    reader.once("close", (code) => {
      reject(code === readerFailed ? new Error("The file reader failed") : tooHeavy());
    });
    // Fails when the reader is already gone; "close" reports that.
    reader.send(job, () => {});
  });
}
