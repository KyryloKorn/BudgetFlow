import type { DbOrTx } from "../context.ts";
import type { Actor } from "../domain/types.ts";
import type { Prisma } from "../generated/prisma/client.ts";

export type EntityType = "user" | "department" | "category" | "budget" | "expense";

export async function logActivity(
  db: DbOrTx,
  actor: Actor,
  action: string,
  entityType: EntityType,
  entityId: string | null,
  details: Prisma.InputJsonObject = {},
): Promise<void> {
  await db.activityLog.create({
    data: { actorId: actor.id, action, entityType, entityId, details },
  });
}
