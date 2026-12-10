import { EventLog, LoggedSlot, Program, Slot } from '../types';
import { generateUUID } from '../utils/uuid';
import { minutesToTime, timeToMinutes } from '../utils/time';

export const OFFLINE_EVENT_LOGS_KEY = 'kairon_offline_event_logs';
export const EVENT_LOGS_CHANNEL = 'kairon_event_logs_sync';

export const LOGGER_QUICK_CATEGORIES = [
  'Worship',
  'Keynote',
  'Sermon',
  'Prayer',
  'Music',
  'Talk',
  'Panel',
  'Announcements',
  'Offering',
  'Break',
  'Media',
  'Ceremony',
] as const;

export function getOfflineEventLogs(): EventLog[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_EVENT_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineEventLogs(logs: EventLog[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(OFFLINE_EVENT_LOGS_KEY, JSON.stringify(logs));
    window.dispatchEvent(new Event('kairon_event_logs_updated'));
    try {
      const ch = new BroadcastChannel(EVENT_LOGS_CHANNEL);
      ch.postMessage({ type: 'LOGS_UPDATED', timestamp: Date.now() });
      ch.close();
    } catch {}
  } catch (err) {
    console.warn('[EventLogger] Failed saving offline logs:', err);
  }
}

export function upsertOfflineEventLog(log: EventLog): EventLog[] {
  const existing = getOfflineEventLogs();
  const idx = existing.findIndex((item) => item.id === log.id);
  const next = idx >= 0
    ? existing.map((item, i) => (i === idx ? log : item))
    : [log, ...existing];
  saveOfflineEventLogs(next);
  return next;
}

export function removeOfflineEventLog(id: string): EventLog[] {
  const next = getOfflineEventLogs().filter((item) => item.id !== id);
  saveOfflineEventLogs(next);
  return next;
}

export function getOfflineEventLogById(id: string): EventLog | null {
  return getOfflineEventLogs().find((item) => item.id === id) || null;
}

export function getOfflineEventLogBySlug(slug: string): EventLog | null {
  const clean = (slug || '').trim();
  if (!clean) return null;
  return (
    getOfflineEventLogs().find(
      (item) => item.isPublicReport && (item.shareSlug === clean || item.id === clean)
    ) || null
  );
}

export function slugifyLogTitle(title: string): string {
  const base = (title || 'event-log')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${base || 'event-log'}-${rand}`;
}

/**
 * Live drift-free elapsed seconds for a single slot.
 */
export function getSlotElapsedSeconds(slot: LoggedSlot, log: EventLog, nowMs: number = Date.now()): number {
  if (slot.endedAt != null || log.status === 'completed') {
    return Math.max(0, Math.round(slot.durationSeconds || 0));
  }
  const refMs = log.status === 'paused' && log.pausedAt ? log.pausedAt : nowMs;
  const pausedMs = slot.pausedMs || 0;
  return Math.max(0, Math.floor((refMs - slot.startedAt - pausedMs) / 1000));
}

/**
 * Total elapsed seconds across the entire Event Log (sum of completed slots + live active slot).
 */
export function getTotalLogElapsedSeconds(log: EventLog, nowMs: number = Date.now()): number {
  return (log.slots || []).reduce((sum, slot) => sum + getSlotElapsedSeconds(slot, log, nowMs), 0);
}

/**
 * Formats seconds as MM:SS or H:MM:SS.
 */
export function formatStopwatch(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Formats seconds as readable summary ("14m 22s", "2h 14m").
 */
export function formatHumanDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h 0m`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

/**
 * Formats epoch ms as local HH:mm (or HH:mm:ss).
 */
export function formatWallClock(epochMs?: number | null, includeSeconds = false): string {
  if (!epochMs || !Number.isFinite(epochMs)) return '—';
  const d = new Date(epochMs);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}

/**
 * Creates a brand-new 1-tap Event Log starting Slot 1 immediately at 00:00.
 */
export function createLocalEventLog(organizationId?: string, actorName?: string): EventLog {
  const now = Date.now();
  const dateStr = new Date(now).toISOString().slice(0, 10);
  const defaultTitle = `Event Log — ${new Date(now).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })}`;
  const id = `local-log-${generateUUID()}`;

  return {
    id,
    organizationId: organizationId || 'local-workspace',
    title: defaultTitle,
    subtitle: '',
    date: dateStr,
    status: 'logging',
    startedAt: now,
    endedAt: null,
    pausedAt: null,
    totalPausedMs: 0,
    slots: [
      {
        id: `log-slot-${generateUUID()}`,
        title: 'Segment 1',
        speaker: '',
        category: 'Talk',
        notes: '',
        startedAt: now,
        endedAt: null,
        pausedMs: 0,
        durationSeconds: 0,
      },
    ],
    lastSplitAt: now,
    lastSplitBy: actorName || undefined,
    shareSlug: slugifyLogTitle(defaultTitle),
    isPublicReport: false,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Recalculates contiguous startedAt/endedAt timestamps across all completed slots
 * after post-event MM:SS edits, merges, trims, or deletions.
 */
export function recalculateCompletedTimeline(log: EventLog): EventLog {
  let cursorMs = log.startedAt;
  const slots = log.slots.map((slot) => {
    const durSec = Math.max(1, Math.round(slot.durationSeconds || 1));
    const startedAt = cursorMs;
    const endedAt = startedAt + durSec * 1000;
    cursorMs = endedAt;
    return {
      ...slot,
      startedAt,
      endedAt,
      pausedMs: 0,
      durationSeconds: durSec,
    };
  });

  return {
    ...log,
    slots,
    endedAt: slots.length > 0 ? cursorMs : log.endedAt,
    updatedAt: Date.now(),
  };
}

/**
 * Toggles Pause / Resume without losing real elapsed time on the active slot.
 */
export function togglePauseEventLog(log: EventLog, nowMs: number = Date.now()): EventLog {
  if (log.status === 'completed') return log;

  if (log.status === 'logging') {
    return {
      ...log,
      status: 'paused',
      pausedAt: nowMs,
      updatedAt: nowMs,
    };
  }

  // Resuming from paused
  const deltaPausedMs = Math.max(0, nowMs - (log.pausedAt || nowMs));
  const slots = log.slots.map((slot, idx) => {
    if (idx !== log.slots.length - 1 || slot.endedAt != null) return slot;
    return {
      ...slot,
      pausedMs: (slot.pausedMs || 0) + deltaPausedMs,
    };
  });

  return {
    ...log,
    status: 'logging',
    pausedAt: null,
    totalPausedMs: (log.totalPausedMs || 0) + deltaPausedMs,
    slots,
    updatedAt: nowMs,
  };
}

/**
 * Banks the current active slot with its exact elapsed seconds and immediately starts a fresh slot at 00:00.
 */
export function advanceEventLogSlot(log: EventLog, nowMs: number = Date.now(), actorName?: string): EventLog {
  if (log.status === 'completed') return log;

  // If paused, finalize at pausedAt or resume first cleanly
  const effectiveLog = log.status === 'paused' ? togglePauseEventLog(log, nowMs) : log;
  const slots = [...effectiveLog.slots];

  if (slots.length > 0) {
    const lastIdx = slots.length - 1;
    const active = slots[lastIdx];
    const elapsedSec = Math.max(1, getSlotElapsedSeconds(active, effectiveLog, nowMs));
    slots[lastIdx] = {
      ...active,
      endedAt: nowMs,
      durationSeconds: elapsedSec,
    };
  }

  const nextNum = slots.length + 1;
  slots.push({
    id: `log-slot-${generateUUID()}`,
    title: `Segment ${nextNum}`,
    speaker: '',
    category: 'Talk',
    notes: '',
    startedAt: nowMs,
    endedAt: null,
    pausedMs: 0,
    durationSeconds: 0,
  });

  return {
    ...effectiveLog,
    status: 'logging',
    pausedAt: null,
    slots,
    lastSplitAt: nowMs,
    lastSplitBy: actorName || effectiveLog.lastSplitBy,
    updatedAt: nowMs,
  };
}

/**
 * Slides the split boundary between the previous completed slot and the currently active slot.
 * deltaSeconds < 0 (e.g. -30) => active slot started 30s EARLIER (previous shrinks 30s, active gains 30s).
 * deltaSeconds > 0 (e.g. +15) => active slot started 15s LATER (previous grows 15s, active shrinks 15s).
 * Total event elapsed time stays 100% invariant.
 */
export function nudgeActiveBoundary(log: EventLog, deltaSeconds: number, nowMs: number = Date.now()): EventLog {
  if (log.status === 'completed' || log.slots.length < 2) return log;

  const slots = [...log.slots];
  const activeIdx = slots.length - 1;
  const prevIdx = activeIdx - 1;
  const prev = slots[prevIdx];
  const active = slots[activeIdx];

  const prevDur = Math.max(1, Math.round(prev.durationSeconds || 1));
  const activeElapsed = getSlotElapsedSeconds(active, log, nowMs);

  let appliedDelta = Math.round(deltaSeconds);
  if (appliedDelta < 0) {
    // Active started earlier: previous slot must keep at least 5 seconds
    const maxPullBack = Math.max(0, prevDur - 5);
    appliedDelta = -Math.min(Math.abs(appliedDelta), maxPullBack);
  } else if (appliedDelta > 0) {
    // Active started later: active slot cannot go below 0 seconds elapsed
    appliedDelta = Math.min(appliedDelta, activeElapsed);
  }

  if (appliedDelta === 0) return log;

  const shiftMs = appliedDelta * 1000;
  slots[prevIdx] = {
    ...prev,
    durationSeconds: prevDur + appliedDelta,
    endedAt: (prev.endedAt || active.startedAt) + shiftMs,
  };
  slots[activeIdx] = {
    ...active,
    startedAt: active.startedAt + shiftMs,
  };

  return {
    ...log,
    slots,
    updatedAt: nowMs,
  };
}

/**
 * Updates metadata and/or exact MM:SS duration of a slot (works both live and after completion).
 */
export function updateLoggedSlot(
  log: EventLog,
  slotId: string,
  updates: Partial<Pick<LoggedSlot, 'title' | 'speaker' | 'category' | 'notes' | 'durationSeconds'>>,
  nowMs: number = Date.now()
): EventLog {
  const idx = log.slots.findIndex((s) => s.id === slotId);
  if (idx < 0) return log;

  const slots = [...log.slots];
  const target = slots[idx];

  const nextSlot: LoggedSlot = {
    ...target,
    ...(updates.title !== undefined ? { title: updates.title } : {}),
    ...(updates.speaker !== undefined ? { speaker: updates.speaker } : {}),
    ...(updates.category !== undefined ? { category: updates.category } : {}),
    ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
  };

  const durationChanged =
    updates.durationSeconds !== undefined &&
    Math.round(updates.durationSeconds) !== Math.round(target.durationSeconds) &&
    (target.endedAt != null || log.status === 'completed');

  if (!durationChanged) {
    slots[idx] = nextSlot;
    return { ...log, slots, updatedAt: nowMs };
  }

  const desiredSec = Math.max(5, Math.round(updates.durationSeconds!));

  if (log.status === 'completed') {
    slots[idx] = { ...nextSlot, durationSeconds: desiredSec };
    return recalculateCompletedTimeline({ ...log, slots, updatedAt: nowMs });
  }

  // Live mode editing a previous completed slot: ripple difference into the next slot so wall clock stays honest
  const oldSec = Math.max(1, Math.round(target.durationSeconds || 1));
  const diffSec = desiredSec - oldSec; // positive = target grew, next must shrink
  const nextIdx = idx + 1;

  if (nextIdx < slots.length) {
    const neighbor = slots[nextIdx];
    const neighborIsActive = neighbor.endedAt == null;
    const neighborAvail = neighborIsActive
      ? getSlotElapsedSeconds(neighbor, log, nowMs)
      : Math.max(1, Math.round(neighbor.durationSeconds || 1));

    const minNeighbor = neighborIsActive ? 0 : 5;
    const clampedDiff = diffSec > 0 ? Math.min(diffSec, Math.max(0, neighborAvail - minNeighbor)) : diffSec;
    const appliedTargetSec = Math.max(5, oldSec + clampedDiff);
    const actualDelta = appliedTargetSec - oldSec;

    slots[idx] = {
      ...nextSlot,
      durationSeconds: appliedTargetSec,
      endedAt: (target.endedAt || neighbor.startedAt) + actualDelta * 1000,
    };

    slots[nextIdx] = neighborIsActive
      ? { ...neighbor, startedAt: neighbor.startedAt + actualDelta * 1000 }
      : {
          ...neighbor,
          startedAt: neighbor.startedAt + actualDelta * 1000,
          durationSeconds: Math.max(5, neighborAvail - actualDelta),
        };
  } else {
    slots[idx] = { ...nextSlot, durationSeconds: desiredSec };
  }

  return { ...log, slots, updatedAt: nowMs };
}

/**
 * Merges slots[slotIndex] back into slots[slotIndex - 1] (ideal for undoing accidental double-taps).
 */
export function mergeSlotWithPrevious(log: EventLog, slotIndex: number, nowMs: number = Date.now()): EventLog {
  if (slotIndex <= 0 || slotIndex >= log.slots.length) return log;

  const slots = [...log.slots];
  const prev = slots[slotIndex - 1];
  const curr = slots[slotIndex];
  const currIsActive = curr.endedAt == null && log.status !== 'completed';

  const mergedNotes = [prev.notes, curr.notes].filter((n) => (n || '').trim().length > 0).join('\n');
  const mergedTitle =
    prev.title && !/^Segment \d+$/i.test(prev.title)
      ? prev.title
      : curr.title && !/^Segment \d+$/i.test(curr.title)
      ? curr.title
      : prev.title;

  const merged: LoggedSlot = currIsActive
    ? {
        ...prev,
        title: mergedTitle,
        speaker: prev.speaker || curr.speaker,
        category: prev.category !== 'Talk' ? prev.category : curr.category,
        notes: mergedNotes,
        endedAt: null,
        pausedMs: (prev.pausedMs || 0) + (curr.pausedMs || 0),
        durationSeconds: 0,
      }
    : {
        ...prev,
        title: mergedTitle,
        speaker: prev.speaker || curr.speaker,
        category: prev.category !== 'Talk' ? prev.category : curr.category,
        notes: mergedNotes,
        endedAt: curr.endedAt,
        durationSeconds: Math.max(1, Math.round((prev.durationSeconds || 0) + (curr.durationSeconds || 0))),
      };

  slots.splice(slotIndex - 1, 2, merged);
  const nextLog: EventLog = { ...log, slots, updatedAt: nowMs };
  return log.status === 'completed' ? recalculateCompletedTimeline(nextLog) : nextLog;
}

/**
 * Deletes a slot cleanly (protects against deleting the only active slot while logging).
 */
export function deleteSlotFromLog(log: EventLog, slotIndex: number, nowMs: number = Date.now()): EventLog {
  if (slotIndex < 0 || slotIndex >= log.slots.length) return log;
  if (log.slots.length <= 1) return log;
  if (log.status !== 'completed' && slotIndex === log.slots.length - 1) return log;

  const slots = log.slots.filter((_, i) => i !== slotIndex);
  const nextLog: EventLog = { ...log, slots, updatedAt: nowMs };
  return log.status === 'completed' ? recalculateCompletedTimeline(nextLog) : nextLog;
}

/**
 * Concludes an active Event Log cleanly, freezing exact final duration.
 */
export function endEventLog(log: EventLog, nowMs: number = Date.now()): EventLog {
  if (log.status === 'completed') return log;

  const effectiveEnd = log.status === 'paused' && log.pausedAt ? log.pausedAt : nowMs;
  const slots = log.slots.map((slot, idx) => {
    if (idx !== log.slots.length - 1 || slot.endedAt != null) return slot;
    const elapsedSec = Math.max(1, getSlotElapsedSeconds(slot, log, effectiveEnd));
    return {
      ...slot,
      endedAt: effectiveEnd,
      durationSeconds: elapsedSec,
    };
  });

  return {
    ...log,
    status: 'completed',
    endedAt: effectiveEnd,
    pausedAt: null,
    slots,
    updatedAt: nowMs,
  };
}

/**
 * Forgotten-End Fail-Safe: trims the final slot to a user-chosen duration (seconds)
 * and concludes the log cleanly if still running.
 */
export function trimFinalSlot(log: EventLog, newDurationSeconds: number, nowMs: number = Date.now()): EventLog {
  if (log.slots.length === 0) return log;
  const safeDur = Math.max(5, Math.round(newDurationSeconds));
  const completedBase = log.status === 'completed' ? log : endEventLog(log, nowMs);
  const slots = [...completedBase.slots];
  const lastIdx = slots.length - 1;
  slots[lastIdx] = {
    ...slots[lastIdx],
    durationSeconds: safeDur,
  };
  return recalculateCompletedTimeline({ ...completedBase, slots, updatedAt: nowMs });
}

/**
 * Splits a completed segment into two contiguous segments at `splitAtSeconds`,
 * keeping total event runtime 100% invariant (clamped so each half keeps >= 5s).
 */
export function splitLoggedSlot(
  log: EventLog,
  slotIndex: number,
  splitAtSeconds: number,
  secondTitle?: string,
  nowMs: number = Date.now()
): EventLog {
  if (slotIndex < 0 || slotIndex >= log.slots.length) return log;
  const target = log.slots[slotIndex];
  const totalSec = Math.max(10, Math.round(target.durationSeconds || 0));
  if (totalSec < 10) return log;

  const firstSec = Math.max(5, Math.min(totalSec - 5, Math.round(splitAtSeconds)));
  const secondSec = totalSec - firstSec;

  const firstHalf: LoggedSlot = {
    ...target,
    durationSeconds: firstSec,
  };
  const secondHalf: LoggedSlot = {
    id: `log-slot-${generateUUID()}`,
    title: (secondTitle || '').trim() || `${target.title} (Part 2)`,
    speaker: target.speaker || '',
    category: target.category || 'Talk',
    notes: '',
    startedAt: target.startedAt + firstSec * 1000,
    endedAt: target.endedAt ?? target.startedAt + totalSec * 1000,
    pausedMs: 0,
    durationSeconds: secondSec,
  };

  const slots = [...log.slots];
  slots.splice(slotIndex, 1, firstHalf, secondHalf);
  return recalculateCompletedTimeline({ ...log, slots, updatedAt: nowMs });
}

/**
 * Inserts a missed segment right after `afterIndex` (or at the start if afterIndex < 0)
 * and recalculates contiguous timestamps cleanly.
 */
export function insertLoggedSlotAfter(
  log: EventLog,
  afterIndex: number,
  title: string = 'Inserted Segment',
  durationSeconds: number = 300,
  category: string = 'Talk',
  nowMs: number = Date.now()
): EventLog {
  const safeDur = Math.max(5, Math.round(durationSeconds));
  const newSlot: LoggedSlot = {
    id: `log-slot-${generateUUID()}`,
    title: title.trim() || `Segment ${log.slots.length + 1}`,
    speaker: '',
    category: category || 'Talk',
    notes: '',
    startedAt: log.startedAt,
    endedAt: log.startedAt + safeDur * 1000,
    pausedMs: 0,
    durationSeconds: safeDur,
  };
  const slots = [...log.slots];
  const insertPos = Math.max(0, Math.min(slots.length, afterIndex + 1));
  slots.splice(insertPos, 0, newSlot);
  return recalculateCompletedTimeline({ ...log, slots, updatedAt: nowMs });
}

/**
 * Reopens a completed Event Log cleanly by appending a fresh live counting-up segment.
 */
export function reopenEventLog(log: EventLog, nowMs: number = Date.now(), actorName?: string): EventLog {
  if (log.status !== 'completed') return log;
  const nextNum = log.slots.length + 1;
  const resumedSlot: LoggedSlot = {
    id: `log-slot-${generateUUID()}`,
    title: `Segment ${nextNum}`,
    speaker: '',
    category: 'Talk',
    notes: '',
    startedAt: nowMs,
    endedAt: null,
    pausedMs: 0,
    durationSeconds: 0,
  };
  return {
    ...log,
    status: 'logging',
    endedAt: null,
    pausedAt: null,
    slots: [...log.slots, resumedSlot],
    lastSplitAt: nowMs,
    lastSplitBy: actorName || log.lastSplitBy,
    updatedAt: nowMs,
  };
}

export interface EventLogComputedSlot extends LoggedSlot {
  index: number;
  offsetSeconds: number;
  effectiveDurationSeconds: number;
  clockStart: string;
  clockEnd: string;
  percentOfTotal: number;
}

export interface EventLogStats {
  totalSeconds: number;
  slotCount: number;
  longestSlot: EventLogComputedSlot | null;
  averageSeconds: number;
  computedSlots: EventLogComputedSlot[];
  categoryBreakdown: {
    category: string;
    totalSeconds: number;
    count: number;
    percent: number;
  }[];
  hasForgottenEndWarning: boolean;
}

export function computeEventLogStats(log: EventLog, nowMs: number = Date.now()): EventLogStats {
  const rawDurations = (log.slots || []).map((s) => getSlotElapsedSeconds(s, log, nowMs));
  const totalSeconds = rawDurations.reduce((a, b) => a + b, 0);

  let runningOffset = 0;
  const computedSlots: EventLogComputedSlot[] = (log.slots || []).map((slot, idx) => {
    const dur = rawDurations[idx];
    const offsetSeconds = runningOffset;
    runningOffset += dur;
    const clockStart = formatWallClock(slot.startedAt);
    const clockEnd =
      slot.endedAt != null
        ? formatWallClock(slot.endedAt)
        : log.status === 'completed'
        ? formatWallClock(slot.startedAt + dur * 1000)
        : 'LIVE';
    return {
      ...slot,
      index: idx + 1,
      offsetSeconds,
      effectiveDurationSeconds: dur,
      clockStart,
      clockEnd,
      percentOfTotal: totalSeconds > 0 ? Math.round((dur / totalSeconds) * 100) : 0,
    };
  });

  const longestSlot =
    computedSlots.length > 0
      ? computedSlots.reduce((best, cur) =>
          cur.effectiveDurationSeconds > best.effectiveDurationSeconds ? cur : best
        )
      : null;

  const catMap = new Map<string, { totalSeconds: number; count: number }>();
  for (const s of computedSlots) {
    const key = (s.category || 'Other').trim() || 'Other';
    const prev = catMap.get(key) || { totalSeconds: 0, count: 0 };
    catMap.set(key, {
      totalSeconds: prev.totalSeconds + s.effectiveDurationSeconds,
      count: prev.count + 1,
    });
  }

  const categoryBreakdown = Array.from(catMap.entries())
    .map(([category, val]) => ({
      category,
      totalSeconds: val.totalSeconds,
      count: val.count,
      percent: totalSeconds > 0 ? Math.round((val.totalSeconds / totalSeconds) * 100) : 0,
    }))
    .sort((a, b) => b.totalSeconds - a.totalSeconds);

  const lastSlotDur = computedSlots.length > 0 ? computedSlots[computedSlots.length - 1].effectiveDurationSeconds : 0;
  // Flag if the final slot ran > 3 hours (common when user forgets to tap End overnight)
  const hasForgottenEndWarning = lastSlotDur >= 3 * 3600;

  return {
    totalSeconds,
    slotCount: computedSlots.length,
    longestSlot,
    averageSeconds: computedSlots.length > 0 ? Math.round(totalSeconds / computedSlots.length) : 0,
    computedSlots,
    categoryBreakdown,
    hasForgottenEndWarning,
  };
}

/**
 * Generates clean copy-paste YouTube / Vimeo chapters from elapsed offsets.
 */
export function buildYouTubeChapters(log: EventLog, nowMs: number = Date.now()): string {
  const { computedSlots, totalSeconds } = computeEventLogStats(log, nowMs);
  const useHours = totalSeconds >= 3600;

  return computedSlots
    .map((slot) => {
      const s = Math.max(0, Math.floor(slot.offsetSeconds));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = s % 60;
      const stamp = useHours
        ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
        : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      const label = slot.speaker?.trim() ? `${slot.title} — ${slot.speaker.trim()}` : slot.title;
      return `${stamp} ${label}`;
    })
    .join('\n');
}

/**
 * Safe cross-browser blob download helper (iOS Safari, Android Chrome, Firefox, Desktop & Electron).
 * Appends anchor to DOM and delays object URL revocation so downloads are never cancelled early.
 */
export function triggerSafeBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }, 2500);
}

/**
 * Safely converts an organization logo URL into a PNG data URI for @react-pdf/renderer.
 * Gracefully skips SVG/AVIF/CORS-blocked images instead of crashing PDF generation.
 */
export async function resolvePdfSafeLogoDataUrl(logoUrl?: string): Promise<string | undefined> {
  const src = (logoUrl || '').trim();
  if (!src) return undefined;
  if (/^data:image\/(png|jpeg|jpg);base64,/i.test(src)) return src;
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Logo image load failed'));
      el.src = src;
    });
    const maxDim = 160;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 64) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 64) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngDataUrl = canvas.toDataURL('image/png');
    return /^data:image\/png;base64,/i.test(pngDataUrl) ? pngDataUrl : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Escapes CSV fields safely including CWE-1236 Spreadsheet Formula Injection protection.
 */
export function escapeSafeCsvCell(val: string | number): string {
  const raw = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * Exports a clean Excel-ready UTF-8 BOM CSV file of the Event Log As-Run table.
 */
export function exportEventLogCsv(log: EventLog): void {
  const stats = computeEventLogStats(log);
  const esc = escapeSafeCsvCell;

  const summaryRows = [
    ['Event Log Title', log.title || 'Event Log'],
    ['Venue / Note', log.subtitle || ''],
    ['Date', log.date || ''],
    ['Wall-Clock Span', `${formatWallClock(log.startedAt)} - ${formatWallClock(log.endedAt)}`],
    ['Total Runtime', `${formatHumanDuration(stats.totalSeconds)} (${formatStopwatch(stats.totalSeconds)})`],
    ['Segments Logged', stats.slotCount],
    [],
  ];

  const header = ['#', 'Start Clock', 'End Clock', 'Elapsed Offset', 'Duration (MM:SS)', 'Duration (Seconds)', 'Title', 'Speaker', 'Category', 'Notes'];
  const rows = stats.computedSlots.map((slot) => [
    slot.index,
    slot.clockStart,
    slot.clockEnd,
    formatStopwatch(slot.offsetSeconds),
    formatStopwatch(slot.effectiveDurationSeconds),
    slot.effectiveDurationSeconds,
    slot.title,
    slot.speaker || '',
    slot.category || 'Talk',
    slot.notes || '',
  ]);

  const csvBody = [
    ...summaryRows.map((r) => r.map(esc).join(',')),
    header.map(esc).join(','),
    ...rows.map((r) => r.map(esc).join(',')),
  ].join('\r\n');

  // Prefix UTF-8 BOM (\uFEFF) so Windows Excel displays dashes, bullets, and accents cleanly
  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const safeName = (log.title || 'kairon-event-log').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60);
  triggerSafeBlobDownload(blob, `${safeName}_as_run_log.csv`);
}

/**
 * Converts a completed (or active) Event Log into a clean Kairon Planned Draft Program
 * ready to open in Program Editor and run on all 6 live displays.
 */
export function convertEventLogToDraftProgram(
  log: EventLog,
  roundingMinutes: 1 | 5 = 1,
  organizationId?: string
): Program {
  const { computedSlots } = computeEventLogStats(log);
  const newUuid = generateUUID();

  const startDate = new Date(log.startedAt || Date.now());
  const startTime = `${String(startDate.getHours()).padStart(2, '0')}:${String(startDate.getMinutes()).padStart(2, '0')}`;

  const draftSlots: Slot[] = computedSlots.map((s) => {
    const exactMins = s.effectiveDurationSeconds / 60;
    const rounded =
      roundingMinutes === 5
        ? Math.max(5, Math.round(exactMins / 5) * 5)
        : Math.max(1, Math.round(exactMins));

    return {
      id: generateUUID(),
      title: s.title || `Segment ${s.index}`,
      speaker: s.speaker || '',
      durationMinutes: rounded,
      type: s.category || 'Talk',
      details: s.notes || '',
      productionNotes: '',
      prompterText: '',
    };
  });

  const totalDraftMins = draftSlots.reduce((sum, s) => sum + s.durationMinutes, 0);
  const endTime = minutesToTime((timeToMinutes(startTime) + totalDraftMins) % (24 * 60));

  const cleanTitle = (log.title || 'New Event').replace(/^Event Log\s*[—-]\s*/i, '').trim() || 'New Event';

  return {
    id: `local-${newUuid}`,
    slug: newUuid,
    organizationId: organizationId || log.organizationId || undefined,
    title: `${cleanTitle} (Draft)`,
    subtitle: log.subtitle || `Generated from Event Log (${log.date})`,
    date: new Date().toISOString().slice(0, 10),
    startTime,
    endTime,
    slots: draftSlots,
    isManualMode: true,
    isOnHold: false,
    holdMessage: '',
    currentSlotIndex: 0,
    isTimerActive: false,
    timerStartTimestamp: null,
    secondsElapsed: 0,
    isPublic: true,
    status: 'draft',
  };
}
