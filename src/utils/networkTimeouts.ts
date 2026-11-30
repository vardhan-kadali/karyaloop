import type { HealthPayload } from '../types/growth';

export const HEALTH_ENDPOINT = '/api/health';
export const LOCAL_HEALTH_PROBE_TIMEOUT_MS = 3000;
export const LOCAL_SYNC_TIMEOUT_MS = 8000;
export const LOCAL_EXTRACT_TIMEOUT_MS = 10000;

// Render Free web services spin down after 15 minutes idle (~60s cold wake) plus Neon wake (~0.5s).
export const COLD_START_API_TIMEOUT_MS = 65_000;
export const SLOW_WAKE_NOTICE_DELAY_MS = 4000;

export interface RuntimeLocationLike {
  hostname?: string | null;
  protocol?: string | null;
}

export interface RuntimeApiTimeouts {
  isRemoteOrigin: boolean;
  healthTimeoutMs: number;
  syncTimeoutMs: number;
  extractTimeoutMs: number;
  slowWakeDelayMs: number;
}

export function isLoopbackHostname(hostname?: string | null): boolean {
  if (!hostname) {
    return true;
  }
  const normalized = hostname.trim().toLowerCase();
  if (normalized.length === 0) {
    return true;
  }
  return (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

/**
 * Resolves origin-appropriate timeouts without altering exported M6/M9 fallback constants:
 * loopback keeps SPEC local timeouts (3s/8s/10s), while remote origins allow free-tier cold wakes (65s).
 */
export function resolveRuntimeApiTimeouts(
  locationLike?: RuntimeLocationLike | null
): RuntimeApiTimeouts {
  const globalLoc = (globalThis as { location?: RuntimeLocationLike | null }).location ?? null;
  const resolvedLocation = locationLike !== undefined ? locationLike : globalLoc;

  const isRemoteOrigin = Boolean(
    resolvedLocation?.hostname && !isLoopbackHostname(resolvedLocation.hostname)
  );

  if (!isRemoteOrigin) {
    return {
      isRemoteOrigin: false,
      healthTimeoutMs: LOCAL_HEALTH_PROBE_TIMEOUT_MS,
      syncTimeoutMs: LOCAL_SYNC_TIMEOUT_MS,
      extractTimeoutMs: LOCAL_EXTRACT_TIMEOUT_MS,
      slowWakeDelayMs: SLOW_WAKE_NOTICE_DELAY_MS
    };
  }

  return {
    isRemoteOrigin: true,
    healthTimeoutMs: COLD_START_API_TIMEOUT_MS,
    syncTimeoutMs: COLD_START_API_TIMEOUT_MS,
    extractTimeoutMs: COLD_START_API_TIMEOUT_MS,
    slowWakeDelayMs: SLOW_WAKE_NOTICE_DELAY_MS
  };
}

export interface GuardedHealthProbeResult {
  kind: 'ok' | 'http_error' | 'timeout' | 'aborted' | 'stale' | 'network_error';
  reachable: boolean;
  storageReady: boolean;
  health: HealthPayload | null;
  errorMessage: string | null;
}

export interface GuardedHealthProbeOptions {
  endpoint?: string;
  timeoutMs: number;
  slowWakeDelayMs?: number;
  fetchImpl?: typeof fetch;
  onSlowWakeChange?: (waking: boolean) => void;
}

export interface StaleGuardedHealthProbeRunner {
  probe: (options: GuardedHealthProbeOptions) => Promise<GuardedHealthProbeResult>;
  cancelActive: () => void;
}

/**
 * Starts a timer that triggers onSlowWakeChange(true) if an async operation stays open past
 * slowWakeDelayMs when timeoutMs allows waiting through cold start; always cleans up on stop().
 */
export function startSlowWakeWatch(params: {
  timeoutMs: number;
  slowWakeDelayMs?: number;
  onSlowWakeChange: (waking: boolean) => void;
}): () => void {
  const delayMs = params.slowWakeDelayMs ?? SLOW_WAKE_NOTICE_DELAY_MS;
  if (delayMs <= 0 || params.timeoutMs <= delayMs) {
    return () => {};
  }

  let stopped = false;
  let notified = false;
  const timer = setTimeout(() => {
    if (stopped) {
      return;
    }
    notified = true;
    params.onSlowWakeChange(true);
  }, delayMs);

  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearTimeout(timer);
    if (notified) {
      notified = false;
      params.onSlowWakeChange(false);
    }
  };
}

/**
 * Coordinates /api/health checks with monotonic sequence guarding so superseded requests
 * cannot overwrite newer probe results and all AbortControllers/timers are cleanly disposed.
 */
export function createStaleGuardedHealthProbeRunner(): StaleGuardedHealthProbeRunner {
  let activeSeq = 0;
  let activeController: AbortController | null = null;
  let activeAbortTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSlowWakeTimer: ReturnType<typeof setTimeout> | null = null;
  let activeSlowWakeCallback: ((waking: boolean) => void) | undefined;
  let slowWakeVisible = false;

  function clearTimers(): void {
    if (activeAbortTimer !== null) {
      clearTimeout(activeAbortTimer);
      activeAbortTimer = null;
    }
    if (activeSlowWakeTimer !== null) {
      clearTimeout(activeSlowWakeTimer);
      activeSlowWakeTimer = null;
    }
    if (slowWakeVisible) {
      slowWakeVisible = false;
      activeSlowWakeCallback?.(false);
    }
    activeSlowWakeCallback = undefined;
  }

  function cancelActive(): void {
    activeSeq += 1;
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    clearTimers();
  }

  async function probe(options: GuardedHealthProbeOptions): Promise<GuardedHealthProbeResult> {
    activeSeq += 1;
    const mySeq = activeSeq;

    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    clearTimers();
    activeSlowWakeCallback = options.onSlowWakeChange;

    const fetchFn =
      options.fetchImpl ??
      (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

    if (!fetchFn) {
      activeSlowWakeCallback = undefined;
      return {
        kind: 'network_error',
        reachable: false,
        storageReady: false,
        health: null,
        errorMessage: 'Fetch API unavailable'
      };
    }

    const controller = new AbortController();
    activeController = controller;
    let timedOut = false;

    const timeoutMs =
      Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : LOCAL_HEALTH_PROBE_TIMEOUT_MS;
    const slowWakeDelayMs = options.slowWakeDelayMs ?? SLOW_WAKE_NOTICE_DELAY_MS;

    activeAbortTimer = setTimeout(() => {
      if (mySeq === activeSeq) {
        timedOut = true;
        controller.abort();
      }
    }, timeoutMs);

    if (slowWakeDelayMs > 0 && timeoutMs > slowWakeDelayMs && options.onSlowWakeChange) {
      const notify = options.onSlowWakeChange;
      activeSlowWakeTimer = setTimeout(() => {
        if (mySeq === activeSeq && activeController === controller && !timedOut) {
          slowWakeVisible = true;
          notify(true);
        }
      }, slowWakeDelayMs);
    }

    try {
      const requestInit: RequestInit & { cache?: 'no-store' } = {
        cache: 'no-store',
        signal: controller.signal
      };
      const response = await fetchFn(options.endpoint ?? HEALTH_ENDPOINT, requestInit);

      if (mySeq !== activeSeq) {
        return {
          kind: 'stale',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: null
        };
      }

      if (!response.ok) {
        return {
          kind: 'http_error',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: `HTTP ${response.status}`
        };
      }

      const data = (await response.json()) as HealthPayload;
      if (mySeq !== activeSeq) {
        return {
          kind: 'stale',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: null
        };
      }

      const reachable = data.status === 'ok';
      return {
        kind: 'ok',
        reachable,
        storageReady: reachable && Boolean(data.storage?.ready),
        health: data,
        errorMessage: reachable ? null : 'Backend health status not ok'
      };
    } catch (err) {
      if (mySeq !== activeSeq) {
        return {
          kind: 'stale',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: null
        };
      }

      if (timedOut) {
        return {
          kind: 'timeout',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: `Health probe timed out after ${timeoutMs}ms`
        };
      }

      if (controller.signal.aborted) {
        return {
          kind: 'aborted',
          reachable: false,
          storageReady: false,
          health: null,
          errorMessage: null
        };
      }

      return {
        kind: 'network_error',
        reachable: false,
        storageReady: false,
        health: null,
        errorMessage: err instanceof Error ? err.message : 'Health probe failed'
      };
    } finally {
      if (mySeq === activeSeq) {
        activeController = null;
        clearTimers();
      }
    }
  }

  return {
    probe,
    cancelActive
  };
}
