/**
 * The toolbar icon shows whether Kinglet is switched on: the normal icon,
 * or its dimmed "off" drawing. Changing it needs no permission; the action
 * API comes with the manifest's `action` key.
 */
import type { Settings } from '@/src/storage';

export const ICON_SIZES = [16, 32, 48, 128] as const;

export type IconPaths = Record<(typeof ICON_SIZES)[number], string>;

/** The packaged icon files for one state, by size. */
export function iconPaths(enabled: boolean): IconPaths {
  const prefix = enabled ? '' : 'off-';
  return Object.fromEntries(
    ICON_SIZES.map((size) => [size, `icon/${prefix}${String(size)}.png`]),
  ) as IconPaths;
}

export interface ToolbarIconDeps {
  getSettings(): Promise<Settings>;
  watchSettings(listener: (settings: Settings) => void): () => void;
  setIcon(paths: IconPaths): Promise<void>;
  /** Told about a failure; the icon is only a hint, so nothing else stops. */
  onError(error: unknown): void;
}

/**
 * Sets the icon from the stored switch now, and again whenever it changes.
 * The browser forgets a changed icon when it restarts, so this runs every
 * time the service worker starts.
 */
export function syncToolbarIcon(deps: ToolbarIconDeps): () => void {
  /** Counts changes seen, so a slow first read cannot undo a newer one. */
  let seen = 0;
  const show = (settings: Settings): void => {
    seen += 1;
    deps.setIcon(iconPaths(settings.enabled)).catch(deps.onError);
  };

  const stop = deps.watchSettings(show);
  const before = seen;
  deps
    .getSettings()
    .then((settings) => {
      if (seen === before) show(settings);
    })
    .catch(deps.onError);
  return stop;
}
