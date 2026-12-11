import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ElementType;
  iconBg?: string;
  iconColor?: string;
  iconImage?: string;
  maxWidth?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  iconBg = 'bg-teal-50 dark:bg-teal-950/60',
  iconColor = 'text-brand-600 dark:text-brand-400',
  iconImage,
  maxWidth = 'max-w-lg',
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;

    // Lưu lại vị trí cuộn trang hiện tại để bảo toàn scroll position
    const scrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;

    // Khóa cuộn trang nền khi mở modal
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Bắt sự kiện phím Escape để đóng modal
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);

      // Khôi phục chính xác vị trí cuộn trang, chống hiện tượng WebKit/Browser bị giật lên đầu trang
      requestAnimationFrame(() => {
        window.scrollTo({ top: scrollY, behavior: 'instant' as ScrollBehavior });
      });
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto flex items-start justify-center p-4 pt-8 sm:pt-14 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Dialog Window */}
      <div
        className={`${maxWidth} w-full relative overflow-visible bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 ring-1 ring-black/5 dark:ring-white/10 p-6 my-auto sm:my-0`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow phản quang nhẹ trên đỉnh modal */}
        <div className="pointer-events-none absolute -top-14 left-1/2 -translate-x-1/2 w-48 h-20 bg-teal-500/15 dark:bg-teal-400/20 blur-2xl rounded-full" />

        {/* Modal Header */}
        <div className="relative z-10 flex items-center justify-between mb-4 pb-3.5 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-3 min-w-0">
            {iconImage ? (
              <div className="w-10 h-10 flex items-center justify-center flex-shrink-0">
                <img
                  src={iconImage}
                  alt={title}
                  className="w-10 h-10 object-contain drop-shadow-sm select-none"
                />
              </div>
            ) : Icon ? (
              <div
                className={`w-10 h-10 rounded-xl ${iconBg} ${iconColor} flex items-center justify-center flex-shrink-0 shadow-xs ring-1 ring-inset ring-black/5 dark:ring-white/10`}
              >
                <Icon className="w-5 h-5" />
              </div>
            ) : null}
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight tracking-tight truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            className="group p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all duration-150 active:scale-90"
            title="Đóng cửa sổ (Esc)"
          >
            <X className="w-5 h-5 transition-transform duration-200 group-hover:rotate-90" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="relative z-10">{children}</div>
      </div>
    </div>,
    document.body
  );
};
