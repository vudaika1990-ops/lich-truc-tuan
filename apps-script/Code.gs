/**
 * Google Apps Script Backend - Phân Công Lịch Trực Tuần
 * Cơ sở dữ liệu: Google Sheets (tự động khởi tạo 4 sheet: duty_groups, duty_staff, duty_leaves, duty_shifts).
 * Triển khai: Web App (Execute as: Me, Who has access: Anyone).
 */

var TZ = 'Asia/Ho_Chi_Minh';
var SHIFT_TYPES = ['day', 'night'];
var SLOT_LIMITS = {
  'day.bao_cao_ngay': 1,
  'day.truc_dien_thoai': 1,
  'day.truc_camera': 4,
  'night.truc_dien_thoai': 1,
  'night.truc_camera': 4
};
var SLOT_LABELS = {
  'day.bao_cao_ngay': 'Ca Ngày - Báo cáo ngày',
  'day.truc_dien_thoai': 'Ca Ngày - Trực điện thoại',
  'day.truc_camera': 'Ca Ngày - Trực camera',
  'night.truc_dien_thoai': 'Ca Đêm - Trực điện thoại',
  'night.truc_camera': 'Ca Đêm - Trực camera'
};
var DAY_OF_WEEK_LABELS = ['2', '3', '4', '5', '6', '7', 'CN'];

var WRITE_METHODS = {
  'create_duty_group': true,
  'update_duty_group': true,
  'upsert_duty_staff': true,
  'delete_duty_staff': true,
  'add_duty_leave': true,
  'delete_duty_leave': true,
  'save_duty_week': true,
  'auto_assign_duty_week': true,
  'set_admin_pin': true
};

// ============================================================================
// HTTP Entry Points (CORS-safe via text/plain POST or GET)
// ============================================================================

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var method = params.method || 'health';
    if (method === 'health') {
      return _jsonResponse({
        ok: true,
        service: 'Lich Truc Tuan - Google Apps Script API',
        timestamp: _nowStr()
      });
    }
    var args = params.args ? JSON.parse(params.args) : [];
    var token = params.token || '';
    return _dispatch(method, args, token);
  } catch (err) {
    return _errorResponse(err);
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    var method = String(payload.method || '').trim();
    var args = Array.isArray(payload.args) ? payload.args : [];
    var token = String(payload.token || '');
    return _dispatch(method, args, token);
  } catch (err) {
    return _errorResponse(err);
  }
}

function _jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify({ result: data }))
    .setMimeType(ContentService.MimeType.JSON);
}

function _errorResponse(err) {
  var msg = (err && err.message) ? err.message : String(err);
  return ContentService
    .createTextOutput(JSON.stringify({ error: msg }))
    .setMimeType(ContentService.MimeType.JSON);
}

function _dispatch(method, args, token) {
  if (WRITE_METHODS[method] && !_isAdminToken(token)) {
    throw new Error('Yêu cầu mã PIN quản trị để thực hiện thao tác này.');
  }

  var lock = LockService.getScriptLock();
  if (WRITE_METHODS[method]) {
    lock.waitLock(15000);
  }

  try {
    switch (method) {
      case 'init_database':
        _ensureDatabase();
        return _jsonResponse({ ok: true });

      case 'get_client_role':
        return _jsonResponse(getClientRole(token));

      case 'verify_admin_pin':
        return _jsonResponse(verifyAdminPin(args[0]));

      case 'set_admin_pin':
        return _jsonResponse(setAdminPin(args[0]));

      case 'get_duty_groups':
        return _jsonResponse(getDutyGroups());

      case 'create_duty_group':
        return _jsonResponse({ id: createDutyGroup(args[0], args[1]) });

      case 'update_duty_group':
        return _jsonResponse({ ok: updateDutyGroup(args[0], args[1], args[2]) });

      case 'get_duty_staff':
        return _jsonResponse(getDutyStaff(args[0], args[1]));

      case 'upsert_duty_staff':
        return _jsonResponse({ id: upsertDutyStaff(args[0]) });

      case 'delete_duty_staff':
        return _jsonResponse({ ok: deleteDutyStaff(args[0]) });

      case 'get_duty_leaves':
        return _jsonResponse(getDutyLeaves(args[0], args[1], args[2]));

      case 'add_duty_leave':
        return _jsonResponse({ id: addDutyLeave(args[0], args[1], args[2]) });

      case 'delete_duty_leave':
        return _jsonResponse({ ok: deleteDutyLeave(args[0]) });

      case 'get_duty_week':
        return _jsonResponse(getDutyWeek(args[0], args[1]));

      case 'save_duty_week':
        return _jsonResponse(saveDutyWeek(args[0], args[1], args[2]));

      case 'copy_previous_duty_week':
        return _jsonResponse(copyPreviousDutyWeek(args[0], args[1]));

      case 'auto_assign_duty_week':
        return _jsonResponse(autoAssignDutyWeek(args[0], args[1]));

      case 'get_today_duty':
        return _jsonResponse(getTodayDuty(args[0], args[1]));

      case 'get_duty_stats':
        return _jsonResponse(getDutyStats(args[0], args[1], args[2]));

      default:
        throw new Error('Phương thức API không được hỗ trợ: ' + method);
    }
  } finally {
    if (WRITE_METHODS[method]) {
      lock.releaseLock();
    }
  }
}

// ============================================================================
// Admin PIN / Role Management
// ============================================================================

function _getAdminPin() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PIN') || '').trim();
}

function _isAdminToken(token) {
  var pin = _getAdminPin();
  if (!pin) return true; // Nếu chưa đặt PIN, mặc định cho phép quản trị
  return String(token || '').trim() === pin;
}

function getClientRole(token) {
  var pin = _getAdminPin();
  var isAdmin = _isAdminToken(token);
  return {
    is_admin: isAdmin,
    role: isAdmin ? 'admin' : 'viewer',
    pin_required: Boolean(pin)
  };
}

function verifyAdminPin(pinInput) {
  var pin = _getAdminPin();
  if (!pin) {
    return { ok: true, is_admin: true, token: '' };
  }
  var clean = String(pinInput || '').trim();
  if (clean === pin) {
    return { ok: true, is_admin: true, token: clean };
  }
  return { ok: false, is_admin: false, token: '' };
}

function setAdminPin(newPin) {
  var clean = String(newPin || '').trim();
  if (!clean) {
    PropertiesService.getScriptProperties().deleteProperty('ADMIN_PIN');
    return { ok: true, pin_required: false };
  }
  PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', clean);
  return { ok: true, pin_required: true, token: clean };
}

// ============================================================================
// Spreadsheet Database Initialization & Helpers
// ============================================================================

function _getSpreadsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;

  var props = PropertiesService.getScriptProperties();
  var ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (e) {
      // Fallback tạo mới nếu file bị xóa
    }
  }
  var created = SpreadsheetApp.create('CSDL Phân Công Lịch Trực Tuần');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function _ensureSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function _ensureDatabase() {
  var ss = _getSpreadsheet();
  var groupsSheet = _ensureSheet(ss, 'duty_groups', ['id', 'name', 'description', 'is_active', 'created_at']);
  _ensureSheet(ss, 'duty_staff', [
    'id', 'name', 'full_name', 'role_title', 'phone', 'group_id',
    'can_truc_ban', 'can_truc_he_thong', 'can_bao_cao', 'is_active', 'created_at'
  ]);
  _ensureSheet(ss, 'duty_leaves', ['id', 'staff_id', 'leave_date', 'reason', 'created_at']);
  _ensureSheet(ss, 'duty_shifts', ['id', 'group_id', 'duty_date', 'shift_type', 'slot_type', 'staff_entries_json', 'updated_at']);

  // Seed 4 nhóm mặc định nếu chưa có dữ liệu
  if (groupsSheet.getLastRow() <= 1) {
    var now = _nowStr();
    var rows = [];
    for (var i = 1; i <= 4; i++) {
      rows.push([i, 'NHÓM ' + i, 'Nhóm trực ' + i, 1, now]);
    }
    groupsSheet.getRange(2, 1, rows.length, 5).setValues(rows);
  }
  return ss;
}

function _readSheetObjects(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var list = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row[0] === '' && row[1] === '') continue;
    var obj = { _rowIndex: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      var key = String(headers[c]).trim();
      var val = row[c];
      if (val instanceof Date) {
        if (key === 'leave_date' || key === 'duty_date') {
          val = Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
        } else {
          val = Utilities.formatDate(val, TZ, 'yyyy-MM-dd HH:mm:ss');
        }
      }
      obj[key] = val;
    }
    list.push(obj);
  }
  return list;
}

function _nextId(sheet) {
  var rows = _readSheetObjects(sheet);
  var maxId = 0;
  for (var i = 0; i < rows.length; i++) {
    var id = Number(rows[i].id) || 0;
    if (id > maxId) maxId = id;
  }
  return maxId + 1;
}

// ============================================================================
// Date & Normalization Helpers
// ============================================================================

function _nowStr() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function _parseIsoDate(value) {
  var raw = String(value || '').trim();
  if (!raw) {
    var todayStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    return _parseIsoDate(todayStr);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    var p = raw.slice(0, 10).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
  }
  if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) {
    var p2 = raw.slice(0, 10).split('/');
    return new Date(Number(p2[2]), Number(p2[1]) - 1, Number(p2[0]), 12, 0, 0);
  }
  throw new Error('Định dạng ngày không hợp lệ: ' + value);
}

function _formatIso(d) {
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

function _formatDisplay(d) {
  return Utilities.formatDate(d, TZ, 'dd/MM/yyyy');
}

function _addDays(d, offset) {
  var copy = new Date(d.getTime());
  copy.setDate(copy.getDate() + offset);
  return copy;
}

function _getMondayOfWeek(targetDate) {
  var d = targetDate ? _parseIsoDate(targetDate) : _parseIsoDate('');
  var day = d.getDay(); // 0=CN, 1=T2..6=T7
  var diff = day === 0 ? -6 : (1 - day);
  return _addDays(d, diff);
}

function _isWeekend(d) {
  var day = d.getDay();
  return day === 0 || day === 6;
}

function _normalizeEntries(rawEntries) {
  if (!rawEntries) return [];
  var arr = rawEntries;
  if (typeof rawEntries === 'string') {
    try {
      var parsed = JSON.parse(rawEntries);
      arr = Array.isArray(parsed) ? parsed : [rawEntries];
    } catch (e) {
      arr = rawEntries.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    }
  }
  if (!Array.isArray(arr)) return [];

  var result = [];
  var seen = {};
  for (var i = 0; i < arr.length; i++) {
    var item = arr[i];
    var name = '';
    var swappedWith = '';
    if (item && typeof item === 'object') {
      name = String(item.name || '').trim();
      swappedWith = String(item.swapped_with || '').trim();
    } else {
      name = String(item || '').trim();
    }
    if (!name || seen[name]) continue;
    seen[name] = true;
    result.push({ name: name, swapped_with: swappedWith });
  }
  return result;
}

// ============================================================================
// CacheService Helpers (tối ưu tốc độ đọc Google Sheets)
// ============================================================================

function _getCachedJson(key) {
  try {
    var raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function _setCachedJson(key, value, ttlSec) {
  try {
    CacheService.getScriptCache().put(key, JSON.stringify(value), ttlSec || 300);
  } catch (e) {
    // ignore cache quota errors
  }
}

function _invalidateMasterCache() {
  try {
    CacheService.getScriptCache().removeAll(['duty_groups_active', 'duty_staff_all']);
  } catch (e) {
    // ignore
  }
}

// ============================================================================
// Groups (duty_groups)
// ============================================================================

function getDutyGroups() {
  var cached = _getCachedJson('duty_groups_active');
  if (cached) return cached;

  var ss = _ensureDatabase();
  var rows = _readSheetObjects(ss.getSheetByName('duty_groups'));
  var active = rows.filter(function (r) { return Number(r.is_active) === 1; });
  active.sort(function (a, b) { return Number(a.id) - Number(b.id); });
  var result = active.map(function (r) {
    return {
      id: Number(r.id),
      name: String(r.name || ''),
      description: String(r.description || ''),
      is_active: Number(r.is_active),
      created_at: String(r.created_at || '')
    };
  });
  _setCachedJson('duty_groups_active', result, 300);
  return result;
}

function createDutyGroup(name, description) {
  var cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Tên nhóm trực không được để trống.');
  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_groups');
  var id = _nextId(sheet);
  sheet.appendRow([id, cleanName, String(description || '').trim(), 1, _nowStr()]);
  _invalidateMasterCache();
  return id;
}

function updateDutyGroup(groupId, name, description) {
  var cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Tên nhóm trực không được để trống.');
  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_groups');
  var rows = _readSheetObjects(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i].id) === Number(groupId)) {
      sheet.getRange(rows[i]._rowIndex, 2, 1, 2).setValues([[cleanName, String(description || '').trim()]]);
      _invalidateMasterCache();
      return true;
    }
  }
  return false;
}

// ============================================================================
// Staff (duty_staff) & Leaves (duty_leaves)
// ============================================================================

function getDutyStaff(groupId, includeInactive) {
  var ss = _ensureDatabase();
  var staffRows = _readSheetObjects(ss.getSheetByName('duty_staff'));
  var groupRows = _readSheetObjects(ss.getSheetByName('duty_groups'));
  var groupMap = {};
  groupRows.forEach(function (g) {
    groupMap[Number(g.id)] = String(g.name || ('NHÓM ' + g.id));
  });

  var filtered = staffRows.filter(function (s) {
    if (!includeInactive && Number(s.is_active) !== 1) return false;
    if (groupId !== undefined && groupId !== null && groupId !== '') {
      if (Number(s.group_id) !== Number(groupId)) return false;
    }
    return true;
  });

  filtered.sort(function (a, b) {
    if (Number(a.group_id) !== Number(b.group_id)) return Number(a.group_id) - Number(b.group_id);
    var cmp = String(a.name || '').localeCompare(String(b.name || ''));
    if (cmp !== 0) return cmp;
    return Number(a.id) - Number(b.id);
  });

  return filtered.map(function (s) {
    var gid = Number(s.group_id) || 1;
    return {
      id: Number(s.id),
      name: String(s.name || ''),
      full_name: String(s.full_name || ''),
      role_title: String(s.role_title || ''),
      phone: String(s.phone || ''),
      group_id: gid,
      group_name: groupMap[gid] || ('NHÓM ' + gid),
      can_truc_ban: Number(s.can_truc_ban),
      can_truc_he_thong: Number(s.can_truc_he_thong),
      can_bao_cao: Number(s.can_bao_cao),
      is_active: Number(s.is_active),
      created_at: String(s.created_at || '')
    };
  });
}

function upsertDutyStaff(data) {
  data = data || {};
  var name = String(data.name || '').trim();
  if (!name) throw new Error('Tên hiển thị trên lịch trực không được để trống.');

  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_staff');
  var staffId = data.id ? Number(data.id) : 0;
  var fullName = String(data.full_name || '').trim();
  var roleTitle = String(data.role_title || '').trim();
  var phone = String(data.phone || '').trim();
  var groupId = Number(data.group_id) || 1;
  var canTrucBan = (data.can_truc_ban === undefined || data.can_truc_ban) ? 1 : 0;
  var canTrucHeThong = (data.can_truc_he_thong === undefined || data.can_truc_he_thong) ? 1 : 0;
  var canBaoCao = (data.can_bao_cao === undefined || data.can_bao_cao) ? 1 : 0;
  var isActive = (data.is_active === undefined || data.is_active) ? 1 : 0;

  if (staffId > 0) {
    var rows = _readSheetObjects(sheet);
    for (var i = 0; i < rows.length; i++) {
      if (Number(rows[i].id) === staffId) {
        var rIdx = rows[i]._rowIndex;
        sheet.getRange(rIdx, 2, 1, 9).setValues([[
          name, fullName, roleTitle, "'" + phone, groupId,
          canTrucBan, canTrucHeThong, canBaoCao, isActive
        ]]);
        _invalidateMasterCache();
        return staffId;
      }
    }
  }

  var newId = _nextId(sheet);
  sheet.appendRow([
    newId, name, fullName, roleTitle, phone ? ("'" + phone) : '', groupId,
    canTrucBan, canTrucHeThong, canBaoCao, isActive, _nowStr()
  ]);
  _invalidateMasterCache();
  return newId;
}

function deleteDutyStaff(staffId) {
  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_staff');
  var rows = _readSheetObjects(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i].id) === Number(staffId)) {
      sheet.getRange(rows[i]._rowIndex, 10).setValue(0);
      _invalidateMasterCache();
      return true;
    }
  }
  return false;
}

function getDutyLeaves(startDate, endDate, groupId) {
  var ss = _ensureDatabase();
  var leaveRows = _readSheetObjects(ss.getSheetByName('duty_leaves'));
  var staffRows = _readSheetObjects(ss.getSheetByName('duty_staff'));
  var staffMap = {};
  staffRows.forEach(function (s) {
    if (Number(s.is_active) === 1) {
      staffMap[Number(s.id)] = {
        name: String(s.name || ''),
        group_id: Number(s.group_id) || 1
      };
    }
  });

  var result = [];
  leaveRows.forEach(function (l) {
    var st = staffMap[Number(l.staff_id)];
    if (!st) return;
    if (groupId !== undefined && groupId !== null && groupId !== '') {
      if (st.group_id !== Number(groupId)) return;
    }
    var ld = String(l.leave_date || '').slice(0, 10);
    if (ld >= startDate && ld <= endDate) {
      result.push({
        id: Number(l.id),
        staff_id: Number(l.staff_id),
        staff_name: st.name,
        leave_date: ld,
        reason: String(l.reason || '')
      });
    }
  });

  result.sort(function (a, b) {
    if (a.leave_date !== b.leave_date) return a.leave_date.localeCompare(b.leave_date);
    return a.staff_name.localeCompare(b.staff_name);
  });
  return result;
}

function addDutyLeave(staffId, leaveDate, reason) {
  var isoDate = _formatIso(_parseIsoDate(leaveDate));
  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_leaves');
  var rows = _readSheetObjects(sheet);
  var cleanReason = String(reason || '').trim();

  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i].staff_id) === Number(staffId) && String(rows[i].leave_date).slice(0, 10) === isoDate) {
      sheet.getRange(rows[i]._rowIndex, 4).setValue(cleanReason);
      return Number(rows[i].id);
    }
  }

  var newId = _nextId(sheet);
  sheet.appendRow([newId, Number(staffId), "'" + isoDate, cleanReason, _nowStr()]);
  return newId;
}

function deleteDutyLeave(leaveId) {
  var ss = _ensureDatabase();
  var sheet = ss.getSheetByName('duty_leaves');
  var rows = _readSheetObjects(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (Number(rows[i].id) === Number(leaveId)) {
      sheet.deleteRow(rows[i]._rowIndex);
      return true;
    }
  }
  return false;
}

// ============================================================================
// Week Schedule Read, Validate, Save & Copy
// ============================================================================

function _fetchShiftsMap(ss, groupId, startIso, endIso) {
  var rows = _readSheetObjects(ss.getSheetByName('duty_shifts'));
  var map = {};
  rows.forEach(function (r) {
    if (Number(r.group_id) !== Number(groupId)) return;
    var d = String(r.duty_date || '').slice(0, 10);
    if (d >= startIso && d <= endIso) {
      var key = d + '|' + r.shift_type + '|' + r.slot_type;
      map[key] = _normalizeEntries(r.staff_entries_json);
    }
  });
  return map;
}

function _buildEmptyDay(d, idx) {
  return {
    date: _formatIso(d),
    display_date: _formatDisplay(d),
    thu: DAY_OF_WEEK_LABELS[idx],
    is_weekend: idx >= 5,
    day: {
      bao_cao_ngay: [],
      truc_dien_thoai: [],
      truc_camera: []
    },
    night: {
      truc_dien_thoai: [],
      truc_camera: []
    },
    resting_staff: [],
    leave_staff: []
  };
}

function validateWeekSchedule(daysData, prevSundayNightNames, leavesByDate) {
  var warnings = [];
  var sortedDays = daysData.slice().sort(function (a, b) {
    return String(a.date || '').localeCompare(String(b.date || ''));
  });

  var prevNightSet = {};
  if (prevSundayNightNames) {
    Object.keys(prevSundayNightNames).forEach(function (k) { prevNightSet[k] = true; });
  }

  sortedDays.forEach(function (dayObj) {
    var dStr = String(dayObj.date || '');
    var displayD = String(dayObj.display_date || dStr);
    var dayLeaves = (leavesByDate && leavesByDate[dStr]) ? leavesByDate[dStr] : {};

    SHIFT_TYPES.forEach(function (shiftType) {
      var shiftDict = dayObj[shiftType] || {};
      var seenInShift = {};

      Object.keys(SLOT_LIMITS).forEach(function (compoundKey) {
        var parts = compoundKey.split('.');
        if (parts[0] !== shiftType) return;
        var slotType = parts[1];
        var limit = SLOT_LIMITS[compoundKey];
        var slotLabel = SLOT_LABELS[compoundKey];
        var entries = _normalizeEntries(shiftDict[slotType]);

        if (entries.length > limit) {
          warnings.push({
            date: dStr,
            type: 'limit_exceeded',
            message: 'Ngày ' + displayD + ' (' + slotLabel + '): Vượt quá sĩ số tối đa (' + entries.length + '/' + limit + ').'
          });
        }

        entries.forEach(function (entry) {
          var name = entry.name;
          if (prevNightSet[name]) {
            warnings.push({
              date: dStr,
              type: 'rest_violation',
              message: 'Ngày ' + displayD + ' (' + slotLabel + "): '" + name + "' vừa trực ca Đêm hôm trước, cần nghỉ bù."
            });
          }
          if (dayLeaves[name]) {
            warnings.push({
              date: dStr,
              type: 'on_leave',
              message: 'Ngày ' + displayD + ' (' + slotLabel + "): '" + name + "' đang có lịch nghỉ/bận."
            });
          }
          if (seenInShift[name]) {
            var prevLabel = SLOT_LABELS[shiftType + '.' + seenInShift[name]];
            warnings.push({
              date: dStr,
              type: 'duplicate_in_shift',
              message: 'Ngày ' + displayD + ": '" + name + "' bị xếp trùng vị trí (" + prevLabel + ' & ' + slotLabel + ').'
            });
          }
          seenInShift[name] = slotType;
        });
      });
    });

    var nightDict = dayObj.night || {};
    var nextNightSet = {};
    ['truc_dien_thoai', 'truc_camera'].forEach(function (slotType) {
      _normalizeEntries(nightDict[slotType]).forEach(function (entry) {
        nextNightSet[entry.name] = true;
      });
    });
    prevNightSet = nextNightSet;
  });

  return warnings;
}

function getDutyWeek(groupId, weekStartDate) {
  var gid = Number(groupId) || 1;
  var monday = _getMondayOfWeek(weekStartDate);
  var sunday = _addDays(monday, 6);
  var prevSunday = _addDays(monday, -1);

  var ss = _ensureDatabase();
  var groups = getDutyGroups();
  var groupInfo = { id: gid, name: 'NHÓM ' + gid };
  for (var i = 0; i < groups.length; i++) {
    if (groups[i].id === gid) {
      groupInfo = groups[i];
      break;
    }
  }

  var prevSundayIso = _formatIso(prevSunday);
  var sundayIso = _formatIso(sunday);
  var mondayIso = _formatIso(monday);
  var shiftsMap = _fetchShiftsMap(ss, gid, prevSundayIso, sundayIso);

  var leaves = getDutyLeaves(mondayIso, sundayIso, null);
  var leavesByDate = {};
  leaves.forEach(function (lv) {
    if (!leavesByDate[lv.leave_date]) leavesByDate[lv.leave_date] = {};
    leavesByDate[lv.leave_date][lv.staff_name] = true;
  });

  var prevNightNames = {};
  ['truc_dien_thoai', 'truc_camera'].forEach(function (slotType) {
    var list = shiftsMap[prevSundayIso + '|night|' + slotType] || [];
    list.forEach(function (e) { prevNightNames[e.name] = true; });
  });

  var days = [];
  var runningRest = {};
  Object.keys(prevNightNames).forEach(function (k) { runningRest[k] = true; });

  for (var idx = 0; idx < 7; idx++) {
    var d = _addDays(monday, idx);
    var dIso = _formatIso(d);
    var dayObj = _buildEmptyDay(d, idx);
    dayObj.day.bao_cao_ngay = shiftsMap[dIso + '|day|bao_cao_ngay'] || [];
    dayObj.day.truc_dien_thoai = shiftsMap[dIso + '|day|truc_dien_thoai'] || [];
    dayObj.day.truc_camera = shiftsMap[dIso + '|day|truc_camera'] || [];
    dayObj.night.truc_dien_thoai = shiftsMap[dIso + '|night|truc_dien_thoai'] || [];
    dayObj.night.truc_camera = shiftsMap[dIso + '|night|truc_camera'] || [];
    dayObj.resting_staff = Object.keys(runningRest).sort();
    dayObj.leave_staff = leavesByDate[dIso] ? Object.keys(leavesByDate[dIso]).sort() : [];
    days.push(dayObj);

    var nextRest = {};
    ['truc_dien_thoai', 'truc_camera'].forEach(function (slotType) {
      dayObj.night[slotType].forEach(function (e) { nextRest[e.name] = true; });
    });
    runningRest = nextRest;
  }

  var warnings = validateWeekSchedule(days, prevNightNames, leavesByDate);

  return {
    group: groupInfo,
    week_start: mondayIso,
    week_end: sundayIso,
    display_range: 'Từ ' + _formatDisplay(monday) + ' đến ' + _formatDisplay(sunday),
    days: days,
    warnings: warnings
  };
}

function saveDutyWeek(groupId, daysData, strict) {
  if (!Array.isArray(daysData) || daysData.length === 0) {
    throw new Error('Dữ liệu lịch tuần không được để trống.');
  }
  var gid = Number(groupId) || 1;
  var sortedDays = daysData.slice().sort(function (a, b) {
    return String(a.date || '').localeCompare(String(b.date || ''));
  });
  var monday = _getMondayOfWeek(sortedDays[0].date);
  var sunday = _addDays(monday, 6);
  var prevSundayIso = _formatIso(_addDays(monday, -1));
  var mondayIso = _formatIso(monday);
  var sundayIso = _formatIso(sunday);

  var ss = _ensureDatabase();
  var prevMap = _fetchShiftsMap(ss, gid, prevSundayIso, prevSundayIso);
  var prevNightNames = {};
  ['truc_dien_thoai', 'truc_camera'].forEach(function (slotType) {
    (prevMap[prevSundayIso + '|night|' + slotType] || []).forEach(function (e) {
      prevNightNames[e.name] = true;
    });
  });

  var leaves = getDutyLeaves(mondayIso, sundayIso, null);
  var leavesByDate = {};
  leaves.forEach(function (lv) {
    if (!leavesByDate[lv.leave_date]) leavesByDate[lv.leave_date] = {};
    leavesByDate[lv.leave_date][lv.staff_name] = true;
  });

  var warnings = validateWeekSchedule(sortedDays, prevNightNames, leavesByDate);
  if (strict && warnings.length > 0) {
    throw new Error(warnings[0].message);
  }

  var sheet = ss.getSheetByName('duty_shifts');
  var existingRows = _readSheetObjects(sheet);
  var existingIndex = {};
  var maxId = 0;
  existingRows.forEach(function (r) {
    var rid = Number(r.id) || 0;
    if (rid > maxId) maxId = rid;
    var key = Number(r.group_id) + '|' + String(r.duty_date).slice(0, 10) + '|' + r.shift_type + '|' + r.slot_type;
    existingIndex[key] = r._rowIndex;
  });

  var nowStr = _nowStr();
  var newRows = [];

  sortedDays.forEach(function (dayObj) {
    var dIso = _formatIso(_parseIsoDate(dayObj.date));
    Object.keys(SLOT_LIMITS).forEach(function (compoundKey) {
      var parts = compoundKey.split('.');
      var shiftType = parts[0];
      var slotType = parts[1];
      var limit = SLOT_LIMITS[compoundKey];
      var rawSlot = (dayObj[shiftType] || {})[slotType];
      var entries = _normalizeEntries(rawSlot).slice(0, limit);
      var jsonStr = JSON.stringify(entries);
      var key = gid + '|' + dIso + '|' + shiftType + '|' + slotType;

      if (existingIndex[key]) {
        sheet.getRange(existingIndex[key], 6, 1, 2).setValues([[jsonStr, nowStr]]);
      } else {
        maxId += 1;
        newRows.push([maxId, gid, "'" + dIso, shiftType, slotType, jsonStr, nowStr]);
      }
    });
  });

  if (newRows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 7).setValues(newRows);
  }

  var schedule = getDutyWeek(gid, mondayIso);
  schedule.saved = true;
  return schedule;
}

function copyPreviousDutyWeek(groupId, weekStartDate) {
  var gid = Number(groupId) || 1;
  var monday = _getMondayOfWeek(weekStartDate);
  var prevMonday = _addDays(monday, -7);

  var prevSchedule = getDutyWeek(gid, _formatIso(prevMonday));
  var currSchedule = getDutyWeek(gid, _formatIso(monday));

  var copiedDays = currSchedule.days.map(function (currDay, idx) {
    var srcDay = prevSchedule.days[idx];
    var newDay = JSON.parse(JSON.stringify(currDay));
    SHIFT_TYPES.forEach(function (shiftType) {
      Object.keys(srcDay[shiftType]).forEach(function (slotType) {
        newDay[shiftType][slotType] = srcDay[shiftType][slotType].map(function (e) {
          return { name: e.name, swapped_with: '' };
        });
      });
    });
    return newDay;
  });

  currSchedule.days = copiedDays;
  currSchedule.warnings = validateWeekSchedule(copiedDays, null, null);
  currSchedule.is_auto_preview = true;
  return currSchedule;
}

// ============================================================================
// Today Duty & Statistics
// ============================================================================

function getTodayDuty(groupId, targetDate) {
  var d = targetDate ? _parseIsoDate(targetDate) : _parseIsoDate('');
  var dIso = _formatIso(d);
  var groups = getDutyGroups();
  if (groupId !== undefined && groupId !== null && groupId !== '') {
    groups = groups.filter(function (g) { return g.id === Number(groupId); });
  }

  var ss = _ensureDatabase();
  var resultGroups = groups.map(function (g) {
    var sMap = _fetchShiftsMap(ss, g.id, dIso, dIso);
    return {
      group_id: g.id,
      group_name: g.name,
      day: {
        bao_cao_ngay: sMap[dIso + '|day|bao_cao_ngay'] || [],
        truc_dien_thoai: sMap[dIso + '|day|truc_dien_thoai'] || [],
        truc_camera: sMap[dIso + '|day|truc_camera'] || []
      },
      night: {
        truc_dien_thoai: sMap[dIso + '|night|truc_dien_thoai'] || [],
        truc_camera: sMap[dIso + '|night|truc_camera'] || []
      }
    };
  });

  return {
    date: dIso,
    display_date: _formatDisplay(d),
    groups: resultGroups
  };
}

function getDutyStats(groupId, startDate, endDate) {
  var gid = Number(groupId) || 1;
  var today = _parseIsoDate('');
  var startD = startDate ? _parseIsoDate(startDate) : new Date(today.getFullYear(), today.getMonth(), 1, 12, 0, 0);
  var endD = endDate ? _parseIsoDate(endDate) : today;

  var ss = _ensureDatabase();
  var sMap = _fetchShiftsMap(ss, gid, _formatIso(startD), _formatIso(endD));

  var stats = {};
  var dutyDatesByStaff = {};

  function ensureStat(staffName) {
    if (!stats[staffName]) {
      stats[staffName] = {
        name: staffName,
        duty_days: 0,
        total_shifts: 0,
        day_shifts: 0,
        night_shifts: 0,
        weekend_shifts: 0,
        truc_ban_count: 0,
        camera_count: 0,
        bao_cao_count: 0
      };
      dutyDatesByStaff[staffName] = {};
    }
    return stats[staffName];
  }

  getDutyStaff(null, false).forEach(function (s) {
    ensureStat(s.name);
  });

  Object.keys(sMap).forEach(function (compoundKey) {
    var parts = compoundKey.split('|');
    var dIso = parts[0];
    var shiftType = parts[1];
    var slotType = parts[2];
    var dObj = _parseIsoDate(dIso);
    var weekend = _isWeekend(dObj);
    var entries = sMap[compoundKey] || [];

    entries.forEach(function (entry) {
      var name = entry.name;
      var rec = ensureStat(name);
      if (slotType === 'bao_cao_ngay') {
        rec.bao_cao_count += 1;
        return;
      }
      dutyDatesByStaff[name][dIso] = true;
      rec.total_shifts += 1;
      if (shiftType === 'day') {
        rec.day_shifts += 1;
      } else {
        rec.night_shifts += 1;
      }
      if (weekend) rec.weekend_shifts += 1;
      if (slotType === 'truc_dien_thoai') {
        rec.truc_ban_count += 1;
      } else if (slotType === 'truc_camera') {
        rec.camera_count += 1;
      }
    });
  });

  Object.keys(stats).forEach(function (name) {
    stats[name].duty_days = Object.keys(dutyDatesByStaff[name] || {}).length;
  });

  return Object.keys(stats)
    .map(function (k) { return stats[k]; })
    .sort(function (a, b) {
      if (b.duty_days !== a.duty_days) return b.duty_days - a.duty_days;
      if (b.total_shifts !== a.total_shifts) return b.total_shifts - a.total_shifts;
      return a.name.localeCompare(b.name);
    });
}

// ============================================================================
// Auto-Assign Weekly Schedule (Gợi ý xếp lịch tự động & công bằng)
// ============================================================================

function autoAssignDutyWeek(groupId, weekStartDate) {
  var gid = Number(groupId) || 1;
  var currSchedule = getDutyWeek(gid, weekStartDate);
  var staffList = getDutyStaff(null, false);
  if (staffList.length === 0) {
    throw new Error('Chưa có nhân sự trực đang hoạt động để xếp lịch tự động.');
  }

  // Lấy thống kê trong tháng hiện tại để cân bằng số ca trực
  var monday = _getMondayOfWeek(currSchedule.week_start);
  var monthStart = new Date(monday.getFullYear(), monday.getMonth(), 1, 12, 0, 0);
  var prevDay = _addDays(monday, -1);
  var statsMap = {};
  staffList.forEach(function (s) {
    statsMap[s.name] = { total: 0, weekend: 0, night: 0, bao_cao: 0 };
  });

  if (prevDay >= monthStart) {
    var existingStats = getDutyStats(gid, _formatIso(monthStart), _formatIso(prevDay));
    existingStats.forEach(function (st) {
      if (statsMap[st.name]) {
        statsMap[st.name].total = Number(st.total_shifts) || 0;
        statsMap[st.name].weekend = Number(st.weekend_shifts) || 0;
        statsMap[st.name].night = Number(st.night_shifts) || 0;
        statsMap[st.name].bao_cao = Number(st.bao_cao_count) || 0;
      }
    });
  }

  var prevNightSet = {};
  (currSchedule.days[0].resting_staff || []).forEach(function (name) {
    prevNightSet[name] = true;
  });

  var leavesByDate = {};
  currSchedule.days.forEach(function (d) {
    var map = {};
    (d.leave_staff || []).forEach(function (name) { map[name] = true; });
    leavesByDate[d.date] = map;
  });

  function pickCandidates(capField, isWeekend, avoidSet, count, preferLowKey) {
    var pool = staffList.filter(function (s) {
      if (capField && Number(s[capField]) !== 1) return false;
      if (avoidSet[s.name]) return false;
      return true;
    });

    pool.sort(function (a, b) {
      var sa = statsMap[a.name];
      var sb = statsMap[b.name];
      if (isWeekend && sa.weekend !== sb.weekend) return sa.weekend - sb.weekend;
      if (preferLowKey && sa[preferLowKey] !== sb[preferLowKey]) return sa[preferLowKey] - sb[preferLowKey];
      if (sa.total !== sb.total) return sa.total - sb.total;
      return a.name.localeCompare(b.name);
    });

    return pool.slice(0, count).map(function (s) {
      return { name: s.name, swapped_with: '' };
    });
  }

  var assignedDays = currSchedule.days.map(function (dayObj) {
    var newDay = JSON.parse(JSON.stringify(dayObj));
    var dayLeaves = leavesByDate[dayObj.date] || {};
    var baseAvoid = {};
    Object.keys(prevNightSet).forEach(function (k) { baseAvoid[k] = true; });
    Object.keys(dayLeaves).forEach(function (k) { baseAvoid[k] = true; });

    // 1. Ca Ngày - Báo cáo ngày (1)
    var bcEntries = pickCandidates('can_bao_cao', dayObj.is_weekend, baseAvoid, 1, 'bao_cao');
    newDay.day.bao_cao_ngay = bcEntries;
    bcEntries.forEach(function (e) { statsMap[e.name].bao_cao += 1; });

    // 2. Ca Ngày - Trực điện thoại (1)
    var dayAvoid = JSON.parse(JSON.stringify(baseAvoid));
    var dayDt = pickCandidates('can_truc_ban', dayObj.is_weekend, dayAvoid, 1, 'total');
    newDay.day.truc_dien_thoai = dayDt;
    dayDt.forEach(function (e) {
      dayAvoid[e.name] = true;
      statsMap[e.name].total += 1;
      if (dayObj.is_weekend) statsMap[e.name].weekend += 1;
    });

    // 3. Ca Ngày - Trực camera (tối đa 2 nếu ít người, tối đa 4 nếu đủ người)
    var dayCamTarget = Math.min(2, Math.max(1, Math.floor((staffList.length - 2) / 3)));
    var dayCam = pickCandidates('can_truc_he_thong', dayObj.is_weekend, dayAvoid, dayCamTarget, 'total');
    newDay.day.truc_camera = dayCam;
    dayCam.forEach(function (e) {
      dayAvoid[e.name] = true;
      statsMap[e.name].total += 1;
      if (dayObj.is_weekend) statsMap[e.name].weekend += 1;
    });

    // 4. Ca Đêm - Tránh người vừa trực Ca Ngày hôm nay nếu đủ người
    var nightAvoid = JSON.parse(JSON.stringify(dayAvoid));
    var nightDt = pickCandidates('can_truc_ban', dayObj.is_weekend, nightAvoid, 1, 'night');
    if (nightDt.length === 0) {
      nightDt = pickCandidates('can_truc_ban', dayObj.is_weekend, baseAvoid, 1, 'night');
    }
    newDay.night.truc_dien_thoai = nightDt;
    nightDt.forEach(function (e) {
      nightAvoid[e.name] = true;
      statsMap[e.name].total += 1;
      statsMap[e.name].night += 1;
      if (dayObj.is_weekend) statsMap[e.name].weekend += 1;
    });

    var nightCamTarget = Math.min(2, Math.max(1, Math.floor((staffList.length - 2) / 3)));
    var nightCam = pickCandidates('can_truc_he_thong', dayObj.is_weekend, nightAvoid, nightCamTarget, 'night');
    if (nightCam.length === 0) {
      var fallbackAvoid = JSON.parse(JSON.stringify(baseAvoid));
      nightDt.forEach(function (e) { fallbackAvoid[e.name] = true; });
      nightCam = pickCandidates('can_truc_he_thong', dayObj.is_weekend, fallbackAvoid, nightCamTarget, 'night');
    }
    newDay.night.truc_camera = nightCam;
    nightCam.forEach(function (e) {
      statsMap[e.name].total += 1;
      statsMap[e.name].night += 1;
      if (dayObj.is_weekend) statsMap[e.name].weekend += 1;
    });

    // Cập nhật danh sách nghỉ bù cho ngày hôm sau
    var nextRest = {};
    nightDt.concat(nightCam).forEach(function (e) { nextRest[e.name] = true; });
    newDay.resting_staff = Object.keys(prevNightSet).sort();
    prevNightSet = nextRest;

    return newDay;
  });

  currSchedule.days = assignedDays;
  currSchedule.warnings = validateWeekSchedule(assignedDays, null, leavesByDate);
  currSchedule.is_auto_preview = true;
  return currSchedule;
}
