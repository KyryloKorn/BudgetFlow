import type { ErrorRequestHandler, Request, Response } from "express";
import multer from "multer";
import { z } from "zod";
import { Prisma } from "./generated/prisma/client.ts";
import type { Actor } from "./domain/types.ts";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const forbidden = () => new HttpError(403, "You do not have access to this");
export const notFound = (what: string) => new HttpError(404, `${what} not found`);

export function requireAccess(allowed: boolean): asserts allowed {
  if (!allowed) throw forbidden();
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join(".");
  throw new HttpError(400, field ? `${field}: ${issue?.message}` : "Invalid request");
}

export const idParam = (req: Request) => parse(z.object({ id: z.uuid() }), req.params).id;

export const actorOf = (res: Response): Actor => res.locals["actor"] as Actor;

export const uploadOne = (maxBytes: number) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
    defParamCharset: "utf8",
  }).single("file");

export function fileOf(req: Request): Express.Multer.File {
  if (!req.file) throw new HttpError(400, "Choose a file");
  return req.file;
}

function toHttpError(error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  if (error instanceof multer.MulterError) {
    return error.code === "LIMIT_FILE_SIZE"
      ? new HttpError(413, "The file is too large")
      : new HttpError(400, error.message);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return new HttpError(409, "This already exists");
    if (error.code === "P2003") return new HttpError(409, "It is used elsewhere or no longer exists");
    if (error.code === "P2025") return new HttpError(404, "Not found");
  }
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 400) return new HttpError(400, "Invalid request");
  if (status === 413) return new HttpError(413, "The request is too large");
  return null;
}

export const handleErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const known = toHttpError(error);
  if (!known) console.error(error);
  res
    .status(known?.status ?? 500)
    .json({ error: known?.message ?? "Something went wrong. Please try again." });
};
