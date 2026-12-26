import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { actorOf, HttpError } from "./http.ts";

export interface Limits {
  /** All requests from one internet address. */
  perAddress: number;
  /** Demo sign-ins from one internet address. */
  demoLogin: number;
  /** Uploads, imports and reports by one person. */
  heavyWork: number;
  /** Tries to change the own password. */
  accountChange: number;
}

export const defaultLimits: Limits = { perAddress: 300, demoLogin: 10, heavyWork: 20, accountChange: 5 };

const perMinute = (limit: number, keyGenerator?: (req: Request, res: Response) => string) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: () => {
      throw new HttpError(429, "Too many requests. Please wait a minute and try again.");
    },
  });

export const createLimiters = (limits: Limits) => ({
  perAddress: perMinute(limits.perAddress),
  demoLogin: perMinute(limits.demoLogin),
  heavyWork: perMinute(limits.heavyWork, (_req, res) => actorOf(res).id),
  accountChange: perMinute(limits.accountChange, (_req, res) => actorOf(res).id),
});
