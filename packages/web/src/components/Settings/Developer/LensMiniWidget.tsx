import { ArrowPathIcon, SparklesIcon } from "@heroicons/react/24/outline";
import { LensMiniFrame } from "@lens-mini/react";
import type { GraphQLPayload, LensRequest } from "@lens-mini/sdk";
import { useMemo, useRef, useState } from "react";
import { Button, Card, CardHeader, H6, Input } from "@/components/Shared/UI";
import getAvatar from "@/helpers/getAvatar";
import { isTokenExpiringSoon, refreshTokens } from "@/helpers/tokenManager";
import { useAccountStore } from "@/store/persisted/useAccountStore";
import { hydrateAuthTokens } from "@/store/persisted/useAuthStore";
import { LENS_API_URL } from "../../../../../indexer/apollo/httpLink";

const DEFAULT_miniUri =
  "lens://979b8cd0eb79169467acf17c5acd95214a7540785734dbcad57ce53a982c478b";

interface LogEntry {
  event: string;
  payload: unknown;
  timestamp: string;
}

const LensMiniWidget = () => {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [miniUri, setMiniUri] = useState(DEFAULT_miniUri);
  const inputRef = useRef<HTMLInputElement>(null);
  const { currentAccount, isSignless } = useAccountStore();

  const appendLog = (event: string, payload: unknown) => {
    setLogs((currentLogs) =>
      [
        { event, payload, timestamp: new Date().toISOString() },
        ...currentLogs
      ].slice(0, 12)
    );
  };

  const client = useMemo(
    () => ({
      mutation: async (payload: GraphQLPayload) => {
        const { accessToken, refreshToken } = hydrateAuthTokens();

        if (!accessToken || !refreshToken) {
          throw new Error("Missing auth tokens");
        }

        const activeToken = isTokenExpiringSoon(accessToken)
          ? await refreshTokens(refreshToken)
          : accessToken;

        const response = await fetch(LENS_API_URL, {
          body: JSON.stringify(payload),
          headers: {
            "content-type": "application/json",
            "x-access-token": activeToken
          },
          method: "POST"
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result?.errors?.[0]?.message ||
              `Lens API request failed with ${response.status}`
          );
        }

        // Check for GraphQL-level errors
        if (result?.errors?.length) {
          throw new Error(result.errors[0].message);
        }

        // Detect transaction response types in mutation results.
        // The Lens API returns union types — only PostResponse (signless)
        // means the transaction is already on-chain. Other variants need
        // wallet signing which the mini bridge doesn't handle yet.
        const data = result?.data;
        if (data) {
          const mutationResult = Object.values(data)[0] as
            | { __typename?: string; reason?: string }
            | undefined;
          if (mutationResult?.__typename === "TransactionWillFail") {
            throw new Error(
              `Transaction will fail: ${mutationResult.reason ?? "unknown reason"}`
            );
          }
        }

        return result;
      },
      query: async (payload: GraphQLPayload) => {
        const { accessToken, refreshToken } = hydrateAuthTokens();

        if (!accessToken || !refreshToken) {
          throw new Error("Missing auth tokens");
        }

        const activeToken = isTokenExpiringSoon(accessToken)
          ? await refreshTokens(refreshToken)
          : accessToken;

        const response = await fetch(LENS_API_URL, {
          body: JSON.stringify(payload),
          headers: {
            "content-type": "application/json",
            "x-access-token": activeToken
          },
          method: "POST"
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result?.errors?.[0]?.message ||
              `Lens API request failed with ${response.status}`
          );
        }

        return result;
      }
    }),
    []
  );

  return (
    <Card forceRounded>
      <CardHeader
        icon={<SparklesIcon className="size-5" />}
        title="Lens Mini widget"
      />
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2 text-gray-500 text-xs dark:text-gray-400">
          <span className="rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800">
            actual sdk widget
          </span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800">
            live lens:// mini
          </span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800">
            {isSignless ? "signless advertised" : "signed only"}
          </span>
        </div>

        <div className="space-y-2">
          <p className="text-gray-500 text-sm dark:text-gray-400">
            Real <code>LensMiniFrame</code>. fetched from Grove. mounted through
            the SDK bridge.
          </p>
          <div className="flex gap-2">
            <Input
              className="text-xs"
              onChange={(e) => setMiniUri(e.target.value)}
              placeholder="lens://..."
              ref={inputRef}
              value={miniUri}
            />
            <Button
              className="gap-x-1.5"
              icon={<ArrowPathIcon className="size-4" />}
              onClick={() => setReloadKey((currentKey) => currentKey + 1)}
              size="sm"
            >
              Load
            </Button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50 p-2 dark:border-gray-800 dark:bg-gray-950">
          <LensMiniFrame
            capabilities={
              isSignless
                ? ["graphql", "actions", "signless"]
                : ["graphql", "actions"]
            }
            className="min-h-[320px] rounded-xl bg-white dark:bg-gray-900"
            client={client}
            key={reloadKey}
            onAction={{
              palusEcho: async (payload) => {
                appendLog("host:action", payload);

                return {
                  echoed: payload,
                  host: "palus",
                  timestamp: new Date().toISOString()
                };
              }
            }}
            onConfirm={async (request: LensRequest) => {
              appendLog("host:confirm", {
                tier: request.tier,
                type: request.type
              });

              return window.confirm(
                `[lens-mini] allow ${request.type} (${request.tier}) in Palus?`
              );
            }}
            style={{ minHeight: "320px" }}
            uri={miniUri}
            user={
              currentAccount
                ? {
                    address: currentAccount.address,
                    avatar: getAvatar(currentAccount),
                    handle: currentAccount.username?.localName
                  }
                : undefined
            }
          />
        </div>

        <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-950">
          <div className="mb-3 flex items-center justify-between gap-3">
            <H6>Host log</H6>
            <span className="text-gray-500 text-xs dark:text-gray-400">
              {logs.length} events
            </span>
          </div>

          <div className="space-y-3">
            {logs.length ? (
              logs.map((log, index) => (
                <div
                  className="rounded-xl bg-white p-3 dark:bg-gray-900"
                  key={`${log.timestamp}-${log.event}-${index}`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span className="font-semibold text-gray-500 text-xs uppercase tracking-[0.12em] dark:text-gray-400">
                      {log.event}
                    </span>
                    <span className="text-gray-400 text-xs">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words text-gray-700 text-xs dark:text-gray-200">
                    {JSON.stringify(log.payload, null, 2)}
                  </pre>
                </div>
              ))
            ) : (
              <p className="text-gray-500 text-sm dark:text-gray-400">
                this mini does not appear to use custom host actions. confirms
                will show here if it triggers signed calls later.
              </p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
};

export default LensMiniWidget;
