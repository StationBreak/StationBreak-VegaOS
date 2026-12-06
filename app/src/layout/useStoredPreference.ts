import { useCallback, useEffect, useRef, useState } from "react";

// A viewer's preference kept in the plain key-value store: read once, changed with `set` (stored best effort, as the libraries and channel
// choices are). Shared by the screen fit and the appearance.

/** How long the first screen waits for a stored preference. */
export const PREFERENCE_READ_LIMIT_MS = 1000;

export interface PreferenceSetting<T> {
  /** The stored value (the default when nothing is, or the store fails); never throws. */
  load(): Promise<T>;
  /** Stores it; false when it could not be; never throws. */
  save(value: T): Promise<boolean>;
}

/**
 * `ready` is false until the stored value has been read, so a viewer's choice is never drawn as the default first. A store that does not
 * answer in `PREFERENCE_READ_LIMIT_MS` is given up on: `ready` turns true with `initial`, and the answer, if it comes, still applies. A choice
 * made before the stored one has been read stands: the read does not overwrite it.
 */
export function useStoredPreference<T>(
  setting: PreferenceSetting<T>,
  initial: T,
) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  const chosen = useRef(false);
  const fallback = useRef(initial);
  useEffect(() => {
    let current = true;
    const limit = setTimeout(() => {
      if (current) setReady(true);
    }, PREFERENCE_READ_LIMIT_MS);
    // `load` never throws, but a store that rejects anyway reads as the default.
    setting
      .load()
      .catch(() => fallback.current)
      .then((stored) => {
        clearTimeout(limit);
        if (!current) return;
        if (!chosen.current) setValue(stored);
        setReady(true);
      });
    return () => {
      current = false;
      clearTimeout(limit);
    };
  }, [setting]);
  const set = useCallback(
    (next: T) => {
      chosen.current = true;
      setValue(next);
      setting.save(next).catch(() => undefined);
    },
    [setting],
  );
  return { value, set, ready };
}
