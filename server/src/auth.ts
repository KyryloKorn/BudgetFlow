import type { RequestHandler } from "express";
import type { AppContext } from "./context.ts";
import { HttpError } from "./http.ts";

export function requireUser({ db, supabase }: AppContext): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new HttpError(401, "Please sign in");

    const { data } = await supabase.auth.getClaims(token);
    if (!data) throw new HttpError(401, "Your session has expired. Please sign in again.");

    const profile = await db.profile.findUnique({ where: { id: data.claims.sub } });
    if (!profile?.isActive) throw new HttpError(403, "This account has no access");

    res.locals["actor"] = profile;
    next();
  };
}
