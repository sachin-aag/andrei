"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Debounce before persisting after the last edit (report sections, header, criteria review). */
export const AUTOSAVE_DELAY_MS = 1500;

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export type AutoSaveContext = {
  signal?: AbortSignal;
};

export type UseAutoSaveOptions<T> = {
  value: T;
  /**
   * Persist `value`. Return the confirmed snapshot when it differs from the
   * argument (conflict retry, server normalize) so dirty-checking does not
   * treat the pre-save payload as what landed.
   */
  onSave: (value: T, context?: AutoSaveContext) => Promise<void | T>;
  delayMs?: number;
  enabled?: boolean;
  /**
   * Persist dirty value on pagehide/unmount. Defaults to `enabled`.
   * Apply-all pauses debounce (`enabled: false`) but must still beacon
   * accepted wording if the engineer hits Back before the PATCH settles.
   */
  persistOnLeave?: boolean;
  beaconUrl?: string;
  serialize?: (value: T) => string;
  /** Body for pagehide/unmount keepalive. Defaults to `serialize`. */
  beaconSerialize?: (value: T) => string;
  /**
   * On a full page unload (tab close, reload, typed URL), send the last
   * save with `navigator.sendBeacon` first. WebKit drops `fetch` keepalive
   * requests during unload; the beacon is the delivery Safari honours.
   * Requires the beacon URL to accept POST. Client-side navigation still
   * uses fetch keepalive.
   */
  beaconOnUnload?: boolean;
};

function isBenignSaveError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (err instanceof Error && err.name === "AbortError") return true;
  return false;
}

export function useAutoSave<T>({
  value,
  onSave,
  delayMs = AUTOSAVE_DELAY_MS,
  enabled = true,
  persistOnLeave,
  beaconUrl,
  serialize,
  beaconSerialize,
  beaconOnUnload = false,
}: UseAutoSaveOptions<T>) {
  const persistOnLeaveEnabled = persistOnLeave ?? enabled;
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const latestValue = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSaving = useRef(false);
  const pending = useRef(false);
  const flushWaiters = useRef<Array<() => void>>([]);
  /**
   * Serialized snapshot of the last value we either saved or scheduled. Used to
   * skip work when a parent re-render hands us a new object reference whose
   * contents haven't actually changed (very common, since callers usually pass
   * an inline `{ ... }` literal).
   */
  const serializeValue = useCallback(
    (v: T) => (serialize ? serialize(v) : JSON.stringify(v)),
    [serialize]
  );
  const serializeValueRef = useRef(serializeValue);
  useLayoutEffect(() => {
    serializeValueRef.current = serializeValue;
  }, [serializeValue]);
  const beaconSerializeValue = useCallback(
    (v: T) => (beaconSerialize ? beaconSerialize(v) : serializeValue(v)),
    [beaconSerialize, serializeValue]
  );
  const beaconSerializeRef = useRef(beaconSerializeValue);
  useLayoutEffect(() => {
    beaconSerializeRef.current = beaconSerializeValue;
  }, [beaconSerializeValue]);
  const lastSerialized = useRef<string>(serializeValue(value));
  /** Last value confirmed persisted by a successful `onSave`. */
  const lastPersisted = useRef<string>(serializeValue(value));
  const abortRef = useRef<AbortController | null>(null);
  const persistDirtyOnLeave = useRef<(reason?: "unload" | "unmount") => void>(() => {});
  const wasEnabled = useRef(enabled);

  /** Keep in sync so flush() after flushSync(onChange) sees the latest doc immediately. */
  useLayoutEffect(() => {
    latestValue.current = value;
  }, [value]);

  useLayoutEffect(() => {
    persistDirtyOnLeave.current = (reason = "unmount") => {
      if (!persistOnLeaveEnabled || !beaconUrl) return;
      const snapshot = latestValue.current;
      const comparable = serializeValueRef.current(snapshot);
      if (comparable === lastPersisted.current) return;
      const body = beaconSerializeRef.current(snapshot);
      if (reason === "unload" && beaconOnUnload && typeof navigator !== "undefined" && navigator.sendBeacon) {
        try {
          if (navigator.sendBeacon(beaconUrl, new Blob([body], { type: "application/json" }))) {
            lastPersisted.current = comparable;
            lastSerialized.current = comparable;
            return;
          }
        } catch {
          // Fall through to fetch keepalive.
        }
      }
      try {
        void fetch(beaconUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        });
      } catch {
        try {
          navigator.sendBeacon(
            beaconUrl,
            new Blob([body], { type: "application/json" })
          );
        } catch {
          // Page is unloading; best-effort only.
        }
      }
      lastPersisted.current = comparable;
      lastSerialized.current = comparable;
    };
  }, [persistOnLeaveEnabled, beaconUrl, beaconOnUnload]);

  const flushImpl = useRef<() => Promise<void>>(async () => {});

  useLayoutEffect(() => {
    flushImpl.current = async () => {
      if (!enabled) return;

      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }

      if (isSaving.current) {
        pending.current = true;
        await new Promise<void>((resolve) => {
          flushWaiters.current.push(resolve);
        });
        return;
      }

      const snapshot = latestValue.current;
      const serialized = serializeValueRef.current(snapshot);
      if (serialized === lastPersisted.current) {
        return;
      }

      isSaving.current = true;
      setStatus("saving");
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const confirmed = await onSave(snapshot, { signal: controller.signal });
        if (controller.signal.aborted) {
          // Only this attempt owns the indicator; a newer flush already
          // swapped abortRef and must keep Saving….
          if (abortRef.current === controller) {
            setStatus((current) => (current === "saving" ? "idle" : current));
          }
          return;
        }
        const persistedSerialized =
          confirmed === undefined
            ? serialized
            : serializeValueRef.current(confirmed);
        lastSerialized.current = persistedSerialized;
        lastPersisted.current = persistedSerialized;
        setStatus("saved");
        setLastSavedAt(new Date());
      } catch (err) {
        if (isBenignSaveError(err, controller.signal)) {
          if (abortRef.current === controller) {
            setStatus((current) => (current === "saving" ? "idle" : current));
          }
          return;
        }
        console.error("AutoSave error", err);
        setStatus("error");
        throw err;
      } finally {
        isSaving.current = false;
        if (pending.current) {
          pending.current = false;
          try {
            await flushImpl.current();
          } catch {
            // Surface via status; waiters still release below.
          }
        }
        const waiters = flushWaiters.current;
        flushWaiters.current = [];
        for (const resolve of waiters) resolve();
      }
    };
  }, [enabled, onSave]);

  // Persist first in declaration so abort cleanup runs first on unmount
  // (in-flight PATCH is cancelled, then keepalive POST sends the latest value).
  useEffect(
    () => () => {
      persistDirtyOnLeave.current();
    },
    []
  );

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  useLayoutEffect(() => {
    if (enabled) return;
    abortRef.current?.abort();
  }, [enabled]);

  const flush = useCallback(() => flushImpl.current(), []);

  /**
   * True when a chat/submit flush would do work. Does not re-serialize —
   * lastSerialized is updated when a debounce is scheduled or a persist lands.
   */
  const needsFlush = useCallback(() => {
    if (!enabled) return false;
    if (timer.current !== null) return true;
    if (isSaving.current) return true;
    if (pending.current) return true;
    return lastSerialized.current !== lastPersisted.current;
  }, [enabled]);

  const markPersisted = useCallback((next?: T) => {
    const serialized = serializeValueRef.current(
      next === undefined ? latestValue.current : next
    );
    lastSerialized.current = serialized;
    lastPersisted.current = serialized;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!isSaving.current) {
      setStatus((current) => (current === "saving" ? "idle" : current));
    }
  }, []);

  useEffect(() => {
    const justEnabled = enabled && !wasEnabled.current;
    wasEnabled.current = enabled;
    if (!enabled) {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      queueMicrotask(() => {
        setStatus((current) => (current === "saving" ? "idle" : current));
      });
      return;
    }
    const next = serializeValue(value);
    if (next === lastPersisted.current) {
      lastSerialized.current = next;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (!isSaving.current) {
        setStatus((current) => (current === "saving" ? "idle" : current));
      }
      return;
    }
    if (next === lastSerialized.current && !justEnabled) return;
    lastSerialized.current = next;
    if (timer.current) clearTimeout(timer.current);
    setStatus("saving");
    timer.current = setTimeout(() => {
      void flush().catch(() => {
        // Status already set to "error" inside flush.
      });
    }, delayMs);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, delayMs, enabled]);

  useEffect(() => {
    if (!persistOnLeaveEnabled || !beaconUrl) return;
    const handler = () => {
      persistDirtyOnLeave.current("unload");
    };
    window.addEventListener("pagehide", handler);
    window.addEventListener("beforeunload", handler);
    return () => {
      window.removeEventListener("pagehide", handler);
      window.removeEventListener("beforeunload", handler);
    };
  }, [beaconUrl, persistOnLeaveEnabled]);

  return { status, lastSavedAt, flush, needsFlush, markPersisted };
}
