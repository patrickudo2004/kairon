import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Pause,
  Play,
  Timer,
  Clock,
  ChevronDown,
  ChevronUp,
  Merge,
  Trash2,
  AlertTriangle,
  Scissors,
  Users,
  Check,
  User,
  FileText,
  Tag,
} from 'lucide-react';
import { EventLog, LoggedSlot, Organization, UserRole } from '../types';
import {
  advanceEventLogSlot,
  deleteSlotFromLog,
  endEventLog,
  EVENT_LOGS_CHANNEL,
  formatStopwatch,
  formatWallClock,
  getOfflineEventLogById,
  getSlotElapsedSeconds,
  getTotalLogElapsedSeconds,
  LOGGER_QUICK_CATEGORIES,
  mergeSlotWithPrevious,
  nudgeActiveBoundary,
  reopenEventLog,
  togglePauseEventLog,
  trimFinalSlot,
  updateLoggedSlot,
  upsertOfflineEventLog,
} from '../services/eventLogService';
import { HoldToConfirmButton } from './HoldToConfirmButton';
import { useMutation as useConvexMutation, useQuery as useConvexQuery } from '../hooks/useConvexMock';
import { api } from '../convex/_generated/api';

interface EventLoggerLiveProps {
  activeOrg: Organization | null;
  userRole: UserRole;
  actorName?: string;
  isOfflineBooth?: boolean;
}

export const EventLoggerLive: React.FC<EventLoggerLiveProps> = ({
  activeOrg,
  userRole,
  actorName,
  isOfflineBooth = false,
}) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const canEdit = userRole === 'admin' || userRole === 'manager' || userRole === 'operator';
  const isLocalId = Boolean(id && id.startsWith('local-'));
  const isCloudMode = Boolean(
    !isOfflineBooth &&
      !isLocalId &&
      id &&
      activeOrg?.id &&
      !activeOrg.id.startsWith('local-') &&
      !activeOrg.isLocalFolder
  );

  const cloudLog = useConvexQuery(
    api.eventLogs.getEventLogById,
    isCloudMode && id ? { id } : 'skip'
  ) as EventLog | null | undefined;

  const saveCloudLog = useConvexMutation(api.eventLogs.saveEventLogState);

  const [log, setLog] = useState<EventLog | null>(() => (id ? getOfflineEventLogById(id) : null));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [expandedSlotId, setExpandedSlotId] = useState<string | null>(null);
  const [durationDrafts, setDurationDrafts] = useState<Record<string, { mins: string; secs: string }>>({});
  const [confirmDeleteSlotId, setConfirmDeleteSlotId] = useState<string | null>(null);
  const [trimMinsInput, setTrimMinsInput] = useState('15');
  const [showTrimPanel, setShowTrimPanel] = useState(false);

  const saveDebounceRef = useRef<any>(null);
  const lastLocalEditAtRef = useRef<number>(0);

  // Hydrate from Cloud Convex when in cloud mode (respecting active local typing window)
  useEffect(() => {
    if (!isCloudMode) return;
    if (cloudLog) {
      if (Date.now() - lastLocalEditAtRef.current > 650 || !log) {
        setLog(cloudLog);
      }
    }
  }, [cloudLog, isCloudMode]);

  // Hydrate from local storage when in local/offline mode
  useEffect(() => {
    if (isCloudMode || !id) return;
    const sync = () => {
      const found = getOfflineEventLogById(id);
      if (found) setLog(found);
    };
    sync();
    window.addEventListener('kairon_event_logs_updated', sync);
    window.addEventListener('storage', sync);
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(EVENT_LOGS_CHANNEL);
      ch.addEventListener('message', sync);
    } catch {}
    return () => {
      window.removeEventListener('kairon_event_logs_updated', sync);
      window.removeEventListener('storage', sync);
      if (ch) ch.close();
    };
  }, [id, isCloudMode]);

  // Wall-clock 250ms UI tick (drift-free across phone locks & tab switches)
  useEffect(() => {
    if (!log || log.status !== 'logging') return;
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, [log?.status]);

  const persistLog = useCallback(
    (nextLog: EventLog, immediate = false) => {
      lastLocalEditAtRef.current = Date.now();
      setLog(nextLog);

      if (!isCloudMode) {
        upsertOfflineEventLog(nextLog);
        return;
      }

      const pushToCloud = () => {
        void saveCloudLog({
          id: nextLog.id,
          title: nextLog.title,
          subtitle: nextLog.subtitle,
          status: nextLog.status,
          startedAt: nextLog.startedAt,
          endedAt: nextLog.endedAt ?? null,
          pausedAt: nextLog.pausedAt ?? null,
          totalPausedMs: nextLog.totalPausedMs ?? 0,
          slots: nextLog.slots,
          lastSplitAt: nextLog.lastSplitAt,
          lastSplitBy: nextLog.lastSplitBy,
        }).catch((err) => {
          console.warn('[EventLogger] Cloud sync failed, cached locally:', err);
          upsertOfflineEventLog(nextLog);
        });
      };

      if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current);
      if (immediate) {
        pushToCloud();
      } else {
        saveDebounceRef.current = setTimeout(pushToCloud, 350);
      }
    },
    [isCloudMode, saveCloudLog]
  );

  useEffect(() => {
    return () => {
      if (saveDebounceRef.current) clearTimeout(saveDebounceRef.current);
    };
  }, []);

  const handleNextSlot = useCallback(() => {
    if (!log || !canEdit || log.status === 'completed') return;
    const now = Date.now();
    setNowMs(now);
    const updated = advanceEventLogSlot(log, now, actorName);
    persistLog(updated, true);
  }, [log, canEdit, actorName, persistLog]);

  const handleTogglePause = useCallback(() => {
    if (!log || !canEdit || log.status === 'completed') return;
    const now = Date.now();
    setNowMs(now);
    const updated = togglePauseEventLog(log, now);
    persistLog(updated, true);
  }, [log, canEdit, persistLog]);

  const handleEndLog = useCallback(() => {
    if (!log || !canEdit) return;
    const now = Date.now();
    const ended = endEventLog(log, now);
    persistLog(ended, true);
    navigate(`/logger/${ended.id}/report`);
  }, [log, canEdit, persistLog, navigate]);

  const handleNudgeBoundary = (deltaSeconds: number) => {
    if (!log || !canEdit || log.status === 'completed') return;
    const now = Date.now();
    setNowMs(now);
    const updated = nudgeActiveBoundary(log, deltaSeconds, now);
    persistLog(updated, true);
  };

  const handleSlotFieldChange = (
    slotId: string,
    updates: Partial<Pick<LoggedSlot, 'title' | 'speaker' | 'category' | 'notes'>>
  ) => {
    if (!log || !canEdit) return;
    const updated = updateLoggedSlot(log, slotId, updates, Date.now());
    persistLog(updated, false);
  };

  const handleSaveSlotDuration = (slotId: string) => {
    if (!log || !canEdit) return;
    const draft = durationDrafts[slotId];
    if (!draft) return;
    const mins = Math.max(0, parseInt(draft.mins || '0', 10) || 0);
    const secs = Math.max(0, Math.min(59, parseInt(draft.secs || '0', 10) || 0));
    const totalSec = Math.max(5, mins * 60 + secs);
    const updated = updateLoggedSlot(log, slotId, { durationSeconds: totalSec }, Date.now());
    persistLog(updated, true);
  };

  const handleMergeWithPrevious = (slotIndex: number) => {
    if (!log || !canEdit || slotIndex <= 0) return;
    const updated = mergeSlotWithPrevious(log, slotIndex, Date.now());
    persistLog(updated, true);
    setExpandedSlotId(null);
  };

  const handleDeleteSlot = (slotIndex: number) => {
    if (!log || !canEdit) return;
    const updated = deleteSlotFromLog(log, slotIndex, Date.now());
    persistLog(updated, true);
    setExpandedSlotId(null);
  };

  const handleTrimFinalAndEnd = () => {
    if (!log || !canEdit) return;
    const mins = Math.max(1, parseInt(trimMinsInput || '15', 10) || 15);
    const trimmed = trimFinalSlot(log, mins * 60, Date.now());
    persistLog(trimmed, true);
    navigate(`/logger/${trimmed.id}/report`);
  };

  // Desktop keyboard shortcuts (ignored while typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (!log || log.status === 'completed' || !canEdit) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        handleNextSlot();
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [log, canEdit, handleNextSlot, handleTogglePause]);

  const activeSlotIndex = log && log.slots.length > 0 ? log.slots.length - 1 : -1;
  const activeSlot = activeSlotIndex >= 0 && log ? log.slots[activeSlotIndex] : null;
  const completedSlots = useMemo(
    () => (log && log.slots.length > 1 ? log.slots.slice(0, -1) : []),
    [log]
  );

  if (isCloudMode && cloudLog === undefined && !log) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-10 h-10 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!log) {
    return (
      <div className="max-w-lg mx-auto my-20 p-8 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] text-center space-y-4">
        <Timer size={32} className="mx-auto text-slate-400" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Event Log Not Found</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          This log may have been deleted or belongs to a different workspace.
        </p>
        <button
          type="button"
          onClick={() => navigate('/logger')}
          className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-mono font-bold"
        >
          Back to Event Logger
        </button>
      </div>
    );
  }

  if (log.status === 'completed') {
    return (
      <div className="max-w-lg mx-auto my-16 p-8 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] text-center space-y-4">
        <Timer size={32} className="mx-auto text-cyan-500" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Event Log Completed</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <strong>{log.title}</strong> has concluded. Open its Timing Report to polish titles, split/edit segments, share, or create a Draft Event — or resume logging a new segment.
        </p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/logger')}
            className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 text-xs font-mono font-bold cursor-pointer"
          >
            All Logs
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                const resumed = reopenEventLog(log, Date.now(), actorName);
                persistLog(resumed, true);
              }}
              className="px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-xs font-mono font-bold cursor-pointer"
            >
              Resume Logging
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`/logger/${log.id}/report`)}
            className="px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold cursor-pointer"
          >
            Open Timing Report
          </button>
        </div>
      </div>
    );
  }

  const activeElapsedSec = activeSlot ? getSlotElapsedSeconds(activeSlot, log, nowMs) : 0;
  const totalElapsedSec = getTotalLogElapsedSeconds(log, nowMs);
  const isPaused = log.status === 'paused';
  const isAccidentalSplitWindow = log.slots.length >= 2 && activeElapsedSec <= 12;
  const isForgottenEndCandidate = activeElapsedSec >= 3 * 3600;

  return (
    <div className="max-w-7xl mx-auto pb-28 lg:pb-12">
      {/* PINNED STICKY STOPWATCH BAR — Always reachable with 1 thumb on Mobile & Tablet! */}
      <div className="sticky top-0 z-30 bg-[#0A0E16]/95 backdrop-blur-xl border-b border-cyan-500/25 px-3 sm:px-5 py-3 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/logger')}
              aria-label="Back to Event Logger Hub"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-slate-200 hover:text-white text-xs font-mono font-bold transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft size={17} />
              <span className="hidden sm:inline">Logs</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                    isPaused
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'}`} />
                  <span>{isPaused ? 'PAUSED' : `SLOT #${log.slots.length}`}</span>
                </span>
                <span className="text-xl sm:text-2xl font-mono font-black text-cyan-300 tabular-nums" data-testid="logger-active-clock">
                  {formatStopwatch(activeElapsedSec)}
                </span>
                <span className="hidden sm:inline text-xs font-mono text-slate-400 tabular-nums">
                  Total {formatStopwatch(totalElapsedSec)}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate max-w-[180px] sm:max-w-xs">
                {activeSlot?.title || 'Segment 1'}
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleTogglePause}
                aria-label={isPaused ? 'Resume event log' : 'Pause event log'}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-white text-xs font-mono font-bold transition-colors cursor-pointer"
              >
                {isPaused ? <Play size={15} fill="currentColor" /> : <Pause size={15} />}
                <span className="hidden sm:inline">{isPaused ? 'Resume' : 'Pause'}</span>
              </button>

              <button
                type="button"
                onClick={handleNextSlot}
                data-testid="logger-next-slot-btn"
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 sm:px-5 rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-[0.98] text-[#051019] text-xs font-mono font-black uppercase tracking-wider shadow-lg shadow-cyan-500/25 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Next Slot</span>
                <ArrowRight size={15} />
              </button>

              <HoldToConfirmButton
                durationMs={1200}
                onConfirm={handleEndLog}
                label="End Log"
                holdingLabel="Ending"
                tapHintLabel="Hold 1.2s"
                className="min-h-[44px] px-3 py-2 text-xs font-mono font-bold whitespace-nowrap"
                title="Press and hold 1.2 seconds to conclude Event Log and open Timing Report"
              />
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="p-4 md:p-6 space-y-5">
        {/* Editable Log Title & Sync Status Row */}
        <div className="p-4 md:p-5 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="event-log-title" className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Event Log Name
              </label>
              <input
                id="event-log-title"
                type="text"
                disabled={!canEdit}
                value={log.title}
                onChange={(e) => persistLog({ ...log, title: e.target.value }, false)}
                placeholder="e.g. Shiloh Day 2 — Evening Encounter"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] focus:border-cyan-500 text-sm font-bold text-slate-900 dark:text-white outline-none"
              />
            </div>
            <div>
              <label htmlFor="event-log-subtitle" className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Venue / Session Note (Optional)
              </label>
              <input
                id="event-log-subtitle"
                type="text"
                disabled={!canEdit}
                value={log.subtitle || ''}
                onChange={(e) => persistLog({ ...log, subtitle: e.target.value }, false)}
                placeholder="e.g. Main Auditorium • Online Stream"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] focus:border-cyan-500 text-sm text-slate-800 dark:text-slate-200 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]">
              <Clock size={12} className="text-cyan-500" />
              Started {formatWallClock(log.startedAt)}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]">
              <Users size={12} className="text-emerald-500" />
              {isCloudMode ? 'Team Realtime Sync' : 'Offline Solo Save'}
            </span>
          </div>
        </div>

        {/* Forgotten-End Fail-Safe Warning (when final slot > 3h) */}
        {isForgottenEndCandidate && canEdit && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
              <div>
                <strong>Did you forget to end this Event Log?</strong> The active segment has been running for over 3 hours. You can trim its final duration cleanly before ending.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowTrimPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090B0F] text-xs font-mono font-bold shrink-0 cursor-pointer"
            >
              <Scissors size={13} />
              <span>Trim Final Slot</span>
            </button>
          </div>
        )}

        {showTrimPanel && canEdit && (
          <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-mono">
              <span>Set final slot duration to:</span>
              <input
                type="number"
                min={1}
                max={600}
                value={trimMinsInput}
                onChange={(e) => setTrimMinsInput(e.target.value)}
                className="w-20 px-2.5 py-1.5 rounded-lg bg-[#090B0F] border border-white/20 text-white font-bold"
              />
              <span>minutes &amp; conclude log</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTrimPanel(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-mono text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTrimFinalAndEnd}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#090B0F] text-xs font-mono font-bold cursor-pointer"
              >
                Trim &amp; View Report
              </button>
            </div>
          </div>
        )}

        {/* Accidental Double-Tap Quick Undo / Merge Strip */}
        {isAccidentalSplitWindow && canEdit && (
          <div className="px-4 py-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-cyan-800 dark:text-cyan-200 font-mono">
              Slot #{log.slots.length} just started{log.lastSplitBy ? ` by ${log.lastSplitBy}` : ''} ({activeElapsedSec}s ago). Accidental tap?
            </span>
            <button
              type="button"
              onClick={() => handleMergeWithPrevious(activeSlotIndex)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-700 dark:text-cyan-200 font-mono font-bold cursor-pointer"
            >
              <Merge size={12} />
              <span>Undo &amp; Merge Back into Slot #{log.slots.length - 1}</span>
            </button>
          </div>
        )}

        {/* 2-Column Studio Grid on Desktop/Landscape, Vertical Stack on Mobile */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (5 cols): Active Counting-Up Slot & Live Console */}
          <div className="lg:col-span-5 space-y-4">
            {activeSlot && (
              <section
                aria-label="Active Counting-Up Slot"
                className="p-5 md:p-6 rounded-3xl bg-gradient-to-b from-[#0E1726] to-[#0A0F18] border-2 border-cyan-500/45 text-white shadow-2xl space-y-5"
              >
                {/* Live Stopwatch Display */}
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-widest text-cyan-300">
                    <span className={`w-2 h-2 rounded-full ${isPaused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'}`} />
                    <span>{isPaused ? 'Timer Paused' : `Active Segment #${log.slots.length}`}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    Started {formatWallClock(activeSlot.startedAt, true)}
                  </span>
                </div>

                <div className="text-center py-3 rounded-2xl bg-black/40 border border-white/[0.08]">
                  <div className="text-5xl sm:text-6xl font-mono font-black tracking-tight tabular-nums text-white">
                    {formatStopwatch(activeElapsedSec)}
                  </div>
                  <div className="mt-1.5 text-xs font-mono text-slate-400 tabular-nums">
                    Total Event Runtime: <strong className="text-cyan-300">{formatStopwatch(totalElapsedSec)}</strong>
                  </div>
                </div>

                {/* Late-Tap Boundary Nudge (Visible on Slot 2+) */}
                {log.slots.length >= 2 && canEdit && (
                  <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
                      <span>Tapped Next Late? Adjust Split Boundary</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => handleNudgeBoundary(-30)}
                        data-testid="logger-nudge-minus-30"
                        className="px-2.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-200 text-xs font-mono font-bold transition-colors cursor-pointer"
                        title="Slide start 30 seconds earlier (borrows 30s from previous slot)"
                      >
                        -30s Earlier
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeBoundary(-15)}
                        className="px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 text-xs font-mono font-bold transition-colors cursor-pointer"
                        title="Slide start 15 seconds earlier"
                      >
                        -15s Earlier
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeBoundary(15)}
                        className="px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 text-xs font-mono font-bold transition-colors cursor-pointer"
                        title="Slide start 15 seconds later (returns 15s to previous slot)"
                      >
                        +15s Later
                      </button>
                    </div>
                  </div>
                )}

                {/* Live Inline Edit Fields for Currently Counting-Up Slot */}
                <div className="space-y-3.5 pt-1">
                  <div>
                    <label htmlFor="active-slot-title" className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1">
                      Current Segment Name (Edit Live)
                    </label>
                    <input
                      id="active-slot-title"
                      type="text"
                      disabled={!canEdit}
                      value={activeSlot.title}
                      onChange={(e) => handleSlotFieldChange(activeSlot.id, { title: e.target.value })}
                      placeholder="e.g. Choir Ministration, Keynote, Opening Prayer..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A10] border border-white/[0.14] focus:border-cyan-400 text-sm font-bold text-white placeholder:text-slate-500 outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="active-slot-speaker" className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1">
                      Speaker / Lead (Optional)
                    </label>
                    <input
                      id="active-slot-speaker"
                      type="text"
                      disabled={!canEdit}
                      value={activeSlot.speaker}
                      onChange={(e) => handleSlotFieldChange(activeSlot.id, { speaker: e.target.value })}
                      placeholder="e.g. Mass Choir, Dr. Sarah Jenkins..."
                      className="w-full px-3.5 py-2 rounded-xl bg-[#070A10] border border-white/[0.12] focus:border-cyan-400 text-xs text-white placeholder:text-slate-500 outline-none"
                    />
                  </div>

                  {/* 1-Tap Quick Category Chips (Zero typing needed on mobile!) */}
                  <div>
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                      Quick Category Tag
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {LOGGER_QUICK_CATEGORIES.map((cat) => {
                        const selected = activeSlot.category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleSlotFieldChange(activeSlot.id, { category: cat })}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition-all cursor-pointer ${
                              selected
                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-white hover:bg-white/[0.08]'
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="active-slot-notes" className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1">
                      What&apos;s Happening / Notes
                    </label>
                    <textarea
                      id="active-slot-notes"
                      rows={2}
                      disabled={!canEdit}
                      value={activeSlot.notes}
                      onChange={(e) => handleSlotFieldChange(activeSlot.id, { notes: e.target.value })}
                      placeholder="Key moments, song titles, transition cues, observations..."
                      className="w-full px-3.5 py-2 rounded-xl bg-[#070A10] border border-white/[0.12] focus:border-cyan-400 text-xs text-slate-200 placeholder:text-slate-500 outline-none resize-none"
                    />
                  </div>
                </div>

                <div className="hidden lg:flex items-center justify-between pt-2 border-t border-white/[0.08] text-[10px] font-mono text-slate-400">
                  <span>Shortcuts: <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-cyan-300">N</kbd> Next Slot &bull; <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-cyan-300">Space</kbd> Pause</span>
                  <button
                    type="button"
                    onClick={() => setShowTrimPanel((v) => !v)}
                    className="text-amber-300 hover:underline cursor-pointer"
                  >
                    Trim Final
                  </button>
                </div>
              </section>
            )}
          </div>

          {/* RIGHT COLUMN (7 cols): Completed Previous Slots (Inline Editable Without Blocking Stopwatch!) */}
          <section aria-label="Completed Logged Segments" className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Completed Segments ({completedSlots.length}) — Tap Any Row to Edit Live
              </h2>
            </div>

            {completedSlots.length === 0 ? (
              <div className="p-8 rounded-3xl bg-white dark:bg-[#121418] border border-dashed border-slate-300 dark:border-[#22262E] text-center space-y-2">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Segment 1 is currently counting up</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Whenever the next part of the event starts, tap <strong>Next Slot</strong> in the top bar. Segment 1 will bank right here so you can label or polish it while Segment 2 keeps running.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Newest completed slot at top so you immediately see the slot you just finished! */}
                {[...completedSlots].reverse().map((slot) => {
                  const realIndex = log.slots.findIndex((s) => s.id === slot.id);
                  const isOpen = expandedSlotId === slot.id;
                  const durSec = Math.max(0, Math.round(slot.durationSeconds || 0));
                  const minsPart = Math.floor(durSec / 60);
                  const secsPart = durSec % 60;
                  const draft = durationDrafts[slot.id] || {
                    mins: String(minsPart),
                    secs: String(secsPart).padStart(2, '0'),
                  };

                  return (
                    <div
                      key={slot.id}
                      data-testid={`logged-slot-card-${realIndex + 1}`}
                      className={`rounded-2xl bg-white dark:bg-[#121418] border transition-all ${
                        isOpen
                          ? 'border-cyan-500/50 shadow-lg'
                          : 'border-slate-200 dark:border-[#22262E] hover:border-cyan-500/30'
                      }`}
                    >
                      {/* Compact Header Row */}
                      <button
                        type="button"
                        onClick={() => {
                          if (!isOpen) {
                            setDurationDrafts((prev) => ({
                              ...prev,
                              [slot.id]: {
                                mins: String(minsPart),
                                secs: String(secsPart).padStart(2, '0'),
                              },
                            }));
                            setExpandedSlotId(slot.id);
                          } else {
                            setExpandedSlotId(null);
                          }
                        }}
                        className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center text-xs font-mono font-bold text-slate-600 dark:text-slate-300 shrink-0">
                            {realIndex + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                {slot.title}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 text-[10px] font-mono font-bold">
                                {slot.category || 'Talk'}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {formatWallClock(slot.startedAt)} – {formatWallClock(slot.endedAt)}
                              {slot.speaker ? ` • ${slot.speaker}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.08] font-mono text-xs font-black text-slate-800 dark:text-cyan-300 tabular-nums">
                            {formatStopwatch(durSec)}
                          </span>
                          {isOpen ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                        </div>
                      </button>

                      {/* Inline Expanded Editor */}
                      {isOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-white/[0.06] space-y-3.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="text-[10px] font-mono font-bold uppercase text-slate-400 flex items-center gap-1 mb-1">
                                <FileText size={10} /> Title
                              </label>
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={slot.title}
                                onChange={(e) => handleSlotFieldChange(slot.id, { title: e.target.value })}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] focus:border-cyan-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-mono font-bold uppercase text-slate-400 flex items-center gap-1 mb-1">
                                <User size={10} /> Speaker / Lead
                              </label>
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={slot.speaker}
                                onChange={(e) => handleSlotFieldChange(slot.id, { speaker: e.target.value })}
                                placeholder="Speaker or team..."
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] focus:border-cyan-500 text-xs text-slate-800 dark:text-slate-200 outline-none"
                              />
                            </div>
                          </div>

                          {/* Category Pills */}
                          <div>
                            <span className="text-[10px] font-mono font-bold uppercase text-slate-400 flex items-center gap-1 mb-1.5">
                              <Tag size={10} /> Category
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {LOGGER_QUICK_CATEGORIES.map((cat) => (
                                <button
                                  key={cat}
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => handleSlotFieldChange(slot.id, { category: cat })}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border cursor-pointer ${
                                    slot.category === cat
                                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-700 dark:text-cyan-200'
                                      : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {cat}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Notes */}
                          <div>
                            <label className="text-[10px] font-mono font-bold uppercase text-slate-400 block mb-1">
                              Notes
                            </label>
                            <textarea
                              rows={2}
                              disabled={!canEdit}
                              value={slot.notes}
                              onChange={(e) => handleSlotFieldChange(slot.id, { notes: e.target.value })}
                              placeholder="Notes about this segment..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] focus:border-cyan-500 text-xs text-slate-800 dark:text-slate-200 outline-none resize-none"
                            />
                          </div>

                          {/* Exact MM:SS Duration Editor + Merge/Delete */}
                          {canEdit && (
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                              <div className="flex items-center gap-1.5 text-xs font-mono">
                                <span className="text-[10px] uppercase text-slate-400">Exact Time:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={999}
                                  aria-label="Duration minutes"
                                  value={draft.mins}
                                  onChange={(e) =>
                                    setDurationDrafts((p) => ({
                                      ...p,
                                      [slot.id]: { ...draft, mins: e.target.value },
                                    }))
                                  }
                                  className="w-14 px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#090B0F] border border-slate-300 dark:border-white/[0.14] text-center font-bold text-slate-900 dark:text-white"
                                />
                                <span className="text-slate-400">m</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={59}
                                  aria-label="Duration seconds"
                                  value={draft.secs}
                                  onChange={(e) =>
                                    setDurationDrafts((p) => ({
                                      ...p,
                                      [slot.id]: { ...draft, secs: e.target.value },
                                    }))
                                  }
                                  className="w-14 px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#090B0F] border border-slate-300 dark:border-white/[0.14] text-center font-bold text-slate-900 dark:text-white"
                                />
                                <span className="text-slate-400">s</span>
                                <button
                                  type="button"
                                  onClick={() => handleSaveSlotDuration(slot.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  <Check size={12} /> Apply
                                </button>
                              </div>

                              <div className="flex items-center gap-2">
                                {realIndex > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleMergeWithPrevious(realIndex)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] text-slate-600 dark:text-slate-300 text-[11px] font-mono font-bold cursor-pointer"
                                    title="Combine with the previous slot"
                                  >
                                    <Merge size={12} /> Merge Up
                                  </button>
                                )}
                                {confirmDeleteSlotId === slot.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleDeleteSlot(realIndex);
                                        setConfirmDeleteSlotId(null);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-mono font-bold cursor-pointer"
                                    >
                                      Confirm Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteSlotId(null)}
                                      className="px-2 py-1.5 rounded-lg bg-slate-200 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 text-[11px] font-mono cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSlotId(slot.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 text-[11px] font-mono font-bold cursor-pointer"
                                  >
                                    <Trash2 size={12} /> Remove
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
