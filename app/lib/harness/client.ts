import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { HARNESS_API, type HarnessState, type SaveError, type SaveRequest } from "./protocol";

export class HarnessApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: SaveError | null,
  ) {
    super(
      body?.error === "invalid"
        ? "The harness is invalid."
        : body?.error === "conflict"
          ? "harness.json was changed on disk since it was loaded."
          : (body?.message ?? `HTTP ${status}`),
    );
    this.name = "HarnessApiError";
  }

  /** The endpoints only exist under `pnpm dev`. */
  get isUnavailable() {
    return this.status === 404 && this.body === null;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(HARNESS_API + path, init);
  const isJson = response.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await response.json() : null;
  if (!response.ok) throw new HarnessApiError(response.status, body as SaveError | null);
  if (!isJson) throw new HarnessApiError(404, null); // SPA fallback HTML: no dev server plugin
  return body as T;
}

const stateKey = ["harness", "state"] as const;

export function useHarnessState() {
  return useQuery({
    queryKey: stateKey,
    queryFn: () => request<HarnessState>("/state"),
    retry: false,
  });
}

export function useSaveHarness() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveRequest) =>
      request<HarnessState>("/harness", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: (state) => queryClient.setQueryData(stateKey, state),
  });
}
