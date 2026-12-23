import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, messageOf, setAuthClient } from "./api.ts";
import type { Me, Role } from "./types.ts";

interface PublicConfig {
  supabaseUrl: string;
  supabaseKey: string;
  demoMode: boolean;
  receiptScan: ScanMode;
}

type ScanMode = "on" | "demo" | "off";

interface Session {
  me: Me | null;
  demoMode: boolean;
  receiptScan: ScanMode;
  signIn: (email: string, password: string) => Promise<void>;
  signInAsDemo: (role: Role) => Promise<void>;
  signOut: () => Promise<void>;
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

interface Props {
  children: ReactNode;
  loading: ReactNode;
  failed: (message: string) => ReactNode;
}

export function SessionProvider({ children, loading, failed }: Props) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [receiptScan, setReceiptScan] = useState<ScanMode>("off");
  const [me, setMe] = useState<Me | null>(null);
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
      const { data } = await auth.auth.getSession();
      if (data.session) {
        try {
          const profile = await api.get<Me>("/me");
          if (isCurrent) setMe(profile);
        } catch (problem) {
          if (!(problem instanceof ApiError) || ![401, 403].includes(problem.status)) throw problem;
          await auth.auth.signOut();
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

  const loadProfile = useCallback(async () => {
    try {
      setMe(await api.get<Me>("/me"));
    } catch (problem) {
      await client?.auth.signOut();
      throw problem;
    }
  }, [client]);

  const session = useMemo<Session>(
    () => ({
      me,
      demoMode,
      receiptScan,
      signIn: async (email, password) => {
        const result = await client!.auth.signInWithPassword({ email, password });
        if (result.error) {
          throw new Error(
            result.error.code === "invalid_credentials"
              ? "Wrong email or password"
              : result.error.message,
          );
        }
        await loadProfile();
      },
      signInAsDemo: async (role) => {
        const { tokenHash } = await api.post<{ tokenHash: string }>("/demo-login", { role });
        const result = await client!.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
        if (result.error) throw new Error("The demo is busy. Please try again.");
        await loadProfile();
      },
      signOut: async () => {
        await client!.auth.signOut();
        setMe(null);
      },
    }),
    [client, demoMode, loadProfile, me, receiptScan],
  );

  if (error) return failed(error);
  if (!isReady) return loading;
  return <SessionContext value={session}>{children}</SessionContext>;
}
