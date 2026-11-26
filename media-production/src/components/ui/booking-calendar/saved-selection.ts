'use client';

import { useSyncExternalStore } from 'react';

/** Long enough to sign up and verify an email; short enough not to resurface days later. */
export const SELECTION_TTL_MS = 60 * 60 * 1000;

export interface SavedSelection {
  /** UTC starts of the chosen hours. Nothing personal is stored. */
  hours: string[];
  /** True while the customer is away signing in, so the booking dialog reopens. */
  resume: boolean;
}

const EMPTY: SavedSelection = { hours: [], resume: false };
const keyFor = (studioId: string) => `booking-selection:${studioId}`;

// Used when the browser refuses storage, so choosing times still works.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

/** Returns an empty selection for anything missing, expired or not in the expected shape. */
export function parseSelection(raw: string | null, now: number): SavedSelection {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as { hours?: unknown; resume?: unknown; savedAt?: unknown };
    if (typeof value.savedAt !== 'number' || now - value.savedAt > SELECTION_TTL_MS) return EMPTY;
    if (
      !Array.isArray(value.hours) ||
      !value.hours.every((h) => typeof h === 'string' && !Number.isNaN(Date.parse(h)))
    ) {
      return EMPTY;
    }
    return { hours: value.hours as string[], resume: value.resume === true };
  } catch {
    return EMPTY;
  }
}

export function saveSelection(studioId: string, selection: SavedSelection): void {
  const key = keyFor(studioId);
  const raw = selection.hours.length > 0 ? JSON.stringify({ ...selection, savedAt: Date.now() }) : null;
  if (raw) memory.set(key, raw);
  else memory.delete(key);
  try {
    if (raw) window.localStorage.setItem(key, raw);
    else window.localStorage.removeItem(key);
  } catch {
    // The in-memory copy above keeps the page working.
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener('storage', notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener('storage', notify);
  };
}

/**
 * The chosen hours, kept across sign-in, reloads and language changes. The server
 * render is always empty, so the saved choice appears after hydration without a mismatch.
 */
export function useSavedSelection(studioId: string): SavedSelection {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      const stored = readRaw(keyFor(studioId));
      return stored && parseSelection(stored, Date.now()).hours.length > 0 ? stored : null;
    },
    () => null,
  );
  // Expiry was already checked in the snapshot, so parse without a clock here.
  return parseSelection(raw, 0);
}
