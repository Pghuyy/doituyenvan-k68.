export const DEFAULT_TEAM_NAME = 'Đội tuyển Văn 10 — THPT Hòn Gai';
export const DEFAULT_SCHOOL_YEAR = '2026–2027';

export const ABSENCE_REASON_PRESETS = [
  'Có phép',
  'Ốm / Sức khỏe',
  'Bận học / Thi',
  'Việc gia đình',
  'Không phép',
];

export const DEFAULT_REPORT_CONFIG = {
  category: 'absent', // 'absent' | 'present' | 'pending' | 'all'
  format: 'text', // 'text' | 'tsv'
  includeHeader: true,
  fields: {
    index: true,
    name: true,
    dob: false,
    className: true,
    phone: false,
    reason: true,
    status: false,
  },
};

export function normalizeVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

const DATE_TOKEN_RE = /\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/;
const PHONE_TOKEN_RE = /(?:^|(?<=[\s,;|(]))(?:\+84|0)?\d(?:[\s.\-]?\d){7,10}(?=$|[\s,;|)])/;
const CLASS_TOKEN_RE = /\b(?:1[0-2]|[1-9])[A-Za-zÀ-ỹ]{1,4}\d{0,2}\b/u;

function looksLikeDate(val) {
  return /^\d{1,2}[\/\-]\d{1,2}([\/\-]\d{2,4})?$/.test(val) || /^\d{4}$/.test(val);
}

function looksLikePhone(val) {
  const digits = String(val || '').replace(/[\s.\-+]/g, '');
  return /^\d{8,12}$/.test(digits);
}

function cleanPhone(val) {
  return String(val || '').replace(/[^\d+]/g, '').trim();
}

function looksLikeHeaderRow(line) {
  const norm = normalizeVi(line);
  return (
    (norm.includes('ho ten') || norm.includes('ho va ten') || norm.includes('ten hoc sinh')) &&
    (norm.includes('lop') || norm.includes('ngay sinh') || norm.includes('stt') || norm.includes('sdt'))
  );
}

function extractInlineFields(rawText) {
  let text = String(rawText || '').trim();
  let no = '';
  let dob = '';
  let className = '';
  let phone = '';

  // Leading STT number like "01 " or "1. " or "1) "
  const sttMatch = text.match(/^(\d{1,3})[\s.)\-]+(.+)$/);
  if (sttMatch && !looksLikeDate(sttMatch[1]) && sttMatch[1].length <= 3) {
    no = sttMatch[1];
    text = sttMatch[2].trim();
  }

  // Extract date of birth
  const dateMatch = text.match(DATE_TOKEN_RE);
  if (dateMatch) {
    dob = dateMatch[0].trim();
    text = text.replace(dateMatch[0], ' ');
  }

  // Extract class code first (e.g., 10B4, 10A1, 10B7)
  const classMatch = text.match(CLASS_TOKEN_RE);
  if (classMatch) {
    className = classMatch[0].trim();
    text = text.replace(classMatch[0], ' ');
  }

  // Extract phone number (8-12 digits, e.g., 0819572314 or 979339036)
  const phoneMatch = text.match(PHONE_TOKEN_RE);
  if (phoneMatch && looksLikePhone(phoneMatch[0])) {
    phone = cleanPhone(phoneMatch[0]);
    text = text.replace(phoneMatch[0], ' ');
  }

  const name = text.replace(/[\t|;]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return { no, name, dob, className, phone };
}

export function normalizeMember(m) {
  if (typeof m === 'string') {
    const parsed = parseMemberLine(m);
    return parsed || { name: m.trim(), dob: '', className: '', phone: '' };
  }
  if (!m || typeof m !== 'object') {
    return { name: '', dob: '', className: '', phone: '' };
  }
  let name = String(m.name || '').trim();
  let dob = String(m.dob || '').trim();
  let className = String(m.className || '').trim();
  let phone = String(m.phone || '').trim();

  // Auto-heal polluted legacy names containing inline DOB/phone/class
  if (name && !dob && !phone && (DATE_TOKEN_RE.test(name) || PHONE_TOKEN_RE.test(name))) {
    const extracted = extractInlineFields(name);
    if (extracted.name) {
      name = extracted.name;
      dob = extracted.dob || dob;
      className = extracted.className || className;
      phone = extracted.phone || phone;
    }
  }

  return {
    ...(m.no ? { no: String(m.no) } : {}),
    name,
    dob,
    className,
    phone,
  };
}

export function memberName(m) {
  return typeof m === 'string' ? m : (m && m.name) || '';
}

export function memberInfo(m) {
  if (typeof m === 'string') return '';
  return m && m.className ? String(m.className).trim() : '';
}

export function parseMemberLine(line) {
  const cleaned = String(line || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned || looksLikeHeaderRow(cleaned)) return null;

  let cols = cleaned.split(/\t+/).map((x) => x.trim()).filter(Boolean);
  if (cols.length === 1 && (cleaned.includes('|') || cleaned.includes(';'))) {
    cols = cleaned.split(/[|;]+/).map((x) => x.trim()).filter(Boolean);
  }

  if (cols.length >= 2) {
    let no = '';
    let idx = 0;
    if (/^\d{1,3}$/.test(cols[0]) && cols.length >= 2) {
      no = cols[0];
      idx = 1;
    }

    const rest = cols.slice(idx);
    if (!rest.length) return null;

    let name = '';
    let dob = '';
    let className = '';
    let phone = '';

    for (const col of rest) {
      if (!dob && looksLikeDate(col)) {
        dob = col;
      } else if (!phone && looksLikePhone(col)) {
        phone = cleanPhone(col);
      } else if (!className && CLASS_TOKEN_RE.test(col) && col.length <= 12) {
        className = col;
      } else if (!name) {
        const inline = extractInlineFields(col);
        name = inline.name;
        if (!dob && inline.dob) dob = inline.dob;
        if (!className && inline.className) className = inline.className;
        if (!phone && inline.phone) phone = inline.phone;
      } else if (!className) {
        className = col;
      }
    }

    return {
      ...(no ? { no } : {}),
      name,
      dob,
      className,
      phone,
    };
  }

  const extracted = extractInlineFields(cleaned);
  if (!extracted.name && !extracted.dob && !extracted.className && !extracted.phone) {
    return null;
  }
  return {
    ...(extracted.no ? { no: extracted.no } : {}),
    name: extracted.name,
    dob: extracted.dob,
    className: extracted.className,
    phone: extracted.phone,
  };
}

export function cleanLines(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  const result = [];

  for (const rawLine of lines) {
    const parsed = parseMemberLine(rawLine);
    if (!parsed) continue;

    // Continuation line (e.g. wrapped phone number "0819572314" or class "10B4" alone)
    if (!parsed.name) {
      const prev = result[result.length - 1];
      if (prev) {
        if (parsed.phone && !prev.phone) prev.phone = parsed.phone;
        if (parsed.dob && !prev.dob) prev.dob = parsed.dob;
        if (parsed.className && !prev.className) prev.className = parsed.className;
      }
      continue;
    }

    result.push({
      ...(parsed.no ? { no: parsed.no } : {}),
      name: parsed.name,
      dob: parsed.dob || '',
      className: parsed.className || '',
      phone: parsed.phone || '',
    });
  }

  return result;
}

export function addMembers(existingNames, incoming) {
  const next = existingNames.map(normalizeMember);
  let added = 0;
  let dupe = 0;

  for (const item of incoming) {
    const member = normalizeMember(item);
    if (!member.name) continue;
    const key = member.name.toLocaleLowerCase();
    const existing = next.find((x) => x.name.trim().toLocaleLowerCase() === key);
    if (existing) {
      // Fill in missing metadata if new import brings it
      if (!existing.dob && member.dob) existing.dob = member.dob;
      if (!existing.className && member.className) existing.className = member.className;
      if (!existing.phone && member.phone) existing.phone = member.phone;
      dupe++;
      continue;
    }
    next.push(member);
    added++;
  }

  return { names: next, added, dupe };
}

export function shiftIndexMap(map, removedIndex) {
  const next = {};
  for (const key of Object.keys(map || {})) {
    const n = Number(key);
    if (Number.isNaN(n)) continue;
    if (n < removedIndex) next[n] = map[key];
    else if (n > removedIndex) next[n - 1] = map[key];
  }
  return next;
}

export function removeMemberAt(names, status, reasons, index) {
  const nextNames = names.slice();
  nextNames.splice(index, 1);
  return {
    names: nextNames,
    status: shiftIndexMap(status, index),
    reasons: shiftIndexMap(reasons, index),
  };
}

export function updateMemberAt(names, index, patch) {
  if (index < 0 || index >= names.length) {
    return { ok: false, error: 'Không tìm thấy thành viên', names };
  }
  const current = normalizeMember(names[index]);
  const updated = {
    ...current,
    name: String(patch.name ?? current.name).trim(),
    dob: String(patch.dob ?? current.dob).trim(),
    className: String(patch.className ?? current.className).trim(),
    phone: String(patch.phone ?? current.phone).trim(),
  };
  if (!updated.name) {
    return { ok: false, error: 'Tên thành viên không được để trống', names };
  }
  const key = updated.name.toLocaleLowerCase();
  const duplicate = names.some(
    (m, i) => i !== index && memberName(m).trim().toLocaleLowerCase() === key
  );
  if (duplicate) {
    return { ok: false, error: 'Tên thành viên đã tồn tại trong danh sách', names };
  }
  const nextNames = names.slice();
  nextNames[index] = updated;
  return { ok: true, names: nextNames };
}

export function computeCounts(names, status) {
  let present = 0;
  let absent = 0;
  for (let i = 0; i < names.length; i++) {
    if (status[i] === 'present') present++;
    else if (status[i] === 'absent') absent++;
  }
  const total = names.length;
  const pending = total - present - absent;
  const done = present + absent;
  const percent = total ? Math.round((done / total) * 100) : 0;
  return { total, present, absent, pending, done, percent };
}

export function getUniqueClasses(names) {
  const set = new Set();
  for (const m of names) {
    const cls = normalizeMember(m).className;
    if (cls) set.add(cls);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
}

export function filterMembers(names, status, reasons = {}, filters = {}) {
  const queryRaw = String(filters.query || '').trim();
  const queryNorm = normalizeVi(queryRaw);
  const statusFilter = filters.statusFilter || 'all';
  const classFilter = filters.classFilter || 'all';

  return names
    .map((m, i) => {
      const member = normalizeMember(m);
      const st = status[i] || 'pending';
      const reason = st === 'absent' ? String(reasons[i] || '').trim() : '';
      return { member, i, status: st, reason };
    })
    .filter((entry) => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (classFilter !== 'all' && entry.member.className !== classFilter) return false;
      if (queryNorm) {
        const haystack = normalizeVi(
          `${entry.member.name} ${entry.member.className} ${entry.member.dob} ${entry.member.phone} ${entry.reason}`
        );
        if (!haystack.includes(queryNorm)) return false;
      }
      return true;
    });
}

export function statusLabel(st) {
  if (st === 'present') return 'Có mặt';
  if (st === 'absent') return 'Vắng';
  return 'Chưa điểm danh';
}

export function rowsByCategory(names, status, reasons = {}, category = 'absent') {
  return names
    .map((m, i) => {
      const member = normalizeMember(m);
      const st = status[i] || 'pending';
      const reason = st === 'absent' ? String(reasons[i] || '').trim() : '';
      return { member, i, status: st, reason };
    })
    .filter((x) => (category === 'all' ? true : x.status === category));
}

export function formatMemberExportLine(entry, orderNum, fields = DEFAULT_REPORT_CONFIG.fields, format = 'text') {
  const m = entry.member;
  const f = { ...DEFAULT_REPORT_CONFIG.fields, ...fields };

  if (format === 'tsv') {
    const cols = [];
    if (f.index) cols.push(String(orderNum));
    if (f.name) cols.push(m.name);
    if (f.dob) cols.push(m.dob || '');
    if (f.className) cols.push(m.className || '');
    if (f.phone) cols.push(m.phone || '');
    if (f.status) cols.push(statusLabel(entry.status));
    if (f.reason) cols.push(entry.reason || (entry.status === 'absent' ? 'Chưa rõ lí do' : ''));
    return cols.join('\t');
  }

  const parts = [];
  if (f.name) {
    let namePart = m.name;
    if (f.dob && m.dob) namePart += ` (${m.dob})`;
    parts.push(namePart);
  } else if (f.dob && m.dob) {
    parts.push(m.dob);
  }

  if (f.className && m.className) {
    parts.push(m.className);
  }

  if (f.phone && m.phone) {
    parts.push(`SĐT: ${m.phone}`);
  }

  if (f.status) {
    parts.push(statusLabel(entry.status));
  }

  let body = parts.join(' - ');
  if (f.reason && entry.status === 'absent') {
    const rText = entry.reason || 'Chưa rõ lí do';
    body = body ? `${body} — Lí do: ${rText}` : `Lí do: ${rText}`;
  } else if (f.reason && entry.reason) {
    body = body ? `${body} — ${entry.reason}` : entry.reason;
  }

  if (!body) body = m.name;
  return f.index ? `${orderNum}. ${body}` : body;
}

export function buildReportText({
  teamName,
  schoolYear,
  sessionLabel,
  dateText,
  names,
  status,
  reasons = {},
  config = DEFAULT_REPORT_CONFIG,
}) {
  const cfg = {
    ...DEFAULT_REPORT_CONFIG,
    ...config,
    fields: { ...DEFAULT_REPORT_CONFIG.fields, ...(config.fields || {}) },
  };
  const rows = rowsByCategory(names, status, reasons, cfg.category);
  const counts = computeCounts(names, status);

  const categoryTitles = {
    absent: 'DANH SÁCH VẮNG',
    present: 'DANH SÁCH CÓ MẶT',
    pending: 'DANH SÁCH CHƯA ĐIỂM DANH',
    all: 'DANH SÁCH TỔNG HỢP',
  };

  if (cfg.format === 'tsv') {
    const headerCols = [];
    if (cfg.fields.index) headerCols.push('STT');
    if (cfg.fields.name) headerCols.push('Họ và tên');
    if (cfg.fields.dob) headerCols.push('Ngày sinh');
    if (cfg.fields.className) headerCols.push('Lớp');
    if (cfg.fields.phone) headerCols.push('SĐT');
    if (cfg.fields.status) headerCols.push('Trạng thái');
    if (cfg.fields.reason) headerCols.push('Lí do nghỉ');

    const lines = [];
    if (cfg.includeHeader && headerCols.length) {
      lines.push(headerCols.join('\t'));
    }
    rows.forEach((entry, idx) => {
      lines.push(formatMemberExportLine(entry, idx + 1, cfg.fields, 'tsv'));
    });
    return lines.join('\n');
  }

  const lines = [];
  if (cfg.includeHeader) {
    const sessionPart = sessionLabel ? ` (${sessionLabel})` : '';
    const yearPart = schoolYear ? ` · Năm học ${schoolYear}` : '';
    lines.push(`${teamName}${yearPart}`);
    lines.push(`${categoryTitles[cfg.category] || 'BÁO CÁO'} — ${dateText}${sessionPart}`);
    lines.push(`Có mặt: ${counts.present}/${counts.total} · Vắng: ${counts.absent} · Chưa điểm danh: ${counts.pending}`);
    lines.push('');
  }

  if (!rows.length) {
    const emptyMsgs = {
      absent: 'Hôm nay không có thành viên vắng.',
      present: 'Chưa có thành viên nào được đánh dấu có mặt.',
      pending: 'Đã điểm danh đủ tất cả thành viên.',
      all: 'Danh sách chưa có thành viên.',
    };
    lines.push(emptyMsgs[cfg.category] || 'Không có dữ liệu.');
  } else {
    rows.forEach((entry, idx) => {
      lines.push(formatMemberExportLine(entry, idx + 1, cfg.fields, 'text'));
    });
  }

  return lines.join('\n');
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent({ names, status, reasons = {}, category = 'all', fields = DEFAULT_REPORT_CONFIG.fields }) {
  const f = { ...DEFAULT_REPORT_CONFIG.fields, ...fields };
  const rows = rowsByCategory(names, status, reasons, category);
  const headers = [];
  if (f.index) headers.push('STT');
  if (f.name) headers.push('Họ và tên');
  if (f.dob) headers.push('Ngày sinh');
  if (f.className) headers.push('Lớp');
  if (f.phone) headers.push('SĐT');
  if (f.status) headers.push('Trạng thái');
  if (f.reason) headers.push('Lí do nghỉ');

  const lines = [headers.map(csvEscape).join(',')];
  rows.forEach((entry, idx) => {
    const cols = [];
    if (f.index) cols.push(idx + 1);
    if (f.name) cols.push(entry.member.name);
    if (f.dob) cols.push(entry.member.dob || '');
    if (f.className) cols.push(entry.member.className || '');
    if (f.phone) cols.push(entry.member.phone || '');
    if (f.status) cols.push(statusLabel(entry.status));
    if (f.reason) cols.push(entry.reason || '');
    lines.push(cols.map(csvEscape).join(','));
  });

  return '\uFEFF' + lines.join('\r\n');
}

export function buildSessionCsvContent({ names, status = {}, reasons = {}, fields = {} }) {
  const includeDob = Boolean(fields.dob);
  const includePhone = Boolean(fields.phone);

  const headers = ['Name', 'Class'];
  if (includeDob) headers.push('Date of Birth');
  if (includePhone) headers.push('Phone');
  headers.push('Status', 'Reason for absence');

  const statusMap = {
    present: 'Present',
    absent: 'Absent',
    pending: 'Pending',
  };

  const lines = [headers.map(csvEscape).join(',')];
  (names || []).forEach((rawMember, idx) => {
    const member = normalizeMember(rawMember);
    const st = status[idx] || 'pending';
    const reason = st === 'absent' ? String(reasons[idx] || '').trim() : '';
    const cols = [member.name, member.className || ''];
    if (includeDob) cols.push(member.dob || '');
    if (includePhone) cols.push(member.phone || '');
    cols.push(statusMap[st] || 'Pending', reason);
    lines.push(cols.map(csvEscape).join(','));
  });

  return '\uFEFF' + lines.join('\r\n');
}

function toLocalDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildMonthlyAttendanceTrend(
  history = [],
  currentSession = null,
  now = new Date(),
  totalDays = 30
) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const byDate = new Map();

  for (const item of history || []) {
    if (!item || !item.savedAt) continue;
    const key = toLocalDateKey(new Date(item.savedAt));
    if (!key) continue;
    const present = Number(item.counts?.present || 0);
    const absent = Number(item.counts?.absent || 0);
    const pending = Number(item.counts?.pending || 0);
    const prev = byDate.get(key) || { present: 0, absent: 0, pending: 0, sessions: 0 };
    byDate.set(key, {
      present: prev.present + present,
      absent: prev.absent + absent,
      pending: prev.pending + pending,
      sessions: prev.sessions + 1,
    });
  }

  if (currentSession && Array.isArray(currentSession.names) && currentSession.names.length > 0) {
    const todayKey = toLocalDateKey(end);
    const liveCounts = computeCounts(currentSession.names, currentSession.status || {});
    if (liveCounts.done > 0) {
      const existing = byDate.get(todayKey);
      if (!existing) {
        byDate.set(todayKey, {
          present: liveCounts.present,
          absent: liveCounts.absent,
          pending: liveCounts.pending,
          sessions: 1,
        });
      }
    }
  }

  const days = [];
  let recordedDays = 0;
  let totalPresent = 0;
  let totalAbsent = 0;

  for (let offset = totalDays - 1; offset >= 0; offset--) {
    const d = new Date(end);
    d.setDate(end.getDate() - offset);
    const dateKey = toLocalDateKey(d);
    const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    const fullDate = d.toLocaleDateString('vi-VN');
    const rec = byDate.get(dateKey);

    const present = rec ? rec.present : 0;
    const absent = rec ? rec.absent : 0;
    const pending = rec ? rec.pending : 0;
    const totalMarked = present + absent;
    const hasData = totalMarked > 0;

    let presentRate = null;
    let absentRate = null;
    if (hasData) {
      presentRate = Math.round((present / totalMarked) * 100);
      absentRate = 100 - presentRate;
      recordedDays++;
      totalPresent += present;
      totalAbsent += absent;
    }

    days.push({
      dateKey,
      label,
      fullDate,
      present,
      absent,
      pending,
      totalMarked,
      presentRate,
      absentRate,
      hasData,
    });
  }

  const grandMarked = totalPresent + totalAbsent;
  const avgPresentRate = grandMarked > 0 ? Math.round((totalPresent / grandMarked) * 100) : 0;
  const avgAbsentRate = grandMarked > 0 ? 100 - avgPresentRate : 0;

  return {
    days,
    summary: {
      recordedDays,
      totalPresent,
      totalAbsent,
      avgPresentRate,
      avgAbsentRate,
    },
  };
}

export function createHistorySnapshot(data, dateText) {
  const names = (data.names || []).map(normalizeMember);
  const status = data.status || {};
  const reasons = data.reasons || {};
  const counts = computeCounts(names, status);
  const entries = names.map((m, i) => ({
    name: m.name,
    dob: m.dob,
    className: m.className,
    phone: m.phone || '',
    status: status[i] || 'pending',
    reason: status[i] === 'absent' ? String(reasons[i] || '').trim() : '',
  }));

  return {
    id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    dateText,
    sessionLabel: String(data.sessionLabel || '').trim(),
    teamName: data.name || DEFAULT_TEAM_NAME,
    schoolYear: data.schoolYear || DEFAULT_SCHOOL_YEAR,
    savedAt: new Date().toISOString(),
    counts,
    entries,
  };
}
