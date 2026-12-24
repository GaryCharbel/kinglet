/**
 * What the content script does on a page, apart from drawing: follow the
 * master switch, and leave the page clean the moment this copy of the
 * script stops belonging to a running extension.
 *
 * A content script outlives its extension. When the extension is updated,
 * switched off or removed, the copy already on a page keeps running with a
 * dead extension API: no storage events reach it, so it must notice on its
 * own. It checks whenever it gets the chance (the link to the background
 * closing, the tab becoming visible, the page coming back from history, the
 * page changing under the host, and a slow heartbeat while visible).
 */
import type { Settings } from '@/src/storage';
import type { HostController } from '@/src/ui/host';

/** How often a visible page checks that its extension is still there. */
export const HEARTBEAT_MS = 30_000;

/**
 * When the link to the background closes, the extension API can take a
 * moment to report that it is gone. Check again after these delays.
 */
export const RECHECK_AFTER_MS = [250, 2_000] as const;

export interface SessionDeps {
  doc: Document;
  host: HostController;
  /** False once this copy of the script no longer has a live extension. */
  isValid(): boolean;
  /** Calls back once, when this copy is known to be dead. */
  onInvalidated(callback: () => void): void;
  getSettings(): Promise<Settings>;
  watchSettings(listener: (settings: Settings) => void): () => void;
  /**
   * Opens a link to the background and calls back when it closes. Returns a
   * function that closes it from this side.
   */
  openLink(onClosed: () => void): () => void;
}

/** Starts the session. Returns a function that ends it and cleans up. */
export function startSession(deps: SessionDeps): () => void {
  const { doc, host } = deps;
  const view = doc.defaultView ?? globalThis;
  let ended = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  /** Counts applied settings, so a slow read cannot undo a newer value. */
  let applied = 0;
  const rechecks = new Set<ReturnType<typeof setTimeout>>();
  let stopWatching: () => void = () => undefined;
  let closeLink: () => void = () => undefined;

  const stopHeartbeat = (): void => {
    if (heartbeat !== undefined) view.clearInterval(heartbeat);
    heartbeat = undefined;
  };

  /** Runs one cleanup step; a dead extension API may throw from any of them. */
  const quietly = (step: () => void): void => {
    try {
      step();
    } catch {
      // Nothing to do: the thing being cleaned up is already gone.
    }
  };

  const end = (): void => {
    if (ended) return;
    ended = true;
    // The page first: whatever else fails, the host must go.
    host.destroy();
    stopHeartbeat();
    for (const timer of rechecks) view.clearTimeout(timer);
    rechecks.clear();
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    view.removeEventListener('pageshow', onPageShow);
    quietly(stopWatching);
    quietly(closeLink);
  };

  /** True while this copy is alive. Ends the session when it is not. */
  const alive = (): boolean => {
    if (ended) return false;
    if (deps.isValid()) return true;
    end();
    return false;
  };

  const apply = (settings: Settings): void => {
    if (!alive()) return;
    applied += 1;
    if (settings.enabled) host.mount();
    else host.unmount();
  };

  const readAndApply = (): void => {
    const before = applied;
    deps
      .getSettings()
      .then((settings) => {
        // A change that arrived while reading is newer than what was read.
        if (applied === before) apply(settings);
      })
      .catch(() => {
        // Storage could not be read: stay as we are, quietly. The next
        // change or page visit tries again.
      });
  };

  const startHeartbeat = (): void => {
    if (ended || heartbeat !== undefined) return;
    heartbeat = view.setInterval(alive, HEARTBEAT_MS);
  };

  function onVisibilityChange(): void {
    if (doc.visibilityState === 'hidden') {
      // Nothing runs in a hidden tab: no heartbeat, no watching the page.
      stopHeartbeat();
      host.pause();
      return;
    }
    if (!alive()) return;
    startHeartbeat();
    // Catches up on whatever happened to the host while hidden.
    host.resume();
  }

  function onPageShow(event: PageTransitionEvent): void {
    if (!alive()) return;
    // Restored from the back/forward cache: the switch may have changed
    // while this page was frozen.
    if (event.persisted) readAndApply();
  }

  deps.onInvalidated(end);
  stopWatching = deps.watchSettings(apply);
  closeLink = deps.openLink(() => {
    // The link also closes when the background goes idle. Only a dead
    // extension ends the session, and `alive` tells the two apart.
    if (!alive()) return;
    for (const delay of RECHECK_AFTER_MS) {
      const timer = view.setTimeout(() => {
        rechecks.delete(timer);
        alive();
      }, delay);
      rechecks.add(timer);
    }
  });
  if (ended) {
    // The extension was already gone when the session started.
    quietly(stopWatching);
    quietly(closeLink);
    return end;
  }
  doc.addEventListener('visibilitychange', onVisibilityChange, {
    passive: true,
  });
  view.addEventListener('pageshow', onPageShow, { passive: true });
  // Visibility is owned here: the host only watches the page between a
  // `resume` and the next `pause`.
  if (doc.visibilityState === 'hidden') host.pause();
  else startHeartbeat();

  readAndApply();
  return end;
}
