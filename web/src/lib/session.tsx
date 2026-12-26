import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { isIdleTooLong, noteActivity } from "./activity.ts";
import { api, ApiError, messageOf, setAuthClient, setSessionEndHandler } from "./api.ts";
import type { Me, Role } from "./types.ts";

interface PublicConfig {
  supabaseUrl: string;
  supabaseKey: string;
  demoMode: boolean;
  receiptScan: ScanMode;
  receiptScanNeedsConsent: boolean;
}

type ScanMode = "on" | "demo" | "off";

export interface NewDevice {
  id: string;
  picture: string;
  secret: string;
}

interface Session {
  me: Me | null;
  /** Why the last session ended, shown at the sign-in form. */
  notice: string | null;
  /** The password was right, the code from the app is still missing. */
  needsCode: boolean;
  demoMode: boolean;
  receiptScan: ScanMode;
  scanNeedsConsent: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  confirmCode: (code: string) => Promise<void>;
  signInAsDemo: (role: Role) => Promise<void>;
  signOut: () => Promise<void>;
  endSession: (notice: string) => Promise<void>;
  startSecondStep: () => Promise<NewDevice>;
  finishSecondStep: (deviceId: string, code: string) => Promise<void>;
  reloadMe: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("SessionProvider is missing");
  return session;
}

export function useMe(): Me {
  const { me } = useSession();
  if (!me) throw new Error("Not signed in");
  return me;
}

async function checkCode(client: SupabaseClient, factorId: string, code: string) {
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    throw new Error(error.code === "mfa_verification_failed" ? "This code is not right. Try the newest one." : error.message);
  }
}

interface Props {
  children: ReactNode;
  loading: ReactNode;
  failed: (message: string) => ReactNode;
}

export function SessionProvider({ children, loading, failed }: Props) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [receiptScan, setReceiptScan] = useState<ScanMode>("off");
  const [scanNeedsConsent, setScanNeedsConsent] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    async function start() {
      const config = await api.get<PublicConfig>("/config");
      const auth = createClient(config.supabaseUrl, config.supabaseKey);
      if (!isCurrent) return;
      setAuthClient(auth);
      setClient(auth);
      setDemoMode(config.demoMode);
      setReceiptScan(config.receiptScan);
      setScanNeedsConsent(config.receiptScanNeedsConsent);
      const { data } = await auth.auth.getSession();
      if (data.session && isIdleTooLong()) {
        await auth.auth.signOut({ scope: "local" });
        if (isCurrent) setNotice("You were signed out after 30 minutes without activity.");
      } else if (data.session) {
        try {
          const profile = await api.get<Me>("/me");
          if (isCurrent) setMe(profile);
        } catch (problem) {
          if (!(problem instanceof ApiError) || ![401, 403].includes(problem.status)) throw problem;
          await auth.auth.signOut({ scope: "local" });
          if (isCurrent) setNotice(problem.message);
        }
      }
      if (isCurrent) setIsReady(true);
    }
    start().catch((problem: unknown) => {
      if (isCurrent) setError(messageOf(problem));
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setMe(null);
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  const endSession = useCallback(
    async (message: string) => {
      setNotice(message);
      setNeedsCode(false);
      await client?.auth.signOut({ scope: "local" });
      setMe(null);
    },
    [client],
  );
  useEffect(() => {
    setSessionEndHandler((message) => void endSession(message));
    return () => setSessionEndHandler(() => {});
  }, [endSession]);

  const loadProfile = useCallback(async () => {
    try {
      const profile = await api.get<Me>("/me");
      noteActivity(true);
      setNotice(null);
      setNeedsCode(false);
      setMe(profile);
    } catch (problem) {
      await client?.auth.signOut();
      throw problem;
    }
  }, [client]);

  const session = useMemo<Session>(
    () => ({
      me,
      notice,
      needsCode,
      demoMode,
      receiptScan,
      scanNeedsConsent,
      endSession,
      signIn: async (email, password) => {
        const result = await client!.auth.signInWithPassword({ email, password });
        if (result.error) {
          throw new Error(
            result.error.code === "invalid_credentials"
              ? "Wrong email or password"
              : result.error.message,
          );
        }
        const { data: level } = await client!.auth.mfa.getAuthenticatorAssuranceLevel();
        if (level?.nextLevel === "aal2" && level.currentLevel !== "aal2") setNeedsCode(true);
        else await loadProfile();
      },
      confirmCode: async (code) => {
        const { data, error: problem } = await client!.auth.mfa.listFactors();
        if (problem) throw new Error(problem.message);
        const device = data.totp[0];
        if (!device) throw new Error("No app is connected to this account");
        await checkCode(client!, device.id, code);
        await loadProfile();
      },
      startSecondStep: async () => {
        const { data: known } = await client!.auth.mfa.listFactors();
        for (const factor of known?.all ?? []) {
          if (factor.status !== "verified") await client!.auth.mfa.unenroll({ factorId: factor.id });
        }
        const { data, error: problem } = await client!.auth.mfa.enroll({ factorType: "totp", issuer: "BudgetFlow" });
        if (problem) throw new Error(problem.message);
        const image = data.totp.qr_code.replace(/^data:image\/svg\+xml;utf-8,/, "");
        return {
          id: data.id,
          picture: `data:image/svg+xml;utf-8,${encodeURIComponent(image)}`,
          secret: data.totp.secret,
        };
      },
      finishSecondStep: async (deviceId, code) => {
        await checkCode(client!, deviceId, code);
        setMe(await api.get<Me>("/me"));
      },
      reloadMe: async () => setMe(await api.get<Me>("/me")),
      signInAsDemo: async (role) => {
        const { tokenHash } = await api.post<{ tokenHash: string }>("/demo-login", { role });
        const result = await client!.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
        if (result.error) throw new Error("The demo is busy. Please try again.");
        await loadProfile();
      },
      signOut: async () => {
        await client!.auth.signOut();
        setNotice(null);
        setNeedsCode(false);
        setMe(null);
      },
    }),
    [client, demoMode, endSession, loadProfile, me, needsCode, notice, receiptScan, scanNeedsConsent],
  );

  if (error) return failed(error);
  if (!isReady) return loading;
  return <SessionContext value={session}>{children}</SessionContext>;
}
