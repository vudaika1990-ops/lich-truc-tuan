import React, { useState, useEffect } from 'react';
import {
  CalendarDays,
  Settings,
  Sun,
  Moon,
  Link2,
  KeyRound,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { DutySchedulePage } from './pages/DutySchedulePage';
import { ToastContainer, showToast } from './components/Toast';
import { Modal } from './components/Modal';
import {
  api,
  getGasUrl,
  setGasUrl,
  getStoredToken,
  setStoredToken,
} from './api/client';

export const App: React.FC = () => {
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('theme');
      if (saved === 'dark') {
        document.documentElement.classList.add('dark');
        return true;
      }
    } catch {
      // ignore
    }
    return document.documentElement.classList.contains('dark');
  });

  const [connVersion, setConnVersion] = useState<number>(0);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [gasUrlInput, setGasUrlInput] = useState<string>(() => getGasUrl());
  const [pinInput, setPinInput] = useState<string>(() => getStoredToken());
  const [newAdminPin, setNewAdminPin] = useState<string>('');
  const [savingPin, setSavingPin] = useState<boolean>(false);
  const [testingConn, setTestingConn] = useState<boolean>(false);
  const [hasGasUrl, setHasGasUrl] = useState<boolean>(() => Boolean(getGasUrl()));

  useEffect(() => {
    setHasGasUrl(Boolean(getGasUrl()));
  }, [connVersion]);

  const toggleTheme = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('theme', 'light');
      }
      return next;
    });
  };

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = gasUrlInput.trim();
    if (!trimmedUrl || !trimmedUrl.startsWith('https://script.google.com/')) {
      showToast({
        type: 'warning',
        message: 'URL Web App Google Apps Script phải bắt đầu bằng https://script.google.com/',
      });
      return;
    }

    setTestingConn(true);
    setGasUrl(trimmedUrl);
    setStoredToken(pinInput.trim());

    try {
      await api.initDatabase();
      const role = await api.getClientRole();
      setHasGasUrl(true);
      setConnVersion((v) => v + 1);
      setShowSettings(false);
      showToast({
        type: 'success',
        message: role.is_admin
          ? 'Kết nối Google Apps Script thành công (Quyền Quản trị)!'
          : 'Kết nối thành công (Chế độ Chỉ xem — nhập đúng mã PIN để chỉnh sửa).',
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        message: err?.message || 'Không thể kết nối tới Google Apps Script Web App.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleUpdateAdminPin = async () => {
    setSavingPin(true);
    try {
      const clean = newAdminPin.trim();
      const res = await api.setAdminPin(clean);
      setStoredToken(clean ? (res?.token || clean) : '');
      setPinInput(clean);
      setNewAdminPin('');
      setConnVersion((v) => v + 1);
      showToast({
        type: 'success',
        message: clean
          ? 'Đã bật mã PIN Quản trị! Người không có PIN sẽ ở chế độ Chỉ xem.'
          : 'Đã tắt yêu cầu mã PIN Quản trị.',
      });
    } catch (err: any) {
      showToast({
        type: 'error',
        message: err?.message || 'Không thể cập nhật mã PIN Quản trị.',
      });
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#edf0f5] dark:bg-[#0d1117] text-slate-800 dark:text-slate-100 flex flex-col font-sans transition-colors">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#d8dee8] dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-sm flex-shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                Phân Công Lịch Trực Tuần
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Đồng bộ Google Sheets &bull; Apps Script Web App
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setGasUrlInput(getGasUrl());
                setPinInput(getStoredToken());
                setShowSettings(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                hasGasUrl
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-100 animate-pulse'
              }`}
              title="Cấu hình URL Google Apps Script & Mã PIN"
            >
              {hasGasUrl ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {hasGasUrl ? 'Kết nối GAS' : 'Chưa kết nối GAS'}
              </span>
              <Settings className="w-3.5 h-3.5 opacity-75" />
            </button>

            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              title={isDarkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {!hasGasUrl ? (
          <div className="max-w-xl mx-auto mt-10 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-card p-6 sm:p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mx-auto">
              <Link2 className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Kết nối Google Apps Script Web App
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Để bắt đầu sử dụng lịch trực trực tuyến, hãy dán đường dẫn{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">
                https://script.google.com/macros/s/.../exec
              </code>{' '}
              sau khi triển khai Apps Script.
            </p>
            <button
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition-colors"
            >
              <Settings className="w-4 h-4" />
              Cấu hình URL ngay
            </button>
          </div>
        ) : (
          <DutySchedulePage
            onOpenSettings={() => setShowSettings(true)}
            connectionVersion={connVersion}
          />
        )}
      </main>

      <footer className="border-t border-[#d8dee8] dark:border-slate-800/80 py-4 text-center text-xs text-slate-500 dark:text-slate-400 bg-[#edf0f5]/60 dark:bg-[#0d1117]/60">
        <div className="max-w-7xl mx-auto px-4 flex items-center justify-between flex-wrap gap-2">
          <div>
            Phân Công Lịch Trực Tuần &copy; {new Date().getFullYear()} &bull; Google Apps Script &amp; Cloudflare Pages
          </div>
          <div>Tách riêng từ hệ thống Quản Lý Văn Bản PRO</div>
        </div>
      </footer>

      <Modal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        title="Cấu hình Kết nối & Quyền Quản trị"
        subtitle="Kết nối tới Web App Google Apps Script"
        icon={Settings}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveConnection} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              URL Web App Google Apps Script <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                required
                value={gasUrlInput}
                onChange={(e) => setGasUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Mẹo: Có thể chia sẻ link kèm <code className="font-mono">?gas_url=...</code> để đồng nghiệp tự động kết nối.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Mã PIN Quản trị (tùy chọn)
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Để trống nếu Apps Script chưa đặt ADMIN_PIN"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={testingConn}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-60"
            >
              {testingConn ? 'Đang kiểm tra...' : 'Lưu & Kiểm tra kết nối'}
            </button>
          </div>
        </form>

        {hasGasUrl && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Bảo mật: Đặt / Đổi mã PIN Quản trị trên Apps Script
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Khi đặt mã PIN, chỉ người nhập đúng PIN mới được sửa lịch. Để trống và bấm Cập nhật để tắt PIN.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={newAdminPin}
                onChange={(e) => setNewAdminPin(e.target.value)}
                placeholder="Nhập mã PIN mới (hoặc để trống để tắt)"
                className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                onClick={handleUpdateAdminPin}
                disabled={savingPin}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60 shrink-0"
              >
                {savingPin ? 'Đang lưu...' : 'Cập nhật PIN'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ToastContainer />
    </div>
  );
};

export default App;
