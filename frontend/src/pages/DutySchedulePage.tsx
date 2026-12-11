import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Users,
  Copy,
  Save,
  FileSpreadsheet,
  Camera,
  AlertTriangle,
  Trash2,
  Edit2,
  ArrowLeftRight,
  BarChart3,
  Shield,
  Eye,
  Search,
  Check,
  CalendarOff,
  Sun,
  Moon,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { api, getGasUrl } from '../api/client';
import { showToast, ToastItem } from '../components/Toast';
import { Modal } from '../components/Modal';
import { StaggeredPage, StaggeredItem } from '../components/StaggeredEntrance';
import { downloadFile } from '../utils/download';

interface DutyEntry {
  name: string;
  swapped_with: string;
}

interface DutyDay {
  date: string;
  display_date: string;
  thu: string;
  is_weekend: boolean;
  day: {
    bao_cao_ngay: DutyEntry[];
    truc_dien_thoai: DutyEntry[];
    truc_camera: DutyEntry[];
  };
  night: {
    truc_dien_thoai: DutyEntry[];
    truc_camera: DutyEntry[];
  };
  resting_staff: string[];
  leave_staff: string[];
}

interface DutyWarning {
  date: string;
  type: string;
  message: string;
}

interface DutyGroup {
  id: number;
  name: string;
  description?: string;
}

interface DutyStaff {
  id: number;
  name: string;
  full_name?: string;
  role_title?: string;
  phone?: string;
  group_id: number;
  group_name?: string;
  can_truc_ban: number;
  can_truc_he_thong: number;
  can_bao_cao: number;
}

type ShiftKey = 'day' | 'night';
type SlotKey = 'bao_cao_ngay' | 'truc_dien_thoai' | 'truc_camera';

const SLOT_LIMIT: Record<SlotKey, number> = {
  bao_cao_ngay: 1,
  truc_dien_thoai: 1,
  truc_camera: 4,
};

const SLOT_TITLE: Record<string, string> = {
  'day.bao_cao_ngay': 'Ca Ngày (07h–19h) • Báo cáo ngày',
  'day.truc_dien_thoai': 'Ca Ngày (07h–19h) • Trực điện thoại',
  'day.truc_camera': 'Ca Ngày (07h–19h) • Trực camera (tối đa 4)',
  'night.truc_dien_thoai': 'Ca Đêm (19h–07h) • Trực điện thoại',
  'night.truc_camera': 'Ca Đêm (19h–07h) • Trực camera (tối đa 4)',
};

function getMondayIso(d: Date): string {
  const copy = new Date(d);
  const day = copy.getDay();
  const diff = copy.getDate() - day + (day === 0 ? -6 : 1);
  copy.setDate(diff);
  const y = copy.getFullYear();
  const m = String(copy.getMonth() + 1).padStart(2, '0');
  const dd = String(copy.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function addDaysIso(isoDate: string, offset: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + offset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatEntry(e: DutyEntry): string {
  if (!e.name) return '';
  if (e.swapped_with && e.swapped_with !== e.name) {
    return `${e.name} (đổi với ${e.swapped_with})`;
  }
  return e.name;
}

function notify(message: string, type: ToastItem['type'] = 'info') {
  showToast({ type, message });
}

interface DutySchedulePageProps {
  onOpenSettings?: () => void;
  connectionVersion?: number;
}

export const DutySchedulePage: React.FC<DutySchedulePageProps> = ({
  onOpenSettings,
  connectionVersion = 0,
}) => {
  const [isAdmin, setIsAdmin] = useState<boolean>(true);
  const [groups, setGroups] = useState<DutyGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<number>(1);
  const [weekStart, setWeekStart] = useState<string>(() => getMondayIso(new Date()));

  const [days, setDays] = useState<DutyDay[]>([]);
  const [warnings, setWarnings] = useState<DutyWarning[]>([]);
  const [displayRange, setDisplayRange] = useState<string>('');
  const [staffList, setStaffList] = useState<DutyStaff[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [capturing, setCapturing] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [highlightQuery, setHighlightQuery] = useState<string>('');
  const scheduleCaptureRef = useRef<HTMLDivElement | null>(null);

  // Cell editor modal
  const [editingCell, setEditingCell] = useState<{
    dayIdx: number;
    shift: ShiftKey;
    slot: SlotKey;
  } | null>(null);
  const [draftEntries, setDraftEntries] = useState<DutyEntry[]>([]);
  const [customStaffName, setCustomStaffName] = useState<string>('');

  // Staff & Leave modal (quản lý theo từng nhóm)
  const [showStaffModal, setShowStaffModal] = useState<boolean>(false);
  const [modalGroupId, setModalGroupId] = useState<number>(1);
  const [modalStaffList, setModalStaffList] = useState<DutyStaff[]>([]);
  const [modalLeaves, setModalLeaves] = useState<any[]>([]);
  const [staffForm, setStaffForm] = useState({
    id: 0,
    name: '',
    full_name: '',
    role_title: '',
    phone: '',
    can_truc_ban: true,
    can_truc_he_thong: true,
    can_bao_cao: true,
  });
  const [leaveForm, setLeaveForm] = useState({
    staff_id: 0,
    leave_date: '',
    reason: '',
  });

  // Stats modal
  const [showStatsModal, setShowStatsModal] = useState<boolean>(false);
  const [dutyStats, setDutyStats] = useState<any[]>([]);
  const [statsRange, setStatsRange] = useState<{ start: string; end: string }>({
    start: '',
    end: '',
  });

  const loadRoleAndGroups = useCallback(async () => {
    if (!getGasUrl()) return;
    try {
      const [roleRes, grpRes] = await Promise.all([
        api.getClientRole().catch(() => ({ is_admin: true, role: 'admin' })),
        api.getDutyGroups().catch(() => []),
      ]);
      setIsAdmin(Boolean(roleRes?.is_admin));
      if (Array.isArray(grpRes) && grpRes.length > 0) {
        setGroups(grpRes);
        setSelectedGroupId((prev) => (grpRes.some((g: DutyGroup) => g.id === prev) ? prev : grpRes[0].id));
      }
    } catch (e) {
      console.error(e);
    }
  }, [connectionVersion]);

  const loadWeekData = useCallback(async () => {
    if (!getGasUrl()) {
      setDays([]);
      setWarnings([]);
      setDisplayRange('');
      return;
    }
    setLoading(true);
    try {
      const weekEnd = addDaysIso(weekStart, 6);
      const [weekRes, staffRes, leavesRes] = await Promise.all([
        api.getDutyWeek(selectedGroupId, weekStart),
        api.getDutyStaff(),
        api.getDutyLeaves(weekStart, weekEnd),
      ]);
      setDays(weekRes?.days || []);
      setWarnings(weekRes?.warnings || []);
      setDisplayRange(weekRes?.display_range || '');
      setStaffList(Array.isArray(staffRes) ? staffRes : []);
      setLeaves(Array.isArray(leavesRes) ? leavesRes : []);
      setHasUnsavedChanges(false);
    } catch (err: any) {
      if (err?.message !== 'GAS_URL_MISSING') {
        notify(err?.message || 'Không thể tải dữ liệu lịch trực', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [selectedGroupId, weekStart, connectionVersion]);

  useEffect(() => {
    loadRoleAndGroups();
  }, [loadRoleAndGroups]);

  useEffect(() => {
    loadWeekData();
  }, [loadWeekData]);

  const handleSaveWeek = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const res = await api.saveDutyWeek(selectedGroupId, days, false);
      setDays(res?.days || days);
      setWarnings(res?.warnings || []);
      setHasUnsavedChanges(false);
      notify('Đã lưu lịch trực tuần thành công!', 'success');
    } catch (err: any) {
      notify(err?.message || 'Lỗi khi lưu lịch trực', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPreviousWeek = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await api.copyPreviousDutyWeek(selectedGroupId, weekStart);
      setDays(res?.days || []);
      setWarnings(res?.warnings || []);
      setHasUnsavedChanges(true);
      notify('Đã sao chép lịch từ tuần trước. Bấm Lưu Lịch để xác nhận!', 'info');
    } catch (err: any) {
      notify(err?.message || 'Lỗi sao chép tuần trước', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      if (hasUnsavedChanges && isAdmin) {
        await api.saveDutyWeek(selectedGroupId, days, false);
        setHasUnsavedChanges(false);
      }
      const res = await api.exportDutyExcel(selectedGroupId, weekStart, {
        week_start: weekStart,
        display_range: displayRange,
        days,
      });
      if (res?.filename) {
        notify(`Đã xuất file Excel: ${res.filename}`, 'success');
      } else {
        notify('Xuất Excel hoàn tất!', 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'Lỗi khi xuất file Excel', 'error');
    }
  };

  const handleCaptureScreenshot = async () => {
    if (!scheduleCaptureRef.current || capturing || days.length === 0) return;
    setCapturing(true);
    try {
      // Chờ React render lại trạng thái chụp (hiển thị tiêu đề tuần, ẩn nút '+ Chọn')
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      const el = scheduleCaptureRef.current;
      const isDark = document.documentElement.classList.contains('dark');
      const dataUrl = await toPng(el, {
        pixelRatio: 2,
        backgroundColor: isDark ? '#0f172a' : '#ffffff',
        cacheBust: true,
      });

      const filename = `Lich_Truc_Tuan_${weekStart}.png`;
      let savedPath = '';
      try {
        const saveRes = await api.saveDutyScreenshot(filename, dataUrl);
        if (saveRes?.saved_to) {
          savedPath = saveRes.saved_to;
        }
      } catch {
        // Fallback cho trình duyệt LAN không có quyền gọi API lưu trực tiếp trên máy chủ
      }
      if (!savedPath) {
        downloadFile(dataUrl, filename, 'image/png');
      }

      let copiedToClipboard = false;
      if (navigator.clipboard && typeof window.ClipboardItem !== 'undefined') {
        try {
          const blob = await (await fetch(dataUrl)).blob();
          await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
          copiedToClipboard = true;
        } catch {
          // Clipboard API có thể bị chặn trên HTTP LAN; vẫn đã lưu file PNG thành công
        }
      }

      notify(
        copiedToClipboard
          ? `Đã chụp màn hình bảng lịch trực (đã sao chép vào clipboard & lưu tại ${savedPath || `Downloads/${filename}`})`
          : `Đã chụp & lưu ảnh bảng lịch trực: ${savedPath || filename}`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || 'Lỗi khi chụp màn hình bảng lịch trực', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const openCellEditor = (dayIdx: number, shift: ShiftKey, slot: SlotKey) => {
    if (!isAdmin) return;
    const currentEntries = (days[dayIdx]?.[shift] as any)?.[slot] || [];
    setDraftEntries(currentEntries.map((e: DutyEntry) => ({ ...e })));
    setCustomStaffName('');
    setEditingCell({ dayIdx, shift, slot });
  };

  const getOtherSlotsStaffNames = useCallback(
    (cell: { dayIdx: number; shift: ShiftKey; slot: SlotKey } | null): Set<string> => {
      if (!cell) return new Set();
      const dayObj = days[cell.dayIdx];
      if (!dayObj) return new Set();
      const slots: SlotKey[] =
        cell.shift === 'day'
          ? ['bao_cao_ngay', 'truc_dien_thoai', 'truc_camera']
          : ['truc_dien_thoai', 'truc_camera'];
      const names = new Set<string>();
      for (const sl of slots) {
        if (sl === cell.slot) continue;
        const entries: DutyEntry[] = (dayObj[cell.shift] as any)?.[sl] || [];
        for (const e of entries) {
          if (e.name) names.add(e.name);
        }
      }
      return names;
    },
    [days]
  );

  const toggleStaffInDraft = (name: string) => {
    if (!editingCell) return;
    const limit = SLOT_LIMIT[editingCell.slot];
    const exists = draftEntries.some((e) => e.name === name);
    if (exists) {
      setDraftEntries(draftEntries.filter((e) => e.name !== name));
      return;
    }
    const otherNames = getOtherSlotsStaffNames(editingCell);
    if (otherNames.has(name)) {
      notify(`'${name}' đã được xếp ở vị trí khác trong cùng ca này.`, 'warning');
      return;
    }
    if (limit === 1) {
      setDraftEntries([{ name, swapped_with: '' }]);
    } else {
      if (draftEntries.length >= limit) {
        notify(`Vị trí này chỉ xếp tối đa ${limit} người.`, 'warning');
        return;
      }
      setDraftEntries([...draftEntries, { name, swapped_with: '' }]);
    }
  };

  const addCustomStaffToDraft = () => {
    const clean = customStaffName.trim();
    if (!clean || !editingCell) return;
    toggleStaffInDraft(clean);
    setCustomStaffName('');
  };

  const updateSwappedWith = (idx: number, swappedWith: string) => {
    setDraftEntries((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, swapped_with: swappedWith } : item))
    );
  };

  const applyCellEdit = () => {
    if (!editingCell) return;
    const { dayIdx, shift, slot } = editingCell;
    setDays((prev) => {
      const next = [...prev];
      const targetDay = { ...next[dayIdx] };
      (targetDay[shift] as any) = {
        ...targetDay[shift],
        [slot]: draftEntries,
      };
      next[dayIdx] = targetDay;

      // Cập nhật nhanh resting_staff cho ngày kế tiếp nếu vừa sửa ca đêm
      if (shift === 'night' && dayIdx + 1 < next.length) {
        const nightNames = [
          ...targetDay.night.truc_dien_thoai,
          ...targetDay.night.truc_camera,
        ].map((e) => e.name);
        next[dayIdx + 1] = {
          ...next[dayIdx + 1],
          resting_staff: Array.from(new Set(nightNames)),
        };
      }
      return next;
    });
    setHasUnsavedChanges(true);
    setEditingCell(null);
  };

  const loadModalGroupData = useCallback(async (gid: number) => {
    try {
      const weekEnd = addDaysIso(weekStart, 6);
      const [sRes, lRes] = await Promise.all([
        api.getDutyStaff(gid),
        api.getDutyLeaves(weekStart, weekEnd, gid),
      ]);
      setModalStaffList(Array.isArray(sRes) ? sRes : []);
      setModalLeaves(Array.isArray(lRes) ? lRes : []);
    } catch (err: any) {
      notify(err?.message || 'Không thể tải danh sách nhân sự nhóm', 'error');
    }
  }, [weekStart]);

  const openStaffModal = () => {
    const defaultGid = groups[0]?.id || 1;
    setModalGroupId(defaultGid);
    setStaffForm({
      id: 0,
      name: '',
      full_name: '',
      role_title: '',
      phone: '',
      can_truc_ban: true,
      can_truc_he_thong: true,
      can_bao_cao: true,
    });
    setLeaveForm({ staff_id: 0, leave_date: '', reason: '' });
    setShowStaffModal(true);
    loadModalGroupData(defaultGid);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffForm.name.trim()) return;
    try {
      const isEditing = staffForm.id > 0;
      await api.upsertDutyStaff({
        ...staffForm,
        group_id: modalGroupId,
      });
      notify(isEditing ? 'Đã cập nhật thông tin nhân sự!' : 'Đã thêm nhân sự mới!', 'success');
      setStaffForm({
        id: 0,
        name: '',
        full_name: '',
        role_title: '',
        phone: '',
        can_truc_ban: true,
        can_truc_he_thong: true,
        can_bao_cao: true,
      });
      await loadModalGroupData(modalGroupId);
      loadWeekData();
    } catch (err: any) {
      notify(err?.message || 'Lỗi lưu nhân sự', 'error');
    }
  };

  const handleDeleteStaff = async (id: number) => {
    try {
      await api.deleteDutyStaff(id);
      notify('Đã xóa nhân sự khỏi nhóm trực', 'info');
      await loadModalGroupData(modalGroupId);
      loadWeekData();
    } catch (err: any) {
      notify(err?.message || 'Lỗi xóa nhân sự', 'error');
    }
  };

  const handleAddLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveForm.staff_id || !leaveForm.leave_date) {
      notify('Vui lòng chọn nhân sự và ngày nghỉ', 'warning');
      return;
    }
    try {
      await api.addDutyLeave(leaveForm.staff_id, leaveForm.leave_date, leaveForm.reason);
      notify('Đã thêm lịch nghỉ/bận', 'success');
      setLeaveForm({ staff_id: 0, leave_date: '', reason: '' });
      await loadModalGroupData(modalGroupId);
      loadWeekData();
    } catch (err: any) {
      notify(err?.message || 'Lỗi thêm lịch nghỉ', 'error');
    }
  };

  const handleDeleteLeave = async (leaveId: number) => {
    try {
      await api.deleteDutyLeave(leaveId);
      await loadModalGroupData(modalGroupId);
      loadWeekData();
    } catch (err: any) {
      notify(err?.message || 'Lỗi xóa lịch nghỉ', 'error');
    }
  };

  const fetchStats = async (start: string, end: string) => {
    try {
      const res = await api.getDutyStats(selectedGroupId, start, end);
      setDutyStats(Array.isArray(res) ? res : []);
    } catch (err: any) {
      notify(err?.message || 'Không thể tải thống kê', 'error');
    }
  };

  const openStatsModal = async () => {
    const start = weekStart;
    const end = addDaysIso(weekStart, 6);
    setStatsRange({ start, end });
    setShowStatsModal(true);
    await fetchStats(start, end);
  };

  const setStatsPreset = async (mode: 'week' | 'month') => {
    let start = weekStart;
    let end = addDaysIso(weekStart, 6);
    if (mode === 'month') {
      const [y, m] = weekStart.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      start = `${y}-${String(m).padStart(2, '0')}-01`;
      end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }
    setStatsRange({ start, end });
    await fetchStats(start, end);
  };

  const activeGroupName = useMemo(
    () => groups.find((g) => g.id === selectedGroupId)?.name || 'NHÓM 1',
    [groups, selectedGroupId]
  );

  const isMatchedHighlight = (entries: DutyEntry[]) => {
    const q = highlightQuery.trim().toLowerCase();
    if (!q) return false;
    return entries.some(
      (e) => e.name.toLowerCase().includes(q) || (e.swapped_with || '').toLowerCase().includes(q)
    );
  };

  const renderSlotCell = (dayIdx: number, day: DutyDay, shift: ShiftKey, slot: SlotKey, bold = false) => {
    const entries: DutyEntry[] = (day[shift] as any)?.[slot] || [];
    const matched = isMatchedHighlight(entries);
    const cellHasWarning = warnings.some((w) => w.date === day.date && entries.some((e) => w.message.includes(`'${e.name}'`)));

    return (
      <td
        onClick={() => openCellEditor(dayIdx, shift, slot)}
        className={`border border-slate-300 dark:border-slate-700 px-2.5 py-2.5 text-center align-middle transition-colors ${
          isAdmin ? 'cursor-pointer hover:bg-teal-50/70 dark:hover:bg-teal-950/30' : ''
        } ${matched ? 'ring-2 ring-inset ring-amber-400 bg-amber-50/80 dark:bg-amber-950/40' : ''} ${
          cellHasWarning ? 'bg-rose-50/80 dark:bg-rose-950/40' : ''
        }`}
      >
        {entries.length > 0 ? (
          <div className="flex flex-wrap items-center justify-center gap-1">
            {entries.map((entry, idx) => (
              <span
                key={`${entry.name}-${idx}`}
                className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs ${
                  bold || entry.swapped_with
                    ? 'font-bold text-slate-900 dark:text-white'
                    : 'font-medium text-slate-700 dark:text-slate-200'
                } ${
                  entry.swapped_with
                    ? 'bg-amber-100/80 dark:bg-amber-900/40 border border-amber-300/70'
                    : ''
                }`}
              >
                {formatEntry(entry)}
                {idx < entries.length - 1 ? ',' : ''}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[11px] text-slate-300 dark:text-slate-600 select-none">
            {isAdmin && !capturing ? '+ Chọn' : '—'}
          </span>
        )}
      </td>
    );
  };

  return (
    <StaggeredPage className="space-y-5">
      {/* Header & Controls */}
      <StaggeredItem className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60">
              Phân Hệ Điều Hành
            </span>
            {isAdmin ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                <Shield className="w-3 h-3" /> Máy Chủ / Admin (Toàn quyền)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                <Eye className="w-3 h-3" /> Mạng LAN (Chỉ xem)
              </span>
            )}
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white mt-1 tracking-tight flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-teal-600" />
            Lịch Trực Tuần (Chung 4 Nhóm)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ca Ngày (07h00–19h00) &amp; Ca Đêm (19h00–07h00 hôm sau) • Tự động kiểm tra nghỉ bù sau ca đêm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={openStaffModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
              >
                <Users className="w-4 h-4 text-indigo-500" />
                Nhân sự &amp; Nghỉ phép ({staffList.length})
              </button>
              <button
                type="button"
                onClick={handleCopyPreviousWeek}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
              >
                <Copy className="w-4 h-4 text-slate-500" />
                Chép tuần trước
              </button>
              <button
                type="button"
                onClick={handleSaveWeek}
                disabled={saving}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition shadow-xs ${
                  hasUnsavedChanges
                    ? 'bg-teal-600 hover:bg-teal-700 animate-pulse'
                    : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                <Save className="w-4 h-4" />
                {saving ? 'Đang lưu...' : hasUnsavedChanges ? 'Lưu Thay Đổi*' : 'Lưu Lịch'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openStatsModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition"
          >
            <BarChart3 className="w-4 h-4 text-sky-500" />
            Thống kê
          </button>
          <button
            type="button"
            onClick={handleCaptureScreenshot}
            disabled={capturing || loading || days.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50 transition"
            title="Chụp nhanh ảnh bảng phân công lịch trực tuần"
          >
            <Camera className="w-4 h-4 text-teal-600" />
            {capturing ? 'Đang chụp...' : 'Chụp màn hình'}
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition shadow-xs"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Xuất Excel
          </button>
        </div>
      </StaggeredItem>

      {/* Toolbar: Unified Label, Week Nav, Highlight Search */}
      <StaggeredItem className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
            Áp dụng Nhóm 1
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWeekStart(addDaysIso(weekStart, -7))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Tuần trước"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(getMondayIso(new Date()))}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800"
          >
            Tuần này • {displayRange}
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(addDaysIso(weekStart, 7))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Tuần sau"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="relative min-w-[210px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={highlightQuery}
            onChange={(e) => setHighlightQuery(e.target.value)}
            placeholder="Tìm / đánh dấu tên cán bộ..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      </StaggeredItem>

      {/* Conflict Warnings */}
      {warnings.length > 0 && (
        <StaggeredItem className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4" />
            Phát hiện {warnings.length} cảnh báo ràng buộc lịch trực:
          </div>
          <ul className="list-disc list-inside text-xs text-rose-600 dark:text-rose-300 space-y-0.5">
            {warnings.slice(0, 5).map((w, idx) => (
              <li key={idx}>{w.message}</li>
            ))}
          </ul>
        </StaggeredItem>
      )}

      {/* Main Weekly Schedule Table */}
      <StaggeredItem className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div ref={scheduleCaptureRef} className="bg-white dark:bg-slate-900">
          {capturing && (
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-800/60">
              <div>
                <div className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
                  BẢNG PHÂN CÔNG LỊCH TRỰC TUẦN
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {displayRange || weekStart} • Áp dụng Nhóm 1
                </div>
              </div>
              <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                Ca Ngày (07h00–19h00) &amp; Ca Đêm (19h00–07h00)
              </span>
            </div>
          )}
          <div className={capturing ? 'overflow-visible' : 'overflow-x-auto'}>
            <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-100 font-bold">
                <th rowSpan={2} className="border border-slate-300 dark:border-slate-700 px-3 py-2.5 w-14 text-center">
                  THỨ
                </th>
                <th rowSpan={2} className="border border-slate-300 dark:border-slate-700 px-3 py-2.5 w-28 text-center">
                  NGÀY
                </th>
                <th colSpan={3} className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center bg-amber-50/70 dark:bg-amber-950/30">
                  <span className="inline-flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-500" /> NGÀY (07h00 – 19h00)
                  </span>
                </th>
                <th colSpan={2} className="border border-slate-300 dark:border-slate-700 px-3 py-2 text-center bg-indigo-50/70 dark:bg-indigo-950/30">
                  <span className="inline-flex items-center gap-1.5">
                    <Moon className="w-3.5 h-3.5 text-indigo-500" /> ĐÊM (19h00 – 07h00)
                  </span>
                </th>
              </tr>
              <tr className="bg-slate-50 dark:bg-slate-800/60 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 min-w-[140px]">BÁO CÁO NGÀY</th>
                <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 min-w-[130px]">TRỰC ĐIỆN THOẠI</th>
                <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 min-w-[200px]">TRỰC CAMERA</th>
                <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 min-w-[130px]">TRỰC ĐIỆN THOẠI</th>
                <th className="border border-slate-300 dark:border-slate-700 px-2.5 py-2 min-w-[200px]">TRỰC CAMERA</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day, dayIdx) => (
                <tr
                  key={day.date}
                  className={
                    day.is_weekend
                      ? 'bg-[#92D050]/35 dark:bg-emerald-950/40'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                  }
                >
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2.5 text-center font-bold text-slate-900 dark:text-white">
                    {day.thu}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-2.5 text-center font-mono text-slate-700 dark:text-slate-300">
                    <div>{day.display_date}</div>
                    {day.resting_staff.length > 0 && (
                      <div
                        className="text-[10px] text-amber-600 dark:text-amber-400 truncate max-w-[110px] mx-auto"
                        title={`Nghỉ bù sau ca đêm: ${day.resting_staff.join(', ')}`}
                      >
                        Nghỉ bù: {day.resting_staff.length}
                      </div>
                    )}
                  </td>
                  {renderSlotCell(dayIdx, day, 'day', 'bao_cao_ngay')}
                  {renderSlotCell(dayIdx, day, 'day', 'truc_dien_thoai', true)}
                  {renderSlotCell(dayIdx, day, 'day', 'truc_camera')}
                  {renderSlotCell(dayIdx, day, 'night', 'truc_dien_thoai', true)}
                  {renderSlotCell(dayIdx, day, 'night', 'truc_camera')}
                </tr>
              ))}
              {days.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    {loading ? 'Đang tải lịch trực...' : 'Chưa có dữ liệu tuần này.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      </StaggeredItem>

      {/* Cell Editor Modal (Admin only) */}
      <Modal
        isOpen={Boolean(editingCell)}
        onClose={() => setEditingCell(null)}
        title={
          editingCell
            ? `${days[editingCell.dayIdx]?.display_date} • ${SLOT_TITLE[`${editingCell.shift}.${editingCell.slot}`]}`
            : ''
        }
        maxWidth="max-w-lg"
      >
        {editingCell && (
          <div className="space-y-4 text-xs">
            {/* Resting & Leave notice */}
            {(days[editingCell.dayIdx]?.resting_staff.length > 0 ||
              days[editingCell.dayIdx]?.leave_staff.length > 0) && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-1 text-[11px]">
                {days[editingCell.dayIdx]?.resting_staff.length > 0 && (
                  <div className="text-amber-700 dark:text-amber-300">
                    <b>Đang nghỉ bù (trực đêm hôm trước):</b>{' '}
                    {days[editingCell.dayIdx].resting_staff.join(', ')}
                  </div>
                )}
                {days[editingCell.dayIdx]?.leave_staff.length > 0 && (
                  <div className="text-rose-600 dark:text-rose-300">
                    <b>Đang nghỉ phép / bận:</b> {days[editingCell.dayIdx].leave_staff.join(', ')}
                  </div>
                )}
              </div>
            )}

            {/* Quick pick from staffList (ẩn nhân sự đã chọn và nhân sự đã xếp ở các vị trí khác trong cùng ca) */}
            {(() => {
              const otherSlotNames = getOtherSlotsStaffNames(editingCell);
              const availableStaff = staffList.filter(
                (s) =>
                  !draftEntries.some((e) => e.name === s.name) &&
                  !otherSlotNames.has(s.name)
              );

              const groupedAvailable = new Map<string, DutyStaff[]>();
              for (const s of availableStaff) {
                const gName = s.group_name || `NHÓM ${s.group_id}`;
                if (!groupedAvailable.has(gName)) groupedAvailable.set(gName, []);
                groupedAvailable.get(gName)!.push(s);
              }

              return (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Chọn nhanh nhân sự từ 4 nhóm (Tối đa {SLOT_LIMIT[editingCell.slot]}):
                  </label>
                  <div className="space-y-2 max-h-48 overflow-y-auto p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    {Array.from(groupedAvailable.entries()).map(([gName, members]) => (
                      <div key={gName} className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {gName}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {members.map((s) => {
                            const isResting = days[editingCell.dayIdx]?.resting_staff.includes(s.name);
                            const isLeave = days[editingCell.dayIdx]?.leave_staff.includes(s.name);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => toggleStaffInDraft(s.name)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border transition ${
                                  isResting || isLeave
                                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 border-rose-200 dark:border-rose-800'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-400'
                                }`}
                                title={
                                  isResting
                                    ? 'Đang nghỉ bù sau ca đêm'
                                    : isLeave
                                    ? 'Đang nghỉ phép/bận'
                                    : s.full_name || s.name
                                }
                              >
                                {s.name}
                                {isResting && <span className="text-[9px] opacity-80">(Nghỉ bù)</span>}
                                {isLeave && <span className="text-[9px] opacity-80">(Nghỉ)</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    {staffList.length > 0 && availableStaff.length === 0 && (
                      <span className="text-slate-400">
                        Không còn nhân sự khả dụng (đã chọn hoặc đang trực ở vị trí khác trong ca này).
                      </span>
                    )}
                    {staffList.length === 0 && (
                      <span className="text-slate-400">
                        Chưa có danh sách nhân sự. Hãy thêm ở nút &quot;Nhân sự &amp; Nghỉ phép&quot; hoặc nhập tay bên dưới.
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Manual input */}
            <div className="flex gap-2">
              <input
                type="text"
                value={customStaffName}
                onChange={(e) => setCustomStaffName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustomStaffToDraft())}
                placeholder="Hoặc nhập tên trực tiếp..."
                className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={addCustomStaffToDraft}
                className="px-3 py-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white font-semibold"
              >
                Thêm
              </button>
            </div>

            {/* Selected list & Swap support */}
            {draftEntries.length > 0 && (
              <div className="space-y-2">
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Danh sách đã chọn &amp; Ghi chú đổi ca (nếu có):
                </label>
                {draftEntries.map((entry, idx) => (
                  <div
                    key={`${entry.name}-${idx}`}
                    className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  >
                    <span className="font-bold text-slate-800 dark:text-white min-w-[90px]">{entry.name}</span>
                    <ArrowLeftRight className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                    <input
                      type="text"
                      value={entry.swapped_with}
                      onChange={(e) => updateSwappedWith(idx, e.target.value)}
                      placeholder="Đổi với ai? (để trống nếu không đổi)"
                      className="flex-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => setDraftEntries(draftEntries.filter((_, i) => i !== idx))}
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDraftEntries([])}
                className="px-3 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold"
              >
                Xóa trắng ô
              </button>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={applyCellEdit}
                className="px-4 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold"
              >
                Áp dụng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Staff & Leave Modal */}
      <Modal
        isOpen={showStaffModal}
        onClose={() => setShowStaffModal(false)}
        title="Quản Lý Nhân Sự & Ngày Nghỉ Theo Nhóm"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          {/* Group selector inside modal */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60">
            <div className="flex items-center gap-2">
              <span className="font-bold text-indigo-800 dark:text-indigo-200">Đang quản lý:</span>
              <select
                value={modalGroupId}
                onChange={(e) => {
                  const gid = Number(e.target.value);
                  setModalGroupId(gid);
                  setStaffForm({
                    id: 0,
                    name: '',
                    full_name: '',
                    role_title: '',
                    phone: '',
                    can_truc_ban: true,
                    can_truc_he_thong: true,
                    can_bao_cao: true,
                  });
                  setLeaveForm({ staff_id: 0, leave_date: '', reason: '' });
                  loadModalGroupData(gid);
                }}
                className="px-3 py-1.5 rounded-lg font-bold bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-slate-800 dark:text-slate-100"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <span className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold">
              Hiện có {modalStaffList.length} nhân sự trong nhóm
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Left: Staff */}
            <div className="space-y-3">
              <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-indigo-500" /> Danh sách nhân sự trực
              </h4>
              <form onSubmit={handleSaveStaff} className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={staffForm.name}
                    onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                    placeholder="Tên hiển thị (VD: Hồ Hải)"
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <input
                    type="text"
                    value={staffForm.phone}
                    onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                    placeholder="Số điện thoại"
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div className="flex flex-wrap gap-3 pt-1">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={staffForm.can_truc_ban}
                      onChange={(e) => setStaffForm({ ...staffForm, can_truc_ban: e.target.checked })}
                    />
                    Trực điện thoại
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={staffForm.can_truc_he_thong}
                      onChange={(e) => setStaffForm({ ...staffForm, can_truc_he_thong: e.target.checked })}
                    />
                    Trực camera
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={staffForm.can_bao_cao}
                      onChange={(e) => setStaffForm({ ...staffForm, can_bao_cao: e.target.checked })}
                    />
                    Báo cáo ngày
                  </label>
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                  >
                    {staffForm.id ? 'Lưu cập nhật' : '+ Thêm nhân sự'}
                  </button>
                  {staffForm.id > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setStaffForm({
                          id: 0,
                          name: '',
                          full_name: '',
                          role_title: '',
                          phone: '',
                          can_truc_ban: true,
                          can_truc_he_thong: true,
                          can_bao_cao: true,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 font-semibold"
                    >
                      Hủy sửa
                    </button>
                  )}
                </div>
              </form>

              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {modalStaffList.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between p-2 rounded-xl border bg-white dark:bg-slate-900 ${
                      staffForm.id === s.id
                        ? 'border-indigo-500 ring-1 ring-indigo-400'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-white">{s.name}</span>
                      {s.phone && <span className="ml-2 text-slate-400">{s.phone}</span>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setStaffForm({
                            id: s.id,
                            name: s.name,
                            full_name: s.full_name || '',
                            role_title: s.role_title || '',
                            phone: s.phone || '',
                            can_truc_ban: Boolean(s.can_truc_ban),
                            can_truc_he_thong: Boolean(s.can_truc_he_thong),
                            can_bao_cao: Boolean(s.can_bao_cao),
                          })
                        }
                        className="p-1 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded"
                        title="Sửa tên / thông tin"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteStaff(s.id)}
                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                        title="Xóa nhân sự"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {modalStaffList.length === 0 && (
                  <div className="text-center py-4 text-slate-400">Nhóm này chưa có nhân sự nào.</div>
                )}
              </div>
            </div>

            {/* Right: Leaves */}
            <div className="space-y-3">
              <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <CalendarOff className="w-4 h-4 text-rose-500" /> Đăng ký ngày nghỉ / công tác trong tuần
              </h4>
              <form onSubmit={handleAddLeave} className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <select
                  value={leaveForm.staff_id}
                  onChange={(e) => setLeaveForm({ ...leaveForm, staff_id: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  <option value={0}>-- Chọn nhân sự --</option>
                  {modalStaffList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={leaveForm.leave_date}
                    onChange={(e) => setLeaveForm({ ...leaveForm, leave_date: e.target.value })}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <input
                    type="text"
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                    placeholder="Lý do (VD: Nghỉ phép)"
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                >
                  + Đánh dấu ngày nghỉ
                </button>
              </form>

              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {modalLeaves.map((lv) => (
                  <div
                    key={lv.id}
                    className="flex items-center justify-between p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <div>
                      <span className="font-bold text-slate-800 dark:text-white">{lv.staff_name}</span>
                      <span className="ml-2 font-mono text-rose-600">{lv.leave_date}</span>
                      {lv.reason && <span className="ml-2 text-slate-400">({lv.reason})</span>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteLeave(lv.id)}
                      className="p-1 text-slate-400 hover:text-rose-500 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {modalLeaves.length === 0 && (
                  <div className="text-center py-4 text-slate-400">Không có lịch nghỉ nào trong tuần này.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* Stats Modal */}
      <Modal
        isOpen={showStatsModal}
        onClose={() => setShowStatsModal(false)}
        title="Thống Kê Số Ngày & Công Trực (Chung 4 Nhóm)"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStatsPreset('week')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold hover:border-teal-400"
              >
                Tuần đang xem
              </button>
              <button
                type="button"
                onClick={() => setStatsPreset('month')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold hover:border-teal-400"
              >
                Cả tháng
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={statsRange.start}
                onChange={(e) => setStatsRange((prev) => ({ ...prev, start: e.target.value }))}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <span className="text-slate-400">&rarr;</span>
              <input
                type="date"
                value={statsRange.end}
                onChange={(e) => setStatsRange((prev) => ({ ...prev, end: e.target.value }))}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={() => fetchStats(statsRange.start, statsRange.end)}
                className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold"
              >
                Xem
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">
                  <th className="border border-slate-200 dark:border-slate-700 px-3 py-2 text-left">Cán bộ</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center bg-teal-50/70 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300">
                    Số ngày trực
                  </th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Tổng ca</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Ca Ngày</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Ca Đêm</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">T7 / CN</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Trực ĐT</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Camera</th>
                  <th className="border border-slate-200 dark:border-slate-700 px-2 py-2 text-center">Báo cáo</th>
                </tr>
              </thead>
              <tbody>
                {dutyStats.map((st) => (
                  <tr key={st.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-bold">{st.name}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center font-black text-teal-600 dark:text-teal-400 bg-teal-50/30 dark:bg-teal-950/20">
                      {st.duty_days ?? 0}
                    </td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center font-semibold">{st.total_shifts}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.day_shifts}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.night_shifts}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.weekend_shifts}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.truc_ban_count}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.camera_count}</td>
                    <td className="border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-center">{st.bao_cao_count}</td>
                  </tr>
                ))}
                {dutyStats.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-slate-400">
                      Chưa có số liệu công trực trong khoảng thời gian này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </StaggeredPage>
  );
};

export default DutySchedulePage;
