import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  FilePlus2,
  Share2,
  Copy,
  Check,
  Download,
  FileSpreadsheet,
  Youtube,
  QrCode,
  Timer,
  Edit3,
  Merge,
  Trash2,
  Scissors,
  AlertTriangle,
  Globe,
  Sparkles,
  X,
} from 'lucide-react';
import QRCode from 'react-qr-code';
import { pdf } from '@react-pdf/renderer';
import { EventLog, Organization, Program, UserRole } from '../types';
import {
  buildYouTubeChapters,
  computeEventLogStats,
  convertEventLogToDraftProgram,
  deleteSlotFromLog,
  exportEventLogCsv,
  formatHumanDuration,
  formatStopwatch,
  formatWallClock,
  getOfflineEventLogById,
  getOfflineEventLogBySlug,
  LOGGER_QUICK_CATEGORIES,
  mergeSlotWithPrevious,
  slugifyLogTitle,
  trimFinalSlot,
  updateLoggedSlot,
  upsertOfflineEventLog,
} from '../services/eventLogService';
import EventLogReportPDF from './EventLogReportPDF';
import { useMutation as useConvexMutation, useQuery as useConvexQuery } from '../hooks/useConvexMock';
import { api } from '../convex/_generated/api';

interface EventLogReportProps {
  activeOrg?: Organization | null;
  userRole?: UserRole;
  isOfflineBooth?: boolean;
  isPublicStandalone?: boolean;
  slugOverride?: string;
  onCreateDraftFromLog?: (draftProgram: Program, sourceLogId: string) => Promise<string | void>;
}

export const EventLogReport: React.FC<EventLogReportProps> = ({
  activeOrg = null,
  userRole = 'speaker',
  isOfflineBooth = false,
  isPublicStandalone = false,
  slugOverride,
  onCreateDraftFromLog,
}) => {
  const params = useParams<{ id?: string; slug?: string }>();
  const id = params.id;
  const slug = slugOverride || params.slug;
  const navigate = useNavigate();

  const canEdit = !isPublicStandalone && (userRole === 'admin' || userRole === 'manager' || userRole === 'operator');
  const canCreateDraft = !isPublicStandalone && (userRole === 'admin' || userRole === 'manager') && Boolean(onCreateDraftFromLog);

  const isLocalId = Boolean(id && id.startsWith('local-'));
  const isCloudWorkspace = Boolean(
    !isPublicStandalone &&
      !isOfflineBooth &&
      !isLocalId &&
      id &&
      activeOrg?.id &&
      !activeOrg.id.startsWith('local-') &&
      !activeOrg.isLocalFolder
  );

  // Cloud queries (private OR public standalone)
  const cloudPrivateLog = useConvexQuery(
    api.eventLogs.getEventLogById,
    isCloudWorkspace && id ? { id } : 'skip'
  ) as EventLog | null | undefined;

  const cloudPublicLog = useConvexQuery(
    api.eventLogs.getPublicEventLogBySlug,
    isPublicStandalone && slug ? { slug } : 'skip'
  ) as (EventLog & { organizationName?: string; organizationLogoUrl?: string }) | null | undefined;

  const saveCloudLog = useConvexMutation(api.eventLogs.saveEventLogState);

  const [localLog, setLocalLog] = useState<EventLog | null>(() => {
    if (isPublicStandalone && slug) return getOfflineEventLogBySlug(slug);
    if (id) return getOfflineEventLogById(id);
    return null;
  });

  useEffect(() => {
    if (isPublicStandalone) {
      if (slug) setLocalLog(getOfflineEventLogBySlug(slug));
      return;
    }
    if (isCloudWorkspace || !id) return;
    const sync = () => setLocalLog(getOfflineEventLogById(id));
    sync();
    window.addEventListener('kairon_event_logs_updated', sync);
    return () => window.removeEventListener('kairon_event_logs_updated', sync);
  }, [id, slug, isPublicStandalone, isCloudWorkspace]);

  const log: (EventLog & { organizationName?: string; organizationLogoUrl?: string }) | null = isPublicStandalone
    ? cloudPublicLog || localLog
    : isCloudWorkspace
    ? cloudPrivateLog || localLog
    : localLog;

  const [copiedChapters, setCopiedChapters] = useState(false);
  const [showChaptersPreview, setShowChaptersPreview] = useState(false);
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [durationDraft, setDurationDraft] = useState<{ mins: string; secs: string }>({ mins: '0', secs: '00' });
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [roundingMins, setRoundingMins] = useState<1 | 5>(1);
  const [isConverting, setIsConverting] = useState(false);
  const [showTrimModal, setShowTrimModal] = useState(false);
  const [trimMins, setTrimMins] = useState('15');

  const stats = useMemo(() => (log ? computeEventLogStats(log) : null), [log]);
  const youtubeChapters = useMemo(() => (log ? buildYouTubeChapters(log) : ''), [log]);

  const persistUpdate = async (next: EventLog) => {
    setLocalLog(next);
    if (isCloudWorkspace && !next.id.startsWith('local-')) {
      await saveCloudLog({
        id: next.id,
        title: next.title,
        subtitle: next.subtitle,
        status: next.status,
        startedAt: next.startedAt,
        endedAt: next.endedAt ?? null,
        slots: next.slots,
        isPublicReport: next.isPublicReport,
        shareSlug: next.shareSlug,
        convertedProgramId: next.convertedProgramId,
      });
    } else {
      upsertOfflineEventLog(next);
    }
  };

  const shareUrl = useMemo(() => {
    if (!log) return '';
    const token = log.shareSlug || log.id;
    const isElectron =
      typeof window !== 'undefined' &&
      Boolean((window as any).electron?.isElectron || window.location.protocol === 'file:');
    const origin = isElectron
      ? 'https://kairon-murex.vercel.app'
      : typeof window !== 'undefined'
      ? window.location.origin
      : 'https://kairon-murex.vercel.app';
    return `${origin}/log/${token}`;
  }, [log]);

  const handleToggleShare = async () => {
    if (!log || !canEdit) return;
    const nextPublic = !log.isPublicReport;
    const nextSlug = log.shareSlug || slugifyLogTitle(log.title);
    await persistUpdate({ ...log, isPublicReport: nextPublic, shareSlug: nextSlug, updatedAt: Date.now() });
  };

  const handleCopyShareUrl = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl).then(() => {
      setCopiedShareUrl(true);
      setTimeout(() => setCopiedShareUrl(false), 2000);
    });
  };

  const handleCopyChapters = () => {
    if (!youtubeChapters) return;
    navigator.clipboard.writeText(youtubeChapters).then(() => {
      setCopiedChapters(true);
      setTimeout(() => setCopiedChapters(false), 2000);
    });
  };

  const handleDownloadPdf = async () => {
    if (!log || !stats || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      const doc = (
        <EventLogReportPDF
          log={log}
          stats={stats}
          orgName={log.organizationName || activeOrg?.name || 'Kairon Studio'}
          logoUrl={log.organizationLogoUrl || activeOrg?.logoUrl || ''}
        />
      );
      const blob = await pdf(doc).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safe = (log.title || 'event-log').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60);
      a.href = url;
      a.download = `${safe}_Timing_Report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('[EventLogger] PDF generation failed:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleConfirmConvert = async () => {
    if (!log || !onCreateDraftFromLog || isConverting) return;
    setIsConverting(true);
    try {
      const draft = convertEventLogToDraftProgram(log, roundingMins, activeOrg?.id);
      const createdId = await onCreateDraftFromLog(draft, log.id);
      if (createdId) {
        await persistUpdate({ ...log, convertedProgramId: createdId, updatedAt: Date.now() }).catch(() => {});
      }
      setShowConvertModal(false);
    } finally {
      setIsConverting(false);
    }
  };

  const handleTrimFinal = async () => {
    if (!log || !canEdit) return;
    const mins = Math.max(1, parseInt(trimMins || '15', 10) || 15);
    const trimmed = trimFinalSlot(log, mins * 60, Date.now());
    await persistUpdate(trimmed);
    setShowTrimModal(false);
  };

  const isLoading =
    (isPublicStandalone && cloudPublicLog === undefined && !localLog) ||
    (!isPublicStandalone && isCloudWorkspace && cloudPrivateLog === undefined && !localLog);

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!log || !stats) {
    return (
      <div className={isPublicStandalone ? 'min-h-screen bg-[#060709] text-white flex items-center justify-center p-6' : 'max-w-lg mx-auto my-20 p-8'}>
        <div className="max-w-md w-full p-8 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] text-center space-y-4">
          <Timer size={34} className="mx-auto text-slate-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Timing Report Unavailable</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isPublicStandalone
              ? 'This shared Event Log report link is either private or no longer exists.'
              : 'This Event Log could not be found in your current workspace.'}
          </p>
          {isPublicStandalone ? (
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-mono font-bold"
            >
              Visit Kairon Studio
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/logger')}
              className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-mono font-bold"
            >
              Back to Event Logger
            </button>
          )}
        </div>
      </div>
    );
  }

  const wrapperClass = isPublicStandalone
    ? 'dark min-h-screen bg-[#060709] text-slate-100 py-8 px-4 md:px-8'
    : 'p-4 md:p-8 pb-28';

  return (
    <div className={wrapperClass}>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {!isPublicStandalone && (
              <button
                type="button"
                onClick={() => navigate('/logger')}
                aria-label="Back to Event Logger"
                className="p-2.5 rounded-xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="space-y-1">
              <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                <Timer size={13} />
                <span>As-Run Event Log Report</span>
                {log.organizationName && (
                  <>
                    <span className="text-slate-400">&bull;</span>
                    <span className="text-slate-400">{log.organizationName}</span>
                  </>
                )}
              </div>
              <h1 className="text-2xl md:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                {log.title}
              </h1>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {log.date} &bull; {formatWallClock(log.startedAt)} – {formatWallClock(log.endedAt)}
                {log.subtitle ? ` • ${log.subtitle}` : ''}
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {canCreateDraft && (
              <button
                type="button"
                onClick={() => {
                  setRoundingMins(1);
                  setShowConvertModal(true);
                }}
                data-testid="report-create-draft-btn"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0369A1] hover:bg-[#0284C7] text-white text-xs font-mono font-bold uppercase tracking-wider shadow-lg shadow-sky-900/30 transition-all cursor-pointer"
              >
                <FilePlus2 size={14} />
                <span>Create Draft Event</span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => setShowSharePanel((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-mono font-bold transition-colors cursor-pointer ${
                  log.isPublicReport
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#121418] border-slate-200 dark:border-[#22262E] text-slate-700 dark:text-slate-200 hover:border-cyan-500/40'
                }`}
              >
                <Share2 size={13} />
                <span>{log.isPublicReport ? 'Shared Link On' : 'Share Report'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyChapters}
              data-testid="report-copy-chapters-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] hover:border-cyan-500/40 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold transition-colors cursor-pointer"
            >
              {copiedChapters ? <Check size={13} className="text-emerald-500" /> : <Youtube size={13} className="text-rose-500" />}
              <span>{copiedChapters ? 'Copied Chapters!' : 'Copy Video Chapters'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] hover:border-cyan-500/40 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold transition-colors cursor-pointer"
            >
              <Download size={13} />
              <span>{isGeneratingPdf ? 'Building PDF...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => exportEventLogCsv(log)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] hover:border-cyan-500/40 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold transition-colors cursor-pointer"
            >
              <FileSpreadsheet size={13} />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Shareable Read-Only Link Popover Panel */}
        {showSharePanel && canEdit && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#121418] border border-cyan-500/35 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="space-y-2.5 flex-1 min-w-0">
              <div className="flex items-center gap-3">
                <Globe size={18} className="text-cyan-500 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Shareable Read-Only Timing Report</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Send this clean read-only link to pastors, conference organizers, or clients — zero login required.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleToggleShare}
                  data-testid="toggle-public-report-btn"
                  className={`px-4 py-2 rounded-xl text-xs font-mono font-bold transition-colors cursor-pointer ${
                    log.isPublicReport
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-600 dark:text-emerald-300'
                      : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                  }`}
                >
                  {log.isPublicReport ? '● Public Link Enabled (Click to Turn Off)' : 'Enable Public Report Link'}
                </button>

                {log.isPublicReport && (
                  <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      aria-label="Shareable Event Log report URL"
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] text-xs font-mono text-slate-700 dark:text-cyan-300"
                    />
                    <button
                      type="button"
                      onClick={handleCopyShareUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-white/[0.1] text-white text-xs font-mono font-bold cursor-pointer"
                    >
                      {copiedShareUrl ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                      <span>{copiedShareUrl ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {log.isPublicReport && (
              <div className="p-2.5 rounded-2xl bg-white border border-slate-200 shrink-0 flex flex-col items-center gap-1">
                <QRCode value={shareUrl} size={84} />
                <span className="text-[9px] font-mono font-bold text-slate-600 uppercase flex items-center gap-1">
                  <QrCode size={10} /> Scan Report
                </span>
              </div>
            )}
          </div>
        )}

        {/* Forgotten-End Warning Banner */}
        {stats.hasForgottenEndWarning && canEdit && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
              <span>
                The final segment ran for over 3 hours — if you forgot to hit End right away, you can cleanly trim its duration.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTrimModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090B0F] text-xs font-mono font-bold shrink-0 cursor-pointer"
            >
              <Scissors size={13} /> Trim Final Slot
            </button>
          </div>
        )}

        {/* 4 Executive KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-5 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E]">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Runtime
            </div>
            <div className="text-2xl md:text-3xl font-black font-mono text-cyan-600 dark:text-cyan-400 mt-1 tabular-nums">
              {formatHumanDuration(stats.totalSeconds)}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
              Exact {formatStopwatch(stats.totalSeconds)}
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E]">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Wall-Clock Span
            </div>
            <div className="text-2xl md:text-3xl font-black font-mono text-slate-900 dark:text-white mt-1 tabular-nums">
              {formatWallClock(log.startedAt)}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
              Concluded {formatWallClock(log.endedAt)}
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E]">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Segments Logged
            </div>
            <div className="text-2xl md:text-3xl font-black font-mono text-slate-900 dark:text-white mt-1 tabular-nums">
              {stats.slotCount}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1">
              Avg {formatHumanDuration(stats.averageSeconds)} / slot
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E]">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Longest Segment
            </div>
            <div className="text-2xl md:text-3xl font-black font-mono text-amber-500 mt-1 tabular-nums">
              {stats.longestSlot ? formatHumanDuration(stats.longestSlot.effectiveDurationSeconds) : '—'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1 truncate">
              {stats.longestSlot?.title || '—'}
            </div>
          </div>
        </div>

        {/* Category Breakdown (Clean Vertical Progress Rows — Phone & PDF Friendly!) */}
        {stats.categoryBreakdown.length > 0 && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Time Distribution by Category
              </h2>
              <button
                type="button"
                onClick={() => setShowChaptersPreview((v) => !v)}
                className="text-xs font-mono text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                {showChaptersPreview ? 'Hide Video Chapters' : 'Preview Video Chapters'}
              </button>
            </div>

            <div className="space-y-3">
              {stats.categoryBreakdown.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      {cat.category}{' '}
                      <span className="text-slate-400 font-normal">({cat.count} {cat.count === 1 ? 'slot' : 'slots'})</span>
                    </span>
                    <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                      <strong>{formatHumanDuration(cat.totalSeconds)}</strong> &bull; {cat.percent}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400"
                      style={{ width: `${Math.max(2, cat.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {showChaptersPreview && (
              <div className="mt-4 p-4 rounded-2xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.08] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono font-bold uppercase text-slate-500 dark:text-slate-400">
                    YouTube / Livestream Chapters
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyChapters}
                    className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    {copiedChapters ? 'Copied!' : 'Copy All'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed" data-testid="youtube-chapters-preview">
                  {youtubeChapters}
                </pre>
              </div>
            )}
          </section>
        )}

        {/* Full As-Run Timestamped Table */}
        <section className="rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Full Timestamped As-Run Breakdown
            </h2>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowTrimModal(true)}
                className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                <Scissors size={12} /> Trim Final Slot
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {stats.computedSlots.map((slot) => {
              const isEditing = editingSlotId === slot.id;
              const mins = Math.floor(slot.effectiveDurationSeconds / 60);
              const secs = slot.effectiveDurationSeconds % 60;

              return (
                <div key={slot.id} className="p-4 sm:px-6 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center text-xs font-mono font-bold text-slate-500 dark:text-slate-300 shrink-0 mt-0.5">
                        {slot.index}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-sm text-slate-900 dark:text-white">{slot.title}</h3>
                          <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 text-[10px] font-mono font-bold">
                            {slot.category || 'Talk'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock size={11} /> {slot.clockStart} – {slot.clockEnd}
                          </span>
                          <span>Offset {formatStopwatch(slot.offsetSeconds)}</span>
                          {slot.speaker && <span className="text-slate-700 dark:text-slate-200 font-semibold">{slot.speaker}</span>}
                        </div>
                        {slot.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed pt-0.5">{slot.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-10 sm:pl-0">
                      <div className="text-right">
                        <div className="font-mono text-sm font-black text-slate-900 dark:text-cyan-300 tabular-nums">
                          {formatStopwatch(slot.effectiveDurationSeconds)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">{slot.percentOfTotal}%</div>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingSlotId(null);
                            } else {
                              setDurationDraft({ mins: String(mins), secs: String(secs).padStart(2, '0') });
                              setEditingSlotId(slot.id);
                            }
                          }}
                          aria-label={`Edit segment ${slot.index}`}
                          className="p-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.12] text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          <Edit3 size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Post-Event Inline Polish Editor */}
                  {isEditing && canEdit && (
                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/[0.08] space-y-3 pl-0 sm:pl-10">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={slot.title}
                          onChange={(e) => void persistUpdate(updateLoggedSlot(log, slot.id, { title: e.target.value }))}
                          placeholder="Segment title"
                          className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] text-xs font-bold text-slate-900 dark:text-white"
                        />
                        <input
                          type="text"
                          value={slot.speaker}
                          onChange={(e) => void persistUpdate(updateLoggedSlot(log, slot.id, { speaker: e.target.value }))}
                          placeholder="Speaker / Lead"
                          className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] text-xs text-slate-800 dark:text-slate-200"
                        />
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {LOGGER_QUICK_CATEGORIES.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => void persistUpdate(updateLoggedSlot(log, slot.id, { category: cat }))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border cursor-pointer ${
                              slot.category === cat
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-600 dark:text-cyan-200'
                                : 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>

                      <textarea
                        rows={2}
                        value={slot.notes}
                        onChange={(e) => void persistUpdate(updateLoggedSlot(log, slot.id, { notes: e.target.value }))}
                        placeholder="Notes..."
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-white/[0.1] text-xs text-slate-800 dark:text-slate-200 resize-none"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1.5 text-xs font-mono">
                          <span className="text-[10px] text-slate-400 uppercase">Duration:</span>
                          <input
                            type="number"
                            min={0}
                            max={999}
                            value={durationDraft.mins}
                            onChange={(e) => setDurationDraft((p) => ({ ...p, mins: e.target.value }))}
                            className="w-14 px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#090B0F] border border-slate-300 dark:border-white/[0.15] text-center font-bold"
                          />
                          <span>m</span>
                          <input
                            type="number"
                            min={0}
                            max={59}
                            value={durationDraft.secs}
                            onChange={(e) => setDurationDraft((p) => ({ ...p, secs: e.target.value }))}
                            className="w-14 px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#090B0F] border border-slate-300 dark:border-white/[0.15] text-center font-bold"
                          />
                          <span>s</span>
                          <button
                            type="button"
                            onClick={() => {
                              const total = Math.max(
                                5,
                                (parseInt(durationDraft.mins || '0', 10) || 0) * 60 +
                                  Math.min(59, parseInt(durationDraft.secs || '0', 10) || 0)
                              );
                              void persistUpdate(updateLoggedSlot(log, slot.id, { durationSeconds: total }));
                              setEditingSlotId(null);
                            }}
                            className="px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Save Time
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          {slot.index > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                void persistUpdate(mergeSlotWithPrevious(log, slot.index - 1));
                                setEditingSlotId(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-xs font-mono text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <Merge size={12} /> Merge Up
                            </button>
                          )}
                          {log.slots.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                void persistUpdate(deleteSlotFromLog(log, slot.index - 1));
                                setEditingSlotId(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Public Standalone Branding Footer */}
        {isPublicStandalone && (
          <footer className="pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-slate-400">
            <span>Logged with <strong className="text-white">Kairon Studio</strong> &bull; As-Run Event Logger</span>
            <Link to="/" className="text-sky-400 hover:text-sky-300 hover:underline">
              Try Kairon Studio Free Open Beta &rarr;
            </Link>
          </footer>
        )}
      </div>

      {/* Trim Final Slot Modal */}
      {showTrimModal && canEdit && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[260] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#060709]/80 backdrop-blur-md" onClick={() => setShowTrimModal(false)} />
          <div className="relative w-full max-w-sm bg-[#111318] border border-white/[0.1] rounded-3xl p-6 text-white space-y-4">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Scissors size={16} className="text-amber-400" /> Trim Final Segment
            </h3>
            <p className="text-xs text-slate-400">
              Adjust the final segment&apos;s duration (useful if you forgot to hit End right when the event finished).
            </p>
            <div className="flex items-center gap-2 text-xs font-mono">
              <label htmlFor="trim-final-mins">Final duration (minutes):</label>
              <input
                id="trim-final-mins"
                type="number"
                min={1}
                max={600}
                value={trimMins}
                onChange={(e) => setTrimMins(e.target.value)}
                className="w-24 px-3 py-2 rounded-xl bg-[#090B0F] border border-white/15 text-white font-bold"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowTrimModal(false)} className="px-3.5 py-2 rounded-xl text-xs font-mono text-slate-400 hover:text-white">
                Cancel
              </button>
              <button type="button" onClick={handleTrimFinal} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090B0F] text-xs font-mono font-bold cursor-pointer">
                Apply Trim
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Draft Event Modal */}
      {showConvertModal && canCreateDraft && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[260] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-[#060709]/80 backdrop-blur-md" onClick={() => setShowConvertModal(false)} />
          <div className="relative w-full max-w-md bg-[#111318] border border-white/[0.1] rounded-3xl p-6 text-white shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold">Create Draft Event</h3>
                  <p className="text-xs text-slate-400">Convert this Event Log into a reusable Kairon show</p>
                </div>
              </div>
              <button type="button" aria-label="Close modal" onClick={() => setShowConvertModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400 block">
                Duration Rounding Rule
              </span>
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
                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setShowConvertModal(false)} className="px-4 py-2.5 rounded-xl text-xs font-mono text-slate-400 hover:text-white">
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

export default EventLogReport;
