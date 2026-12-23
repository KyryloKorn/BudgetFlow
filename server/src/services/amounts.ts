import { centsToDecimal } from "../domain/money.ts";
import type { Prisma } from "../generated/prisma/client.ts";

export const toCents = (amount: Prisma.Decimal) => amount.mul(100).toNumber();
export const toDecimal = centsToDecimal;
export const toDateText = (date: Date) => date.toISOString().slice(0, 10);
export const toDate = (text: string) => new Date(`${text}T00:00:00Z`);
