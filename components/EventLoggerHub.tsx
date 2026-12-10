import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Timer,
  Play,
  FileBarChart2,
  FilePlus2,
  Trash2,
  Clock,
  Globe,
  Layers,
  Users,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Pause,
  Sparkles,
  X,
} from 'lucide-react';
import { EventLog, Organization, Program, UserRole } from '../types';
import {
  computeEventLogStats,
  convertEventLogToDraftProgram,
  createLocalEventLog,
  formatHumanDuration,
  formatStopwatch,
  formatWallClock,
  getOfflineEventLogs,
  getTotalLogElapsedSeconds,
  removeOfflineEventLog,
  upsertOfflineEventLog,
  EVENT_LOGS_CHANNEL,
} from '../services/eventLogService';
import { useMutation as useConvexMutation, useQuery as useConvexQuery } from '../hooks/useConvexMock';
import { api } from '../convex/_generated/api';

interface EventLoggerHubProps {
  activeOrg: Organization | null;
  userRole: UserRole;
  actorName?: string;
  isOfflineBooth?: boolean;
  onCreateDraftFromLog: (draftProgram: Program, sourceLogId: string) => Promise<string | void>;
}

export const EventLoggerHub: React.FC<EventLoggerHubProps> = ({
  activeOrg,
  userRole,
  actorName,
  isOfflineBooth = false,
  onCreateDraftFromLog,
}) => {
  const navigate = useNavigate();
  const canLog = userRole === 'admin' || userRole === 'manager' || userRole === 'operator';
  const canDelete = userRole === 'admin' || userRole === 'manager';
  const canCreateDraft = userRole === 'admin' || userRole === 'manager';

  const isCloudWorkspace = Boolean(
    !isOfflineBooth &&
      activeOrg?.id &&
      !activeOrg.id.startsWith('local-') &&
      !activeOrg.isLocalFolder
  );

  const cloudLogs = useConvexQuery(
    api.eventLogs.listEventLogs,
    isCloudWorkspace ? { organizationId: activeOrg!.id } : 'skip'
  ) as EventLog[] | undefined;

  const startCloudLog = useConvexMutation(api.eventLogs.startEventLog);
  const deleteCloudLog = useConvexMutation(api.eventLogs.deleteEventLog);
  const saveCloudLog = useConvexMutation(api.eventLogs.saveEventLogState);

  const [localLogs, setLocalLogs] = useState<EventLog[]>(() => getOfflineEventLogs());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isStarting, setIsStarting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [convertTarget, setConvertTarget] = useState<EventLog | null>(null);
  const [roundingMins, setRoundingMins] = useState<1 | 5>(1);
  const [isConverting, setIsConverting] = useState(false);

  // Refresh local logs across tabs
  useEffect(() => {
    const syncLocal = () => setLocalLogs(getOfflineEventLogs());
    window.addEventListener('kairon_event_logs_updated', syncLocal);
    window.addEventListener('storage', syncLocal);
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(EVENT_LOGS_CHANNEL);
      ch.addEventListener('message', syncLocal);
    } catch {}
    return () => {
      window.removeEventListener('kairon_event_logs_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
      if (ch) ch.close();
    };
  }, []);

  const logs: EventLog[] = (() => {
    if (!isCloudWorkspace) return localLogs;
    const cloudArr = Array.isArray(cloudLogs) ? cloudLogs : [];
    const cloudIds = new Set(cloudArr.map((l) => l.id));
    // Include any offline fallback logs created while cloud was unreachable so they never disappear
    const localFallbacks = localLogs.filter((l) => l.id.startsWith('local-') && !cloudIds.has(l.id));
    return [...cloudArr, ...localFallbacks].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  })();

  const activeLogs = logs.filter((l) => l.status === 'logging' || l.status === 'paused');
  const completedLogs = logs.filter((l) => l.status === 'completed');

  // Tick live counters on active team banner cards
  useEffect(() => {
    if (activeLogs.length === 0) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeLogs.length]);

  const handleStartLogging = async () => {
    if (!canLog || isStarting) return;
    setIsStarting(true);
    try {
      if (isCloudWorkspace && activeOrg?.id) {
        const res = await startCloudLog({
          organizationId: activeOrg.id,
          startedByName: actorName || undefined,
        });
        if (res?.id) {
          navigate(`/logger/${res.id}`);
          return;
        }
      }
      const created = createLocalEventLog(activeOrg?.id, actorName);
      upsertOfflineEventLog(created);
      navigate(`/logger/${created.id}`);
    } catch (err) {
      console.error('[EventLogger] Cloud start failed, falling back to offline log:', err);
      const created = createLocalEventLog(activeOrg?.id, actorName);
      upsertOfflineEventLog(created);
      navigate(`/logger/${created.id}`);
    } finally {
      setIsStarting(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    if (!canDelete) return;
    try {
      if (isCloudWorkspace && !id.startsWith('local-')) {
        await deleteCloudLog({ id });
      } else {
        removeOfflineEventLog(id);
      }
      setConfirmDeleteId(null);
    } catch (err) {
      console.error('[EventLogger] Failed deleting log:', err);
    }
  };

  const handleConfirmConvert = async () => {
    if (!convertTarget || isConverting) return;
    setIsConverting(true);
    try {
      const draftProgram = convertEventLogToDraftProgram(convertTarget, roundingMins, activeOrg?.id);
      const createdProgramId = await onCreateDraftFromLog(draftProgram, convertTarget.id);
      if (createdProgramId) {
        if (isCloudWorkspace && !convertTarget.id.startsWith('local-')) {
          await saveCloudLog({ id: convertTarget.id, convertedProgramId: createdProgramId }).catch(() => {});
        } else {
          upsertOfflineEventLog({ ...convertTarget, convertedProgramId: createdProgramId, updatedAt: Date.now() });
        }
      }
      setConvertTarget(null);
    } catch (err) {
      console.error('[EventLogger] Convert to draft failed:', err);
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6 md:space-y-8 pb-28">
      {/* Mobile Back Bar (Desktop uses pinned left Sidebar) */}
      <div className="flex lg:hidden items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Back to Dashboard"
          className="inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] text-xs font-mono font-bold text-slate-700 dark:text-slate-200 shadow-xs cursor-pointer"
        >
          <ArrowLeft size={16} />
          <span>Dashboard</span>
        </button>
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
          Event Logger
        </span>
      </div>

      {/* Distinct Studio Header Banner (Cyan/Amber Identity — Separate from Scheduled Shows) */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0A131F] via-[#0E1726] to-[#0B1D26] border border-cyan-500/20 p-6 md:p-10 text-white shadow-2xl">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[11px] font-mono font-bold uppercase tracking-wider">
              <Timer size={13} aria-hidden="true" />
              <span>Event Logger &bull; As-Run Capture</span>
              <span className="text-white/25">|</span>
              <span className="text-amber-300">Off-Air Isolated</span>
            </div>
            <h1 className="text-3xl md:text-4xl font-black tracking-tight">
              Log Live Events Without a Schedule
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Start counting up in one tap, split segments as real life unfolds, label speakers live or retroactively, and turn any unscripted event into a shareable <strong>Timing Report</strong> or a reusable <strong>Draft Event</strong>. Never touches live Stage Monitors.
            </p>
          </div>

          <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
            {canLog ? (
              <button
                type="button"
                onClick={handleStartLogging}
                disabled={isStarting}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 active:scale-[0.98] disabled:opacity-60 text-[#061018] font-mono text-sm font-black uppercase tracking-wider shadow-xl shadow-cyan-500/25 transition-all cursor-pointer"
              >
                <Play size={18} fill="currentColor" aria-hidden="true" />
                <span>{isStarting ? 'Starting...' : 'Log Live Event'}</span>
              </button>
            ) : (
              <div className="px-4 py-3 rounded-2xl bg-white/[0.06] border border-white/[0.1] text-xs font-mono text-slate-300">
                Speaker role: Read-only access to completed Event Logs
              </div>
            )}
            <span className="text-[11px] font-mono text-slate-400 text-center sm:text-right">
              {isCloudWorkspace ? 'Cloud Team Sync + Offline Resilient' : 'Solo Offline Mode (Instant Local Save)'}
            </span>
          </div>
        </div>
        <div aria-hidden="true" className="absolute -right-24 -top-24 w-72 h-72 bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      {/* Active In-Progress Logging Sessions (Solo Resume + Team Collaboration Banner) */}
      {activeLogs.length > 0 && (
        <section aria-label="Active Event Logs" className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-cyan-600 dark:text-cyan-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
            <span>Active Event Logs ({activeLogs.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeLogs.map((log) => {
              const totalSec = getTotalLogElapsedSeconds(log, nowMs);
              const activeSlot = log.slots[log.slots.length - 1];
              const isPaused = log.status === 'paused';
              return (
                <div
                  key={log.id}
                  className="p-5 rounded-3xl bg-white dark:bg-[#11161F] border-2 border-cyan-500/40 shadow-lg flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                            isPaused
                              ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                          }`}
                        >
                          {isPaused ? <Pause size={10} /> : <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
                          <span>{isPaused ? 'Paused' : 'Logging Live'}</span>
                        </span>
                        {isCloudWorkspace && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-cyan-500">
                            <Users size={11} /> Team Sync
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">{log.title}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        Current: <strong className="text-slate-700 dark:text-slate-200">{activeSlot?.title || 'Segment 1'}</strong> &bull; {log.slots.length} {log.slots.length === 1 ? 'slot' : 'slots'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-2xl font-mono font-black text-cyan-600 dark:text-cyan-400 tabular-nums">
                        {formatStopwatch(totalSec)}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">Started {formatWallClock(log.startedAt)}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/logger/${log.id}`)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    <span>Open Live Logger</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Completed Event Logs Library */}
      <section aria-label="Completed Event Logs" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-mono font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            Saved Event Logs ({completedLogs.length})
          </h2>
        </div>

        {completedLogs.length === 0 ? (
          <div className="rounded-3xl bg-white dark:bg-[#121418] border border-dashed border-slate-300 dark:border-[#22262E] p-8 md:p-12 text-center space-y-6">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-500">
              <Timer size={28} />
            </div>
            <div className="space-y-1.5 max-w-lg mx-auto">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">No Completed Event Logs Yet</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Attending a convention, rehearsal, wedding, or conference without a run sheet? Tap <strong>Log Live Event</strong> to start capturing segments in real time.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto text-left">
              {[
                { step: '1. Tap Start', desc: 'Slot 1 starts counting up immediately from 00:00 — zero setup form.' },
                { step: '2. Tap Next & Label', desc: 'Bank each segment as it finishes and edit current or past slots anytime.' },
                { step: '3. Report & Reuse', desc: 'Share an As-Run Timing Report, copy YouTube chapters, or create a Draft Event.' },
              ].map((s) => (
                <div key={s.step} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0B0D12] border border-slate-200 dark:border-white/[0.06] space-y-1">
                  <div className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400">{s.step}</div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {completedLogs.map((log) => {
              const stats = computeEventLogStats(log);
              return (
                <article
                  key={log.id}
                  className="p-5 md:p-6 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] hover:border-cyan-500/40 transition-all shadow-sm flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-600 dark:text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-wider">
                        <Timer size={10} /> Event Log
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                        {log.isPublicReport && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 text-[10px] font-bold">
                            <Globe size={10} /> Shared
                          </span>
                        )}
                        <span>{log.date}</span>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">{log.title}</h3>
                      {log.subtitle && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{log.subtitle}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#090B0F] px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-white/[0.06]">
                      <span className="inline-flex items-center gap-1.5 font-bold text-cyan-600 dark:text-cyan-400">
                        <Clock size={12} /> {formatHumanDuration(stats.totalSeconds)}
                      </span>
                      <span className="whitespace-nowrap">
                        {formatWallClock(log.startedAt)} – {formatWallClock(log.endedAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Layers size={12} /> {stats.slotCount} slots
                      </span>
                    </div>

                    {log.convertedProgramId && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 size={12} /> Draft Event created from this log
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => navigate(`/logger/${log.id}/report`)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white/[0.08] hover:bg-slate-800 dark:hover:bg-white/[0.14] text-white text-xs font-mono font-bold transition-colors cursor-pointer"
                    >
                      <FileBarChart2 size={13} />
                      <span>View Report</span>
                    </button>

                    {canCreateDraft && (
                      <button
                        type="button"
                        onClick={() => {
                          setRoundingMins(1);
                          setConvertTarget(log);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-mono font-bold transition-colors cursor-pointer"
                      >
                        <FilePlus2 size={13} />
                        <span>Create Draft</span>
                      </button>
                    )}

                    {canDelete && (
                      confirmDeleteId === log.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteLog(log.id)}
                            className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-mono font-bold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-2 rounded-xl bg-slate-200 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 text-[11px] font-mono cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(log.id)}
                          aria-label={`Delete ${log.title}`}
                          title="Delete Event Log"
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Convert to Planned Draft Event Modal */}
      {convertTarget && (
        <div role="dialog" aria-modal="true" aria-labelledby="convert-draft-title" className="fixed inset-0 z-[260] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#060709]/80 backdrop-blur-md" onClick={() => setConvertTarget(null)} />
          <div className="relative w-full max-w-md bg-[#111318] border border-white/[0.1] rounded-3xl p-6 text-white shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 id="convert-draft-title" className="text-base font-bold">Create Draft Event</h3>
                  <p className="text-xs text-slate-400">Promote this Event Log into a reusable Kairon rundown</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setConvertTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-[#090B0F] border border-white/[0.08] text-xs space-y-1">
              <div className="font-bold text-white">{convertTarget.title}</div>
              <div className="font-mono text-slate-400">
                {convertTarget.slots.length} segments &bull; Will open straight in Program Editor as a new Draft in My Programs.
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400 block">
                Duration Rounding Rule
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {([
                  { val: 1 as const, label: 'Nearest 1 Min', desc: 'e.g. 14m 22s → 14m' },
                  { val: 5 as const, label: 'Nearest 5 Mins', desc: 'e.g. 14m 22s → 15m' },
                ]).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setRoundingMins(opt.val)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      roundingMins === opt.val
                        ? 'bg-sky-500/15 border-sky-400/50 text-white'
                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-mono font-bold text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isConverting}
                onClick={handleConfirmConvert}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0369A1] hover:bg-[#0284C7] disabled:opacity-50 text-white text-xs font-mono font-bold uppercase tracking-wider cursor-pointer"
              >
                <FilePlus2 size={14} />
                <span>{isConverting ? 'Creating...' : 'Create & Open Editor'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
