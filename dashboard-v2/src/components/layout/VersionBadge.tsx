"use client";

import { useEffect, useState } from "react";
import { APP_VERSION } from "@/version";
import { isNewerVersionAvailable } from "@/lib/version-check";

interface VersionBadgeProps {
  className?: string;
  prefix?: string;
  stripLeadingV?: boolean;
}

const POLL_INTERVAL_MS = 60_000;
const INITIAL_DELAY_MS = 15_000;
const MIN_THROTTLE_MS = 20_000;

let sharedRemoteVersion: string | null = null;
let lastCheckedAt = 0;
let inFlightCheck: Promise<void> | null = null;
let pollTimerId: ReturnType<typeof setInterval> | null = null;
let initialTimerId: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;
const subscribers = new Set<(remoteVersion: string | null) => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb(sharedRemoteVersion));
}

async function checkRemoteVersion(force = false): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

  const now = Date.now();
  if (!force && now - lastCheckedAt < MIN_THROTTLE_MS) return;
  if (inFlightCheck) return inFlightCheck;

  inFlightCheck = (async () => {
    try {
      lastCheckedAt = Date.now();
      const res = await fetch(`/api/version?t=${lastCheckedAt}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { version?: string };
      if (data?.version && data.version !== sharedRemoteVersion) {
        sharedRemoteVersion = data.version;
        notifySubscribers();
      }
    } catch {
      // Ignore network/offline errors silently to keep UI clean
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

function handleVisibilityOrFocus() {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    void checkRemoteVersion(false);
  }
}

function ensureVersionPollingStarted() {
  if (typeof window === "undefined") return;

  if (!initialTimerId && lastCheckedAt === 0) {
    initialTimerId = setTimeout(() => {
      initialTimerId = null;
      void checkRemoteVersion(true);
    }, INITIAL_DELAY_MS);
  }

  if (!pollTimerId) {
    pollTimerId = setInterval(() => {
      void checkRemoteVersion(false);
    }, POLL_INTERVAL_MS);
  }

  if (!listenersAttached) {
    listenersAttached = true;
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
  }
}

function cleanupVersionPollingIfIdle() {
  if (subscribers.size > 0 || typeof window === "undefined") return;
  if (initialTimerId) {
    clearTimeout(initialTimerId);
    initialTimerId = null;
  }
  if (pollTimerId) {
    clearInterval(pollTimerId);
    pollTimerId = null;
  }
  if (listenersAttached) {
    listenersAttached = false;
    document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    window.removeEventListener("focus", handleVisibilityOrFocus);
  }
}

/**
 * Displays APP_VERSION preserving host styles and shows a blinking green indicator when a newer release is deployed.
 */
export function VersionBadge({
  className = "",
  prefix = "",
  stripLeadingV = false,
}: VersionBadgeProps) {
  const [remoteVersion, setRemoteVersion] = useState<string | null>(sharedRemoteVersion);

  useEffect(() => {
    const onUpdate = (ver: string | null) => setRemoteVersion(ver);
    subscribers.add(onUpdate);
    ensureVersionPollingStarted();

    return () => {
      subscribers.delete(onUpdate);
      cleanupVersionPollingIfIdle();
    };
  }, []);

  const versionText = stripLeadingV ? `v${APP_VERSION.replace(/^v/i, "")}` : APP_VERSION;
  const label = `${prefix}${versionText}`;
  const hasUpdate = isNewerVersionAvailable(APP_VERSION, remoteVersion);

  if (!hasUpdate) {
    return <span className={className}>{label}</span>;
  }

  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      title={`Nova versão disponível (${remoteVersion}). Clique para atualizar.`}
      aria-label={`${label} — Nova versão disponível (${remoteVersion}). Clique para atualizar.`}
      className={`${className} inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity`}
    >
      <span>{label}</span>
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
      </span>
    </button>
  );
}
