/**
 * Lucian UX/UI Element: Floating Glassmorphism Toast Notification
 * Dependency-free, accessible, supports auto-dismiss with countdown timer bar,
 * Lucian radial glow, and light/dark theme tokens.
 */

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { playAlertSound, SoundAlertType } from '../utils/soundAlerts';

export interface ToastAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title?: string;
  message: string;
  duration?: number;
  sticky?: boolean;
  sound?: SoundAlertType;
  actions?: ToastAction[];
}

const TOAST_EVENT = 'lucian_toast_event';

export function showToast(toast: Omit<ToastItem, 'id'>) {
  const item: ToastItem = {
    ...toast,
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    duration: toast.sticky ? 0 : toast.duration || 3500,
  };
  if (toast.sound) {
    playAlertSound(toast.sound);
  }
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: item }));
}

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handleNewToast = (e: any) => {
      const item: ToastItem = e.detail;
      setToasts((prev) => [...prev.slice(-3), item]);
    };

    window.addEventListener(TOAST_EVENT, handleNewToast);
    return () => window.removeEventListener(TOAST_EVENT, handleNewToast);
  }, []);

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  if (toasts.length === 0) return null;

  return createPortal(
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-3 sm:px-0">
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} onDismiss={() => removeToast(t.id)} />
      ))}
    </div>,
    document.body
  );
};

const ToastCard: React.FC<{ toast: ToastItem; onDismiss: () => void }> = ({ toast, onDismiss }) => {
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (toast.sticky || !toast.duration) return;
    const duration = toast.duration;
    const raf = requestAnimationFrame(() => setStarted(true));
    const timer = setTimeout(() => {
      onDismiss();
    }, duration);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [toast, onDismiss]);

  const config = {
    success: {
      icon: CheckCircle2,
      iconColor: 'text-emerald-500',
      glowColor: 'bg-emerald-500/20',
      barColor: 'bg-emerald-500',
      badgeBg: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
      title: toast.title || 'Thành công',
    },
    error: {
      icon: AlertCircle,
      iconColor: 'text-rose-500',
      glowColor: 'bg-rose-500/20',
      barColor: 'bg-rose-500',
      badgeBg: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
      title: toast.title || 'Đã có lỗi xảy ra',
    },
    warning: {
      icon: AlertTriangle,
      iconColor: 'text-amber-500',
      glowColor: 'bg-amber-500/20',
      barColor: 'bg-amber-500',
      badgeBg: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
      title: toast.title || 'Cảnh báo',
    },
    info: {
      icon: Info,
      iconColor: 'text-teal-500',
      glowColor: 'bg-teal-500/20',
      barColor: 'bg-teal-500',
      badgeBg: 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300',
      title: toast.title || 'Thông báo',
    },
  }[toast.type];

  const Icon = config.icon;

  return (
    <div className="pointer-events-auto relative overflow-hidden bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl ring-1 ring-black/5 p-3.5 transition-transform">
      {/* Lucian Radial Glow */}
      <div className={`pointer-events-none absolute -top-8 -right-8 w-20 h-20 rounded-full ${config.glowColor} blur-xl`} />

      <div className="flex items-start gap-2.5">
        <div className={`p-1.5 rounded-xl ${config.badgeBg} flex-shrink-0 mt-0.5`}>
          <Icon className="w-4 h-4" />
        </div>

        <div className="flex-1 min-w-0 pr-1">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
            {config.title}
          </h4>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
            {toast.message}
          </p>
          {toast.actions && toast.actions.length > 0 && (
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              {toast.actions.map((act, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    act.onClick();
                    onDismiss();
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                    act.variant === 'primary'
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onDismiss}
          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Progress countdown bar */}
      {!toast.sticky && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-100 dark:bg-slate-800">
          <div
            style={{
              width: started ? '0%' : '100%',
              transitionDuration: `${toast.duration || 3500}ms`,
            }}
            className={`h-full ${config.barColor} transition-all ease-linear`}
          />
        </div>
      )}
    </div>
  );
};
