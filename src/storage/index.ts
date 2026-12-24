/**
 * The one storage module. Nothing else in the extension may touch the
 * storage API (ESLint enforces this), so every stored value is typed,
 * defaulted and versioned here.
 */
import { storage } from 'wxt/utils/storage';

/** Bump when the shape of stored data changes, and add a migration below. */
export const DATA_VERSION = 1;

export interface Settings {
  /** Master switch for the whole extension. */
  enabled: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  enabled: true,
});

/** Every key the extension stores. Add new keys here, nowhere else. */
export const STORAGE_KEYS = {
  settings: 'local:settings',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

const settingsItem = storage.defineItem<Settings>(STORAGE_KEYS.settings, {
  fallback: { ...DEFAULT_SETTINGS },
  version: DATA_VERSION,
  migrations: {},
});

/**
 * Stored data can be missing, older or damaged. Anything that is not a valid
 * value falls back to its default instead of reaching the rest of the code.
 */
export function normaliseSettings(value: unknown): Settings {
  const stored =
    typeof value === 'object' && value !== null
      ? (value as Partial<Record<keyof Settings, unknown>>)
      : {};
  return {
    enabled:
      typeof stored.enabled === 'boolean'
        ? stored.enabled
        : DEFAULT_SETTINGS.enabled,
  };
}

export async function getSettings(): Promise<Settings> {
  return normaliseSettings(await settingsItem.getValue());
}

export async function updateSettings(
  patch: Partial<Settings>,
): Promise<Settings> {
  const next = normaliseSettings({ ...(await getSettings()), ...patch });
  await settingsItem.setValue(next);
  return next;
}

/** Writes the defaults on first run so the stored data carries its version. */
export async function initialiseSettings(): Promise<Settings> {
  const current = await getSettings();
  await settingsItem.setValue(current);
  return current;
}

/**
 * Calls `listener` whenever the settings change, from any tab or the popup.
 * Returns a function that stops listening.
 */
export function watchSettings(
  listener: (settings: Settings) => void,
): () => void {
  return settingsItem.watch((value) => listener(normaliseSettings(value)));
}
