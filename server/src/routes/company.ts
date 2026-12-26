import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import { canManageCompany, canViewActivityLog } from "../domain/permissions.ts";
import type { Profile } from "../generated/prisma/client.ts";
import { actorOf, HttpError, idParam, parse, requireAccess } from "../http.ts";
import { passwordSchema, removeSecondStep, setPassword } from "../services/accounts.ts";
import { logActivity } from "../services/activity.ts";

const listItemSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
});
const listItemUpdateSchema = listItemSchema.extend({ isActive: z.boolean() }).partial();

const userFields = {
  fullName: z.string().trim().min(1, "Enter a name").max(120),
  role: z.enum(["admin", "manager", "finance"]),
  departmentId: z.uuid().nullable(),
};
const departmentMatchesRole = (user: { role: string; departmentId: string | null }) =>
  (user.role === "manager") === (user.departmentId !== null);
const departmentMessage = "Managers need a department, other roles must not have one";

const userCreateSchema = z
  .object({ ...userFields, email: z.email().max(200).toLowerCase(), password: passwordSchema })
  .refine(departmentMatchesRole, departmentMessage);
const userUpdateSchema = z
  .object({ ...userFields, isActive: z.boolean(), password: passwordSchema.optional() })
  .refine(departmentMatchesRole, departmentMessage);

const toUserDto = (user: Profile) => ({
  id: user.id,
  email: user.email,
  fullName: user.fullName,
  role: user.role,
  departmentId: user.departmentId,
  isActive: user.isActive,
  hasSecondStep: user.hasSecondStep,
});

export function companyRoutes(context: AppContext): Router {
  const { config, db, supabase } = context;
  const router = Router();

  const refuseInDemo = () => {
    if (config.DEMO_MODE) throw new HttpError(403, "Accounts cannot be changed in the demo");
  };

  router.get("/departments", async (_req, res) => {
    res.json(await db.department.findMany({ orderBy: { name: "asc" } }));
  });

  router.post("/departments", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    const data = parse(listItemSchema, req.body);
    const department = await db.$transaction(async (tx) => {
      const created = await tx.department.create({ data });
      await logActivity(tx, actor, "created", "department", created.id, data);
      return created;
    });
    res.status(201).json(department);
  });

  router.patch("/departments/:id", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    const id = idParam(req);
    const data = parse(listItemUpdateSchema, req.body);
    const department = await db.$transaction(async (tx) => {
      const updated = await tx.department.update({ where: { id }, data });
      await logActivity(tx, actor, "updated", "department", id, data);
      return updated;
    });
    res.json(department);
  });

  router.get("/categories", async (_req, res) => {
    res.json(await db.category.findMany({ orderBy: { name: "asc" } }));
  });

  router.post("/categories", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    const data = parse(listItemSchema, req.body);
    const category = await db.$transaction(async (tx) => {
      const created = await tx.category.create({ data });
      await logActivity(tx, actor, "created", "category", created.id, data);
      return created;
    });
    res.status(201).json(category);
  });

  router.patch("/categories/:id", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    const id = idParam(req);
    const data = parse(listItemUpdateSchema, req.body);
    const category = await db.$transaction(async (tx) => {
      const updated = await tx.category.update({ where: { id }, data });
      await logActivity(tx, actor, "updated", "category", id, data);
      return updated;
    });
    res.json(category);
  });

  router.get("/users", async (_req, res) => {
    requireAccess(canManageCompany(actorOf(res)));
    const users = await db.profile.findMany({ orderBy: { fullName: "asc" } });
    res.json(users.map(toUserDto));
  });

  router.post("/users", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    refuseInDemo();
    const { password: initialPassword, ...profile } = parse(userCreateSchema, req.body);

    const { data, error } = await supabase.auth.admin.createUser({
      email: profile.email,
      password: initialPassword,
      email_confirm: true,
    });
    if (error) {
      throw error.code === "email_exists"
        ? new HttpError(409, "A user with this email already exists")
        : new HttpError(400, error.message);
    }
    const id = data.user.id;
    try {
      const user = await db.$transaction(async (tx) => {
        const created = await tx.profile.create({ data: { id, ...profile, mustChangePassword: true } });
        await logActivity(tx, actor, "created", "user", id, {
          email: profile.email,
          role: profile.role,
        });
        return created;
      });
      res.status(201).json(toUserDto(user));
    } catch (failure) {
      await supabase.auth.admin.deleteUser(id);
      throw failure;
    }
  });

  router.put("/users/:id", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    refuseInDemo();
    const id = idParam(req);
    const { password: newPassword, ...data } = parse(userUpdateSchema, req.body);
    if (id === actor.id && (data.role !== "admin" || !data.isActive)) {
      throw new HttpError(400, "You cannot remove your own admin access");
    }
    if (id === actor.id && newPassword) {
      throw new HttpError(400, "Change your own password under My account");
    }
    const user = await db.$transaction(async (tx) => {
      const updated = await tx.profile.update({ where: { id }, data });
      await logActivity(tx, actor, "updated", "user", id, {
        email: updated.email,
        role: data.role,
        isActive: data.isActive,
      });
      return updated;
    });
    if (newPassword) {
      await setPassword(context, id, newPassword, true);
      await logActivity(db, actor, "password reset", "user", id, { email: user.email });
    }
    res.json(toUserDto(user));
  });

  router.delete("/users/:id/second-step", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageCompany(actor));
    refuseInDemo();
    const id = idParam(req);
    if (id === actor.id) throw new HttpError(400, "Change your own account under My account");
    const { email } = await db.profile.findUniqueOrThrow({ where: { id } });
    await removeSecondStep(context, id);
    await logActivity(db, actor, "second step removed", "user", id, { email });
    res.status(204).end();
  });

  router.get("/activity", async (req, res) => {
    requireAccess(canViewActivityLog(actorOf(res)));
    const { page } = parse(z.object({ page: z.coerce.number().int().min(1).default(1) }), req.query);
    const pageSize = 50;
    const [entries, total] = await Promise.all([
      db.activityLog.findMany({
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { actor: true },
      }),
      db.activityLog.count(),
    ]);
    res.json({
      total,
      pageSize,
      items: entries.map((entry) => ({
        id: String(entry.id),
        actorName: entry.actor?.fullName ?? "System",
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        details: entry.details,
        createdAt: entry.createdAt,
      })),
    });
  });

  return router;
}
