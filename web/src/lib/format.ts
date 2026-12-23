const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compactMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const moment = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const longMonth = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

const firstOf = (month: number) => new Date(Date.UTC(2026, month - 1, 1));

export const formatMoney = (cents: number) => money.format(cents / 100);
export const formatMoneyShort = (cents: number) => compactMoney.format(cents / 100);
export const formatDate = (date: string) => day.format(new Date(date));
export const formatMoment = (date: string) => moment.format(new Date(date));
export const monthShort = (month: number) => shortMonth.format(firstOf(month));
export const monthLong = (month: number) => longMonth.format(firstOf(month));
export const periodName = (month: number | null) => (month === null ? "Full year" : monthLong(month));
export const centsToInput = (cents: number) => (cents / 100).toFixed(2);

export function inputToCents(text: string): number | null {
  const match = /^(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(text.replace(/\s/g, ""));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function todayText(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
