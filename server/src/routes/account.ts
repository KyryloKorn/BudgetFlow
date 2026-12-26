import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import type { Profile } from "../generated/prisma/client.ts";
import { actorOf, HttpError, parse } from "../http.ts";
import { isPasswordRight, passwordSchema, removeSecondStep, setPassword } from "../services/accounts.ts";
import { logActivity } from "../services/activity.ts";

const changeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password").max(200),
  newPassword: passwordSchema,
});

export function accountRoutes(context: AppContext): Router {
  const { config, db } = context;
  const router = Router();

  router.use((_req, _res, next) => {
    if (config.DEMO_MODE) throw new HttpError(403, "Accounts cannot be changed in the demo");
    next();
  });

  router.post("/password", async (req, res) => {
    const actor = actorOf(res) as Profile;
    const { currentPassword, newPassword } = parse(changeSchema, req.body);
    if (newPassword === currentPassword) throw new HttpError(400, "Choose a different password");
    if (!(await isPasswordRight(context, actor.email, currentPassword))) {
      throw new HttpError(400, "The current password is wrong");
    }
    await setPassword(context, actor.id, newPassword, false);
    await logActivity(db, actor, "password changed", "user", actor.id);
    res.status(204).end();
  });

  router.delete("/second-step", async (_req, res) => {
    const actor = actorOf(res);
    await removeSecondStep(context, actor.id);
    await logActivity(db, actor, "second step off", "user", actor.id);
    res.status(204).end();
  });

  return router;
}
