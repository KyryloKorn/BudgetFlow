import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let supabase: SupabaseClient | null = null;
let onSessionEnd: (message: string) => void = () => {};

/** Called when the server no longer accepts the session. */
export function setSessionEndHandler(handler: (message: string) => void) {
  onSessionEnd = handler;
}

export function setAuthClient(client: SupabaseClient) {
  supabase = client;
}

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal) {
  const session = await supabase?.auth.getSession();
  const token = session?.data.session?.access_token;
  const isForm = body instanceof FormData;
  const init: RequestInit = {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: isForm ? body : JSON.stringify(body) } : {}),
    ...(signal ? { signal } : {}),
  };
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "No connection to the server. Check your internet and try again.");
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    if (response.status === 401 && token) onSessionEnd(problem?.error ?? "Please sign in again.");
    throw new ApiError(response.status, problem?.error ?? "The server did not answer. Try again.");
  }
  return response;
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal) {
  const response = await send(method, path, body, signal);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => call<T>("GET", path, undefined, signal),
  post: <T>(path: string, body?: unknown) => call<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => call<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => call<T>("PATCH", path, body),
  delete: (path: string) => call<void>("DELETE", path),
};

export async function downloadFile(path: string, fileName: string) {
  const url = URL.createObjectURL(await (await send("GET", path)).blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong";

/**
 * Loads data for a screen. While the path changes or reload() runs, the previous
 * data stays visible, and answers that arrive too late are dropped.
 */
export function useApi<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ data?: T; error?: string; isLoading: boolean }>({
    isLoading: true,
  });

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    setState((previous) => ({ ...previous, isLoading: true }));
    api
      .get<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ data, isLoading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((previous) => ({ ...previous, error: messageOf(error), isLoading: false }));
      });
    return () => controller.abort();
  }, [path, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { ...state, reload };
}
