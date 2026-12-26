import type { Profile } from "./generated/prisma/client.ts";
import type { Request, RequestHandler } from "express";
import type { AppContext } from "./context.ts";
import { actorOf, HttpError } from "./http.ts";
import { logActivity } from "./services/activity.ts";
import { hasSecondStepDevice } from "./services/accounts.ts";

const maxSessionSeconds = 12 * 60 * 60;

interface Claims {
  sub: string;
  aal?: string;
  amr?: ({ method: string; timestamp: number } | string)[];
}

const expired = () => new HttpError(401, "Your session has expired. Please sign in again.");

/**
 * When the person really signed in, in seconds. Renewing a session keeps this
 * moment. Demo sign-ins use a one-time link and only count in demo mode, so they
 * end together with it.
 */
function signInTime({ amr = [] }: Claims, isDemo: boolean): number {
  for (const entry of amr) {
    if (typeof entry === "string") continue;
    if (entry.method === "password" || (isDemo && entry.method === "otp")) return entry.timestamp;
  }
  throw new HttpError(401, "Please sign in with your password");
}

export function requireUser({ config, db, supabase }: AppContext): RequestHandler {
  async function checkSecondStep(profile: Profile, claims: Claims) {
    const isConfirmed = claims.aal === "aal2";
    if (isConfirmed === profile.hasSecondStep) return;
    // Supabase knows best: a device may be new, or removed after a phone was lost.
    const hasSecondStep = await hasSecondStepDevice(supabase, profile.id);
    if (hasSecondStep && !isConfirmed) {
      throw new HttpError(401, "Please sign in with the code from your app");
    }
    if (hasSecondStep === profile.hasSecondStep) return;
    await db.profile.update({ where: { id: profile.id }, data: { hasSecondStep } });
    await logActivity(db, profile, hasSecondStep ? "second step on" : "second step off", "user", profile.id);
    profile.hasSecondStep = hasSecondStep;
  }

  async function authenticate(req: Request): Promise<Profile> {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new HttpError(401, "Please sign in");
    const { data } = await supabase.auth.getClaims(token);
    if (!data) throw expired();
    const claims = data.claims as Claims;
    const signedInAt = signInTime(claims, config.DEMO_MODE);
    if (Date.now() / 1000 - signedInAt > maxSessionSeconds) throw expired();

    const profile = await db.profile.findUnique({ where: { id: claims.sub } });
    if (!profile?.isActive) throw new HttpError(403, "This account has no access");
    const validFrom = Math.floor((profile.sessionsValidFrom?.getTime() ?? 0) / 1000);
    if (signedInAt < validFrom) {
      throw new HttpError(401, "The password was changed. Please sign in again.");
    }
    if (!config.DEMO_MODE) await checkSecondStep(profile, claims);
    return profile;
  }

  return async (req, res, next) => {
    res.locals["actor"] ??= await authenticate(req);
    next();
  };
}

/** People who got their password from an administrator must first choose their own. */
export const requireOwnPassword: RequestHandler = (_req, res, next) => {
  if ((actorOf(res) as Profile).mustChangePassword) {
    throw new HttpError(403, "Please choose your own password first");
  }
  next();
};
