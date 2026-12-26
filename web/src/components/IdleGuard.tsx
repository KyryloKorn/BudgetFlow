import { useEffect, useState } from "react";
import { isIdleTooLong, lastActivity, maxIdleMs, noteActivity } from "../lib/activity.ts";
import { useSession } from "../lib/session.tsx";
import { Button, Dialog } from "./ui.tsx";

const warningMs = 2 * 60 * 1000;
const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"] as const;

/** Signs out after 30 minutes without activity in any tab and warns two minutes before. */
export function IdleGuard() {
  const { endSession } = useSession();
  const [isWarning, setIsWarning] = useState(false);

  useEffect(() => {
    const check = () => {
      if (isIdleTooLong()) void endSession("You were signed out after 30 minutes without activity.");
      else setIsWarning(Date.now() - lastActivity() > maxIdleMs - warningMs);
    };
    // A computer that wakes up must not count the first touch as activity.
    const onSign = () => {
      if (!isIdleTooLong()) noteActivity();
      check();
    };
    for (const sign of signs) window.addEventListener(sign, onSign, { passive: true });
    const timer = setInterval(check, 5000);
    return () => {
      for (const sign of signs) window.removeEventListener(sign, onSign);
      clearInterval(timer);
    };
  }, [endSession]);

  const stay = () => {
    noteActivity();
    setIsWarning(false);
  };
  if (!isWarning) return null;
  return (
    <Dialog title="Are you still there?" onClose={stay}>
      <p>You will be signed out in less than two minutes. Anything you have not saved will be lost.</p>
      <div className="mt-5 flex justify-end">
        <Button onClick={stay}>Stay signed in</Button>
      </div>
    </Dialog>
  );
}
