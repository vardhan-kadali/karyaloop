import type { GrowthEntryWorkflowState } from '../types/growth';

export const SW_URL = '/sw.js';

export type ActiveDraftSnapshot = Pick<
  GrowthEntryWorkflowState,
  'status' | 'rawTranscript' | 'formValues' | 'correctionTarget' | 'demoReviewRequested'
>;

export interface ServiceWorkerLike {
  state?: string;
  postMessage: (message: unknown) => void;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface ServiceWorkerRegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  update?: () => Promise<void>;
}

export interface ServiceWorkerContainerLike {
  register: (scriptUrl: string) => Promise<ServiceWorkerRegistrationLike>;
  controller?: unknown;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

/**
 * Determines whether a request pathname targets the backend /api/* surface.
 * Must always remain strictly NetworkOnly in the Service Worker.
 */
export function isApiPathname(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

/**
 * Returns true if an unconfirmed, active, or unsaved draft exists in React state.
 * Mandatory safety rule: PWA updates MUST NOT activate or reload while this returns true.
 */
export function hasBlockingActiveDraft(state: ActiveDraftSnapshot): boolean {
  if (state.status !== 'idle' && state.status !== 'saved_local') {
    return true;
  }

  if (state.correctionTarget !== null || state.demoReviewRequested) {
    return true;
  }

  if (state.rawTranscript.trim().length > 0) {
    return true;
  }

  const { childName, ageInputValue, weightKg, heightCm } = state.formValues;
  return (
    childName.trim().length > 0 ||
    ageInputValue.trim().length > 0 ||
    weightKg.trim().length > 0 ||
    heightCm.trim().length > 0
  );
}

export type ActivateUpdateResult =
  | { activated: true }
  | {
      activated: false;
      reason: 'no_waiting_worker' | 'active_draft_blocked' | 'explicit_action_required';
    };

/**
 * Sends SKIP_WAITING to the waiting service worker only when a waiting worker exists,
 * NO unconfirmed or active draft exists, and the user explicitly requested the update.
 */
export function activateWaitingServiceWorker(params: {
  waitingWorker: ServiceWorkerLike | null;
  workflowState: ActiveDraftSnapshot;
  userConfirmedAction: boolean;
  markUserRequestedReload: () => void;
}): ActivateUpdateResult {
  if (!params.waitingWorker) {
    return { activated: false, reason: 'no_waiting_worker' };
  }

  if (hasBlockingActiveDraft(params.workflowState)) {
    return { activated: false, reason: 'active_draft_blocked' };
  }

  if (!params.userConfirmedAction) {
    return { activated: false, reason: 'explicit_action_required' };
  }

  params.markUserRequestedReload();
  params.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  return { activated: true };
}

/**
 * Guards controllerchange reloads so updates never auto-reload silently
 * and never reload while an active or unconfirmed draft exists.
 */
export function canReloadOnControllerChange(params: {
  userRequestedReload: boolean;
  workflowState: ActiveDraftSnapshot;
}): boolean {
  return params.userRequestedReload && !hasBlockingActiveDraft(params.workflowState);
}

export interface RegisterServiceWorkerOptions {
  isProd?: boolean;
  serviceWorkerContainer?: ServiceWorkerContainerLike | null;
  getWorkflowState: () => ActiveDraftSnapshot;
  isUserRequestedReload: () => boolean;
  onWaitingWorker: (worker: ServiceWorkerLike) => void;
  onReloadPage?: () => void;
}

export function registerKaryaLoopServiceWorker(
  options: RegisterServiceWorkerOptions
): () => void {
  const metaEnv = (import.meta as { env?: { PROD?: boolean } }).env;
  const isProd = options.isProd ?? Boolean(metaEnv?.PROD);
  const container =
    options.serviceWorkerContainer !== undefined
      ? options.serviceWorkerContainer
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? (navigator.serviceWorker as unknown as ServiceWorkerContainerLike)
        : null;

  if (!isProd || !container) {
    return () => {};
  }

  let disposed = false;
  let registrationRef: ServiceWorkerRegistrationLike | null = null;
  let trackedInstalling: ServiceWorkerLike | null = null;
  let reloading = false;

  const handleControllerChange = () => {
    if (
      disposed ||
      reloading ||
      !canReloadOnControllerChange({
        userRequestedReload: options.isUserRequestedReload(),
        workflowState: options.getWorkflowState()
      })
    ) {
      return;
    }
    reloading = true;
    if (options.onReloadPage) {
      options.onReloadPage();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  const handleInstallingStateChange = () => {
    if (disposed || !trackedInstalling) {
      return;
    }
    if (trackedInstalling.state === 'installed' && container.controller) {
      options.onWaitingWorker(registrationRef?.waiting ?? trackedInstalling);
    }
  };

  const handleUpdateFound = () => {
    if (disposed || !registrationRef) {
      return;
    }
    const nextInstalling = registrationRef.installing;
    if (!nextInstalling) {
      return;
    }
    if (trackedInstalling && trackedInstalling.removeEventListener) {
      trackedInstalling.removeEventListener('statechange', handleInstallingStateChange);
    }
    trackedInstalling = nextInstalling;
    trackedInstalling.addEventListener?.('statechange', handleInstallingStateChange);
  };

  container.addEventListener('controllerchange', handleControllerChange);

  void container
    .register(SW_URL)
    .then((registration) => {
      if (disposed) {
        return;
      }
      registrationRef = registration;
      if (registration.waiting) {
        options.onWaitingWorker(registration.waiting);
      }
      registration.addEventListener('updatefound', handleUpdateFound);
    })
    .catch(() => {
      // Service Worker unavailability must never block offline-first app execution.
    });

  return () => {
    disposed = true;
    container.removeEventListener('controllerchange', handleControllerChange);
    registrationRef?.removeEventListener?.('updatefound', handleUpdateFound);
    trackedInstalling?.removeEventListener?.('statechange', handleInstallingStateChange);
  };
}
