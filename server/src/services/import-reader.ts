import { ImportFileError, readImportFile } from "../domain/import-parser.ts";
import { readerFailed, type ReaderAnswer, type ReaderJob } from "./import-file.ts";

async function read({ data, kind }: ReaderJob): Promise<ReaderAnswer> {
  try {
    return { rows: await readImportFile(Buffer.from(data), kind) };
  } catch (error) {
    if (error instanceof ImportFileError) return { problem: error.message };
    return process.exit(readerFailed);
  }
}

process.once("message", async (job) => {
  const answer = await read(job as ReaderJob);
  process.send?.(answer, () => process.disconnect?.());
});
