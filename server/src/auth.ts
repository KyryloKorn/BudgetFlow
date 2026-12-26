import type { RequestHandler } from "express";
import type { AppContext } from "./context.ts";
import { HttpError } from "./http.ts";

interface Claims {
  amr?: ({ method: string } | string)[];
}

const usedPassword = ({ amr = [] }: Claims) =>
  amr.some((entry) => (typeof entry === "string" ? entry : entry.method) === "password");

export function requireUser({ config, db, supabase }: AppContext): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new HttpError(401, "Please sign in");

    const { data } = await supabase.auth.getClaims(token);
    if (!data) throw new HttpError(401, "Your session has expired. Please sign in again.");
    // Demo sign-ins use a one-time link and must end together with demo mode.
    if (!config.DEMO_MODE && !usedPassword(data.claims)) {
      throw new HttpError(401, "Please sign in with your password");
    }

    const profile = await db.profile.findUnique({ where: { id: data.claims.sub } });
    if (!profile?.isActive) throw new HttpError(403, "This account has no access");

    res.locals["actor"] = profile;
    next();
  };
}
