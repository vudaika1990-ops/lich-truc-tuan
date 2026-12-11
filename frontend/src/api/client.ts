import { exportWeekExcel, WeekScheduleExportData } from '../utils/exportExcel';

const GAS_URL_STORAGE_KEY = 'lich_truc_gas_url';
const TOKEN_STORAGE_KEY = 'lich_truc_admin_token';

// Hỗ trợ truyền ?gas_url=... qua URL để tự động cấu hình cho người dùng mới
(function captureGasUrlFromQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlParam = params.get('gas_url');
    if (urlParam && urlParam.startsWith('https://script.google.com/')) {
      localStorage.setItem(GAS_URL_STORAGE_KEY, urlParam.trim());
    }
  } catch {
    // ignore
  }
})();

export function getGasUrl(): string {
  try {
    const stored = localStorage.getItem(GAS_URL_STORAGE_KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // ignore
  }
  return String(import.meta.env.VITE_GAS_WEBAPP_URL || '').trim();
}

export function setGasUrl(url: string): void {
  try {
    const clean = url.trim();
    if (clean) {
      localStorage.setItem(GAS_URL_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(GAS_URL_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function getStoredToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token: string): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export async function callApi<T = any>(method: string, ...args: any[]): Promise<T> {
  while (args.length > 0 && args[args.length - 1] === undefined) {
    args.pop();
  }

  const gasUrl = getGasUrl();
  if (!gasUrl) {
    throw new Error('GAS_URL_MISSING');
  }

  let response: Response;
  try {
    // Dùng text/plain để tránh CORS preflight OPTIONS (Google Apps Script không hỗ trợ OPTIONS)
    response = await fetch(gasUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        method,
        args,
        token: getStoredToken(),
      }),
      redirect: 'follow',
    });
  } catch (netErr: any) {
    throw new Error(
      netErr?.message === 'Failed to fetch' || netErr?.message === 'Load failed'
        ? 'Không thể kết nối đến Google Apps Script Web App. Vui lòng kiểm tra lại URL triển khai và quyền truy cập (Anyone).'
        : netErr?.message || 'Lỗi kết nối máy chủ Google Apps Script'
    );
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: Không thể gọi Google Apps Script`);
  }

  const data = await response.json().catch(() => {
    throw new Error('Phản hồi từ Google Apps Script không phải JSON hợp lệ. Kiểm tra quyền triển khai Web App (Anyone).');
  });

  if (data && data.error) {
    throw new Error(data.error);
  }

  return data.result as T;
}

export const api = {
  getClientRole: () => callApi<{ is_admin: boolean; role: string; pin_required?: boolean }>('get_client_role'),
  verifyAdminPin: (pin: string) => callApi<{ ok: boolean; is_admin: boolean; token: string }>('verify_admin_pin', pin),
  setAdminPin: (newPin: string) => callApi<{ ok: boolean; pin_required: boolean; token?: string }>('set_admin_pin', newPin),
  initDatabase: () => callApi<{ ok: boolean }>('init_database'),

  getDutyGroups: () => callApi<any[]>('get_duty_groups'),
  createDutyGroup: (name: string, description = '') => callApi('create_duty_group', name, description),
  updateDutyGroup: (groupId: number, name: string, description = '') => callApi('update_duty_group', groupId, name, description),

  getDutyStaff: (groupId?: number, includeInactive = false) => callApi<any[]>('get_duty_staff', groupId, includeInactive),
  upsertDutyStaff: (data: Record<string, any>) => callApi('upsert_duty_staff', data),
  deleteDutyStaff: (staffId: number) => callApi('delete_duty_staff', staffId),

  getDutyLeaves: (startDate: string, endDate: string, groupId?: number) => callApi<any[]>('get_duty_leaves', startDate, endDate, groupId),
  addDutyLeave: (staffId: number, leaveDate: string, reason = '') => callApi('add_duty_leave', staffId, leaveDate, reason),
  deleteDutyLeave: (leaveId: number) => callApi('delete_duty_leave', leaveId),

  getDutyWeek: (groupId = 1, weekStartDate?: string) => callApi<any>('get_duty_week', groupId, weekStartDate),
  saveDutyWeek: (groupId: number, daysData: any[], strict = false) => callApi<any>('save_duty_week', groupId, daysData, strict),
  copyPreviousDutyWeek: (groupId = 1, weekStartDate?: string) => callApi<any>('copy_previous_duty_week', groupId, weekStartDate),
  autoAssignDutyWeek: (groupId = 1, weekStartDate?: string) => callApi<any>('auto_assign_duty_week', groupId, weekStartDate),

  getTodayDuty: (groupId?: number, targetDate?: string) => callApi<any>('get_today_duty', groupId, targetDate),
  getDutyStats: (groupId = 1, startDate?: string, endDate?: string) => callApi<any[]>('get_duty_stats', groupId, startDate, endDate),

  exportDutyExcel: async (groupId = 1, weekStartDate?: string, preloadedSchedule?: WeekScheduleExportData) => {
    const schedule = preloadedSchedule || (await callApi<WeekScheduleExportData>('get_duty_week', groupId, weekStartDate));
    const filename = await exportWeekExcel(schedule);
    return { ok: true, filename };
  },

  saveDutyScreenshot: async (_filename: string, _base64Data: string) => {
    // Trên web tĩnh Cloudflare Pages, trình duyệt tự tải xuống file PNG
    return { saved_to: '' };
  },
};
