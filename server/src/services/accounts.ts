import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import { HttpError } from "../http.ts";

export const passwordSchema = z.string().min(12, "Use at least 12 characters").max(72);

async function secondStepDevices(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.auth.admin.mfa.listFactors({ userId });
  if (error) throw error;
  return data.factors;
}

export const hasSecondStepDevice = async (supabase: SupabaseClient, userId: string) =>
  (await secondStepDevices(supabase, userId)).some((device) => device.status === "verified");

export async function removeSecondStep({ db, supabase }: AppContext, userId: string) {
  for (const { id } of await secondStepDevices(supabase, userId)) {
    const { error } = await supabase.auth.admin.mfa.deleteFactor({ id, userId });
    if (error) throw error;
  }
  await db.profile.update({ where: { id: userId }, data: { hasSecondStep: false } });
}

/** A client of its own, because signing in changes the state of the client. */
export async function isPasswordRight({ config }: AppContext, email: string, password: string) {
  const { auth } = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await auth.signInWithPassword({ email, password });
  if (error?.code === "invalid_credentials") return false;
  if (error) throw new HttpError(error.status === 429 ? 429 : 502, error.message);
  await auth.signOut({ scope: "local" });
  return true;
}

/**
 * Changes a password and ends all sessions that were started before. The moment
 * comes from Supabase, whose clock also dates the sign-ins.
 */
export async function setPassword(
  { db, supabase }: AppContext,
  userId: string,
  password: string,
  mustChangePassword: boolean,
) {
  const { data, error } = await supabase.auth.admin.updateUserById(userId, { password });
  if (error) throw new HttpError(400, `The password was not changed: ${error.message}`);
  const changedAt = data.user.updated_at ? new Date(data.user.updated_at) : new Date();
  await db.profile.update({
    where: { id: userId },
    data: { sessionsValidFrom: changedAt, mustChangePassword },
  });
}
