import { randomBytes } from "node:crypto";
import type { AppContext } from "../src/context.ts";
import { ensureBucket } from "./seed-demo.ts";

export async function createFirstAdmin(context: AppContext, email: string, fullName: string) {
  const { db, supabase } = context;
  if ((await db.profile.count({ where: { role: "admin", isActive: true } })) > 0) {
    throw new Error("There is already an administrator. Add more people in the app.");
  }
  await ensureBucket(context);
  const password = randomBytes(12).toString("base64url");
  const { data, error } = await supabase.auth.admin.createUser({
    email: email.toLowerCase(),
    password,
    email_confirm: true,
  });
  if (error) throw error;
  try {
    await db.profile.create({
      data: { id: data.user.id, email: email.toLowerCase(), fullName, role: "admin" },
    });
  } catch (failure) {
    await supabase.auth.admin.deleteUser(data.user.id);
    throw failure;
  }
  return password;
}
