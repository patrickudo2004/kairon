import React, { Component } from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw, WifiOff } from 'lucide-react';

interface EventLoggerErrorBoundaryProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  allowOfflineFallback?: boolean;
}

interface EventLoggerErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Local ErrorBoundary specifically for Event Logger & Public Timing Report views.
 * Prevents transient Convex/network errors from crashing the entire Kairon Studio shell.
 */
export class EventLoggerErrorBoundary extends Component<
  EventLoggerErrorBoundaryProps,
  EventLoggerErrorBoundaryState
> {
  override state: EventLoggerErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): EventLoggerErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unable to sync Event Log right now.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[EventLoggerErrorBoundary] Caught render error:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const backHref = this.props.backHref || '/logger';
    const backLabel = this.props.backLabel || 'Back to Event Logger';

    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6 bg-slate-50 dark:bg-[#060709]">
        <div className="max-w-md w-full p-7 rounded-3xl bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#22262E] shadow-xl text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
            <AlertTriangle size={22} />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Could Not Load Cloud Event Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              The cloud backend returned a temporary sync error. Your local Event Logs remain safe and unaffected.
            </p>
            <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 break-words pt-1">
              {this.state.errorMessage.slice(0, 180)}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                const isElectron = Boolean(
                  (window as any).electron?.isElectron || window.location.protocol === 'file:'
                );
                if (isElectron) {
                  window.location.hash = `#${backHref}`;
                } else {
                  window.location.href = backHref;
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-slate-800 dark:text-white text-xs font-mono font-bold cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{backLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
            {this.props.allowOfflineFallback !== false && (
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('kairon_booth_mode', 'true');
                  } catch {}
                  const isElectron = Boolean(
                    (window as any).electron?.isElectron || window.location.protocol === 'file:'
                  );
                  if (isElectron) {
                    window.location.hash = '#/logger';
                  } else {
                    window.location.href = '/logger';
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-600 dark:text-amber-300 text-xs font-mono font-bold cursor-pointer"
              >
                <WifiOff size={13} />
                <span>Use Offline Mode</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
