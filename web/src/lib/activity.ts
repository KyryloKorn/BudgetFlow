export const maxIdleMs = 30 * 60 * 1000;
const key = "budgetflow.lastActivity";

// Kept in the browser's storage, so all tabs share it and it survives closing them.
export const lastActivity = () => Number(localStorage.getItem(key)) || Date.now();
export const isIdleTooLong = () => Date.now() - lastActivity() > maxIdleMs;

export function noteActivity(isNewSession = false) {
  const now = Date.now();
  if (isNewSession || !localStorage.getItem(key) || now - lastActivity() > 2000) {
    localStorage.setItem(key, String(now));
  }
}
