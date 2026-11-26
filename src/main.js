import {
  ABSENCE_REASON_PRESETS,
  DEFAULT_REPORT_CONFIG,
  addMembers,
  buildMonthlyAttendanceTrend,
  buildReportText,
  buildSessionCsvContent,
  cleanLines,
  computeCounts,
  createHistorySnapshot,
  filterMembers,
  getUniqueClasses,
  memberInfo,
  memberName,
  removeMemberAt,
  rowsByCategory,
  statusLabel,
  updateMemberAt,
} from './utils/attendance.js';
import { renderMonthlyTrendChart } from './components/trendChart.js';
import { loadState, normalizeState, saveState } from './utils/storage.js';

const $ = (s) => document.querySelector(s);

let data = loadState();
let uiState = {
  statusFilter: 'all',
  classFilter: 'all',
  activeTab: 'single', // 'single' | 'bulk' | 'backup'
  editingMemberIndex: -1,
  undoSnapshot: null,
};

const dateText = new Date().toLocaleDateString('vi-VN', {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
$('#date').textContent = dateText;

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

function save() {
  saveState(data);
}

let toastTimer = null;
function toast(msg, undoFn = null) {
  const box = $('#toast');
  box.innerHTML = `<span>${esc(msg)}</span>${
    undoFn ? '<button type="button" class="toast-undo" id="toastUndoBtn">Hoàn tác</button>' : ''
  }`;
  if (undoFn) {
    box.querySelector('#toastUndoBtn').onclick = () => {
      undoFn();
      box.classList.remove('show');
    };
  }
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), undoFn ? 4500 : 2400);
}

let confirmResolver = null;
function askConfirm({ title, message, confirmText = 'Xác nhận', danger = true }) {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    $('#confirmTitle').textContent = title;
    $('#confirmMessage').textContent = message;
    const okBtn = $('#confirmOk');
    okBtn.textContent = confirmText;
    okBtn.className = danger ? 'btn danger' : 'btn primary';
    $('#confirmModal').classList.add('open');
    okBtn.focus();
  });
}

function closeConfirm(result) {
  $('#confirmModal').classList.remove('open');
  if (confirmResolver) {
    const fn = confirmResolver;
    confirmResolver = null;
    fn(result);
  }
}

function applyTheme() {
  document.documentElement.dataset.theme = data.theme;
  const btn = $('#theme');
  btn.textContent = data.theme === 'dark' ? '☀' : '☾';
  btn.setAttribute(
    'aria-label',
    data.theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
  );
}

function renderHeader() {
  $('#teamTitle').textContent = data.name;
  $('#teamNameTop').textContent = data.name;

  const yearTag = $('#heroYearTag');
  if (data.schoolYear) {
    yearTag.hidden = false;
    yearTag.textContent = `Năm học ${data.schoolYear}`;
  } else {
    yearTag.hidden = true;
  }

  const sessionTag = $('#heroSessionTag');
  if (data.sessionLabel) {
    sessionTag.hidden = false;
    sessionTag.textContent = data.sessionLabel;
  } else {
    sessionTag.hidden = true;
  }

  const histCount = data.history.length;
  const badge = $('#historyBadge');
  badge.hidden = histCount === 0;
  badge.textContent = String(histCount);
}

function renderFilters() {
  const c = computeCounts(data.names, data.status);
  const filters = [
    { id: 'all', label: 'Tất cả', count: c.total },
    { id: 'present', label: 'Có mặt', count: c.present },
    { id: 'absent', label: 'Vắng', count: c.absent },
    { id: 'pending', label: 'Chưa điểm danh', count: c.pending },
  ];

  const bar = $('#filterBar');
  bar.innerHTML = filters
    .map(
      (f) =>
        `<button type="button" class="filter-chip ${
          uiState.statusFilter === f.id ? 'active' : ''
        }" data-filter="${f.id}">${f.label} <span>(${f.count})</span></button>`
    )
    .join('');

  bar.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.onclick = () => {
      uiState.statusFilter = btn.dataset.filter;
      render();
    };
  });

  // Update stat card active indicators
  $('#statPresentBtn').classList.toggle('active-stat', uiState.statusFilter === 'present');
  $('#statAbsentBtn').classList.toggle('active-stat', uiState.statusFilter === 'absent');
  $('#statPendingBtn').classList.toggle('active-stat', uiState.statusFilter === 'pending');

  // Class select
  const classes = getUniqueClasses(data.names);
  const clsSelect = $('#classFilter');
  if (!classes.length) {
    clsSelect.hidden = true;
    uiState.classFilter = 'all';
  } else {
    clsSelect.hidden = false;
    if (uiState.classFilter !== 'all' && !classes.includes(uiState.classFilter)) {
      uiState.classFilter = 'all';
    }
    clsSelect.innerHTML =
      '<option value="all">Tất cả lớp</option>' +
      classes.map((cls) => `<option value="${esc(cls)}">Lớp ${esc(cls)}</option>`).join('');
    clsSelect.value = uiState.classFilter;
  }

  // Search clear button
  $('#searchClear').hidden = !$('#search').value.trim();
}

function render() {
  renderFilters();

  const query = $('#search').value;
  const filtered = filterMembers(data.names, data.status, data.reasons, {
    query,
    statusFilter: uiState.statusFilter,
    classFilter: uiState.classFilter,
  });

  const listEl = $('#list');
  listEl.innerHTML = '';

  if (!filtered.length) {
    let emptyText = 'Chưa có thành viên. Bấm “Quản lý thành viên” để thêm.';
    if (data.names.length) {
      emptyText = 'Không có thành viên phù hợp với bộ lọc hiện tại.';
    }
    listEl.innerHTML = `<div class="empty">${emptyText}</div>`;
  }

  filtered.forEach((entry, k) => {
    const { member, i, status: st, reason } = entry;
    const name = memberName(member);
    const info = memberInfo(member);

    const el = document.createElement('article');
    el.className = `person ${st === 'present' ? 'present' : st === 'absent' ? 'absent' : ''}`;
    el.style.animationDelay = `${Math.min(k, 15) * 0.015}s`;

    const statusText =
      st === 'present'
        ? '✓ Có mặt'
        : st === 'absent'
        ? `✕ Vắng${reason ? ' · ' + reason : ''}`
        : '○ Chưa điểm danh';

    const reasonHtml =
      st === 'absent'
        ? `<div class="reason-panel" data-reason-panel="${i}">
            <div class="reason-chips">
              ${ABSENCE_REASON_PRESETS.map(
                (preset) =>
                  `<button type="button" class="reason-chip ${
                    reason === preset ? 'active' : ''
                  }" data-preset="${esc(preset)}">${esc(preset)}</button>`
              ).join('')}
            </div>
            <div class="reason-input-wrap">
              <input class="reason-input" type="text" value="${esc(
                reason
              )}" placeholder="Nhập lí do nghỉ cụ thể (vd: Đi khám, học thêm)..." aria-label="Lí do nghỉ của ${esc(
            name
          )}" autocomplete="off" />
            </div>
          </div>`
        : '';

    el.innerHTML = `
      <div class="num">${String(i + 1).padStart(2, '0')}</div>
      <div style="min-width:0">
        <div class="name">${esc(name)}</div>
        ${info ? `<div class="member-meta">${esc(info)}</div>` : ''}
        <div class="status">${esc(statusText)}</div>
      </div>
      <div class="person-actions">
        <button type="button" class="yes" aria-pressed="${
          st === 'present'
        }" aria-label="Đánh dấu ${esc(name)} có mặt">✓ Có mặt</button>
        <button type="button" class="no" aria-pressed="${
          st === 'absent'
        }" aria-label="Đánh dấu ${esc(name)} vắng">✕ Vắng</button>
      </div>
      ${reasonHtml}
    `;

    el.querySelector('.yes').onclick = () => toggleMark(i, 'present');
    el.querySelector('.no').onclick = () => toggleMark(i, 'absent');

    if (st === 'absent') {
      el.querySelectorAll('.reason-chip').forEach((chipBtn) => {
        chipBtn.onclick = () => {
          const val = chipBtn.dataset.preset;
          setReason(i, reason === val ? '' : val);
        };
      });
      const rInput = el.querySelector('.reason-input');
      rInput.oninput = (e) => {
        setReason(i, e.target.value, false);
      };
      rInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          rInput.blur();
          toast('✓ Đã lưu lí do nghỉ');
        }
      };
    }

    listEl.appendChild(el);
  });

  const c = computeCounts(data.names, data.status);
  $('#p').textContent = c.present;
  $('#a').textContent = c.absent;
  $('#u').textContent = c.pending;
  $('#pt').textContent = `${c.done}/${c.total} (${c.percent}%)`;
  $('#fill').style.width = `${c.percent}%`;

  if (!$('#report').hidden) {
    renderReport();
  }
}

function toggleMark(i, targetStatus) {
  const current = data.status[i];
  if (current === targetStatus) {
    delete data.status[i];
  } else {
    data.status[i] = targetStatus;
  }
  save();
  render();
  if (data.names.length && computeCounts(data.names, data.status).pending === 0) {
    toast(`✓ Đã điểm danh đủ ${data.names.length} người`);
    renderReport(false);
  }
}

function setReason(i, text, shouldRerenderList = true) {
  const trimmed = String(text || '');
  if (trimmed.trim()) {
    data.reasons[i] = trimmed;
  } else {
    delete data.reasons[i];
  }
  save();

  if (shouldRerenderList) {
    render();
  } else {
    // Update status line + chip highlight + report without stealing focus from input
    const panel = document.querySelector(`[data-reason-panel="${i}"]`);
    if (panel) {
      const card = panel.closest('.person');
      const statusEl = card?.querySelector('.status');
      if (statusEl) {
        statusEl.textContent = `✕ Vắng${trimmed.trim() ? ' · ' + trimmed.trim() : ''}`;
      }
      panel.querySelectorAll('.reason-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.preset === trimmed.trim());
      });
    }
    if (!$('#report').hidden) {
      updateReportPreviewOnly();
    }
  }
}

function getPreviewText() {
  return buildReportText({
    teamName: data.name,
    schoolYear: data.schoolYear,
    sessionLabel: data.sessionLabel,
    dateText,
    names: data.names,
    status: data.status,
    reasons: data.reasons,
    config: data.reportConfig,
  });
}

function updateReportPreviewOnly() {
  const preview = $('#reportPreview');
  if (preview) {
    preview.value = getPreviewText();
  }
}

function renderReport(showSection = true) {
  const reportEl = $('#report');
  if (showSection) reportEl.hidden = false;
  if (reportEl.hidden) return;

  const c = computeCounts(data.names, data.status);
  const abs = rowsByCategory(data.names, data.status, data.reasons, 'absent');
  const pre = rowsByCategory(data.names, data.status, data.reasons, 'present');
  const pen = rowsByCategory(data.names, data.status, data.reasons, 'pending');
  const cfg = data.reportConfig;
  const showDobCol = Boolean(cfg.fields.dob);
  const showPhoneCol = Boolean(cfg.fields.phone);
  const baseColCount = 3 + (showDobCol ? 1 : 0) + (showPhoneCol ? 1 : 0);

  const tableRows = (arr, includeReason) =>
    arr.length
      ? arr
          .map(
            (x, idx) => `<tr>
              <td>${idx + 1}</td>
              <td>${esc(x.member.name)}</td>
              ${showDobCol ? `<td>${esc(x.member.dob || '—')}</td>` : ''}
              <td>${esc(x.member.className || '—')}</td>
              ${showPhoneCol ? `<td>${esc(x.member.phone || '—')}</td>` : ''}
              ${includeReason ? `<td>${esc(x.reason || 'Chưa rõ lí do')}</td>` : ''}
            </tr>`
          )
          .join('')
      : `<tr><td colspan="${baseColCount + (includeReason ? 1 : 0)}">Không có.</td></tr>`;

  const previewText = getPreviewText();

  const isPresetNameClassReason =
    cfg.fields.index &&
    cfg.fields.name &&
    !cfg.fields.dob &&
    cfg.fields.className &&
    !cfg.fields.phone &&
    cfg.fields.reason &&
    !cfg.fields.status;
  const isPresetNameReason =
    !cfg.fields.index &&
    cfg.fields.name &&
    !cfg.fields.dob &&
    !cfg.fields.className &&
    !cfg.fields.phone &&
    cfg.fields.reason &&
    !cfg.fields.status;
  const isPresetFull =
    cfg.fields.index &&
    cfg.fields.name &&
    cfg.fields.dob &&
    cfg.fields.className &&
    cfg.fields.phone &&
    cfg.fields.reason &&
    cfg.fields.status;

  reportEl.innerHTML = `
    <div class="report-head">
      <div>
        <h2>✓ Báo cáo điểm danh</h2>
        <p>${esc(data.name)} · ${esc(dateText)}${
    data.sessionLabel ? ' · ' + esc(data.sessionLabel) : ''
  } · Có mặt ${c.present}/${c.total} · Vắng ${c.absent} · Chưa ĐD ${c.pending}</p>
      </div>
      <button type="button" class="btn sm" id="saveHistoryBtn">💾 Lưu buổi này</button>
    </div>

    <div class="classifier-card">
      <div class="classifier-title">
        <span>Phân loại &amp; tùy chỉnh dữ liệu copy</span>
        <div class="preset-row">
          <button type="button" class="preset-btn ${isPresetNameClassReason ? 'active' : ''}" data-preset="name-class-reason">Tên · Lớp · Lí do</button>
          <button type="button" class="preset-btn ${isPresetNameReason ? 'active' : ''}" data-preset="name-reason">Chỉ Tên · Lí do</button>
          <button type="button" class="preset-btn ${isPresetFull ? 'active' : ''}" data-preset="full">Đầy đủ</button>
        </div>
      </div>

      <div class="seg-row" role="group" aria-label="Phân loại trạng thái">
        <button type="button" class="seg-btn ${cfg.category === 'absent' ? 'active' : ''}" data-cat="absent">Vắng (${c.absent})</button>
        <button type="button" class="seg-btn ${cfg.category === 'present' ? 'active' : ''}" data-cat="present">Có mặt (${c.present})</button>
        <button type="button" class="seg-btn ${cfg.category === 'pending' ? 'active' : ''}" data-cat="pending">Chưa ĐD (${c.pending})</button>
        <button type="button" class="seg-btn ${cfg.category === 'all' ? 'active' : ''}" data-cat="all">Tất cả (${c.total})</button>
      </div>

      <div class="field-toggles" role="group" aria-label="Chọn trường thông tin">
        <label class="toggle-pill"><input type="checkbox" data-field="index" ${cfg.fields.index ? 'checked' : ''}> STT</label>
        <label class="toggle-pill"><input type="checkbox" data-field="name" ${cfg.fields.name ? 'checked' : ''}> Họ và tên</label>
        <label class="toggle-pill"><input type="checkbox" data-field="className" ${cfg.fields.className ? 'checked' : ''}> Lớp</label>
        <label class="toggle-pill"><input type="checkbox" data-field="reason" ${cfg.fields.reason ? 'checked' : ''}> Lí do nghỉ</label>
        <label class="toggle-pill"><input type="checkbox" data-field="dob" ${cfg.fields.dob ? 'checked' : ''}> Ngày sinh</label>
        <label class="toggle-pill"><input type="checkbox" data-field="phone" ${cfg.fields.phone ? 'checked' : ''}> SĐT</label>
        <label class="toggle-pill"><input type="checkbox" data-field="status" ${cfg.fields.status ? 'checked' : ''}> Trạng thái</label>
      </div>

      <div class="format-row">
        <div class="format-pills" role="group" aria-label="Định dạng xuất">
          <button type="button" class="filter-chip ${cfg.format === 'text' ? 'active' : ''}" data-fmt="text">Văn bản (Zalo)</button>
          <button type="button" class="filter-chip ${cfg.format === 'tsv' ? 'active' : ''}" data-fmt="tsv">Bảng (Excel/Sheets)</button>
        </div>
        <label class="toggle-pill"><input type="checkbox" id="includeHeaderToggle" ${cfg.includeHeader ? 'checked' : ''}> Kèm tiêu đề</label>
      </div>

      <textarea id="reportPreview" class="preview-box" readonly aria-label="Xem trước nội dung sao chép">${esc(previewText)}</textarea>

      <div class="report-actions">
        <button type="button" class="btn primary" id="copyReportBtn">📋 Copy nội dung đã phân loại</button>
        <button type="button" class="btn" id="downloadCsvBtn">⬇ Xuất CSV buổi điểm danh</button>
      </div>
    </div>

    <details open>
      <summary>✕ DANH SÁCH VẮNG (${c.absent})</summary>
      <div class="names">
        <table class="report-table">
          <thead><tr><th>#</th><th>Họ và tên</th>${showDobCol ? '<th>Ngày sinh</th>' : ''}<th>Lớp</th>${showPhoneCol ? '<th>SĐT</th>' : ''}<th>Lí do nghỉ</th></tr></thead>
          <tbody>${tableRows(abs, true)}</tbody>
        </table>
      </div>
    </details>

    <details>
      <summary>✓ DANH SÁCH CÓ MẶT (${c.present})</summary>
      <div class="names">
        <table class="report-table">
          <thead><tr><th>#</th><th>Họ và tên</th>${showDobCol ? '<th>Ngày sinh</th>' : ''}<th>Lớp</th>${showPhoneCol ? '<th>SĐT</th>' : ''}</tr></thead>
          <tbody>${tableRows(pre, false)}</tbody>
        </table>
      </div>
    </details>

    <details>
      <summary>○ CHƯA ĐIỂM DANH (${c.pending})</summary>
      <div class="names">
        <table class="report-table">
          <thead><tr><th>#</th><th>Họ và tên</th>${showDobCol ? '<th>Ngày sinh</th>' : ''}<th>Lớp</th>${showPhoneCol ? '<th>SĐT</th>' : ''}</tr></thead>
          <tbody>${tableRows(pen, false)}</tbody>
        </table>
      </div>
    </details>

    <div class="trend-card" id="trendChartContainer"></div>
  `;

  reportEl.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.onclick = () => {
      data.reportConfig.category = btn.dataset.cat;
      save();
      renderReport(false);
    };
  });

  reportEl.querySelectorAll('[data-field]').forEach((chk) => {
    chk.onchange = () => {
      const key = chk.dataset.field;
      data.reportConfig.fields[key] = chk.checked;
      if (!Object.values(data.reportConfig.fields).some(Boolean)) {
        data.reportConfig.fields.name = true;
        chk.checked = true;
      }
      save();
      renderReport(false);
    };
  });

  reportEl.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.onclick = () => {
      data.reportConfig.format = btn.dataset.fmt;
      save();
      renderReport(false);
    };
  });

  reportEl.querySelector('#includeHeaderToggle').onchange = (e) => {
    data.reportConfig.includeHeader = e.target.checked;
    save();
    updateReportPreviewOnly();
  };

  reportEl.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.onclick = () => {
      const p = btn.dataset.preset;
      if (p === 'name-class-reason') {
        data.reportConfig.fields = {
          index: true,
          name: true,
          dob: false,
          className: true,
          phone: false,
          reason: true,
          status: false,
        };
      } else if (p === 'name-reason') {
        data.reportConfig.fields = {
          index: false,
          name: true,
          dob: false,
          className: false,
          phone: false,
          reason: true,
          status: false,
        };
      } else if (p === 'full') {
        data.reportConfig.fields = {
          index: true,
          name: true,
          dob: true,
          className: true,
          phone: true,
          reason: true,
          status: true,
        };
      }
      save();
      renderReport(false);
    };
  });

  reportEl.querySelector('#copyReportBtn').onclick = () => {
    writeClip(getPreviewText(), 'Đã sao chép nội dung báo cáo');
  };

  reportEl.querySelector('#downloadCsvBtn').onclick = downloadCsv;
  reportEl.querySelector('#saveHistoryBtn').onclick = saveCurrentSessionToHistory;

  const trendData = buildMonthlyAttendanceTrend(data.history, data);
  renderMonthlyTrendChart(reportEl.querySelector('#trendChartContainer'), trendData);
}

function writeClip(text, okMsg) {
  const preview = $('#reportPreview');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast('✓ ' + okMsg))
      .catch(() => fallbackCopy(preview, text, okMsg));
  } else {
    fallbackCopy(preview, text, okMsg);
  }
}

function fallbackCopy(textareaEl, text, okMsg) {
  if (textareaEl) {
    textareaEl.focus();
    textareaEl.select();
    try {
      const ok = document.execCommand('copy');
      if (ok) return toast('✓ ' + okMsg);
    } catch {
      // ignore
    }
  }
  toast('Hãy bôi đen ô xem trước và bấm Ctrl+C để sao chép');
}

function downloadCsv() {
  if (!data.names.length) return toast('Chưa có dữ liệu để xuất file');
  const csv = buildSessionCsvContent({
    names: data.names,
    status: data.status,
    reasons: data.reasons,
    fields: data.reportConfig.fields,
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `diem-danh-buoi-hoc-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('✓ Đã xuất file CSV buổi điểm danh');
}

function saveCurrentSessionToHistory() {
  if (!data.names.length) return toast('Chưa có thành viên để lưu buổi điểm danh');
  const snapshot = createHistorySnapshot(data, dateText);
  data.history = [snapshot, ...data.history].slice(0, 40);
  save();
  renderHeader();
  toast('✓ Đã lưu buổi điểm danh vào lịch sử');
}

function openModal() {
  uiState.editingMemberIndex = -1;
  renderMembers();
  $('#modal').classList.add('open');
  if (uiState.activeTab === 'single') $('#singleName').focus();
}

function closeModal() {
  $('#modal').classList.remove('open');
  uiState.editingMemberIndex = -1;
}

function switchTab(tab) {
  uiState.activeTab = tab;
  $('#singleTab').classList.toggle('active', tab === 'single');
  $('#bulkTab').classList.toggle('active', tab === 'bulk');
  $('#backupTab').classList.toggle('active', tab === 'backup');

  $('#singleTab').setAttribute('aria-selected', String(tab === 'single'));
  $('#bulkTab').setAttribute('aria-selected', String(tab === 'bulk'));
  $('#backupTab').setAttribute('aria-selected', String(tab === 'backup'));

  $('#singlePanel').hidden = tab !== 'single';
  $('#bulkPanel').hidden = tab !== 'bulk';
  $('#backupPanel').hidden = tab !== 'backup';

  if (tab === 'single') $('#singleName').focus();
  if (tab === 'bulk') $('#bulk').focus();
}

function renderMembers() {
  $('#memberCountLabel').textContent = `Danh sách hiện tại (${data.names.length})`;
  $('#clearAllMembersBtn').hidden = data.names.length === 0;

  const container = $('#members');
  if (!data.names.length) {
    container.innerHTML = '<div class="empty">Chưa có thành viên.</div>';
    return;
  }

  container.innerHTML = data.names
    .map((m, i) => {
      const name = memberName(m);
      const info = memberInfo(m);
      const isEditing = uiState.editingMemberIndex === i;

      return `
        <div class="member-row" data-member-idx="${i}">
          <em>${String(i + 1).padStart(2, '0')}</em>
          <div style="flex:1;min-width:0">
            <b>${esc(name)}</b>
            ${info ? `<div class="member-meta">${esc(info)}</div>` : ''}
          </div>
          <div class="member-row-actions">
            <button type="button" class="edit-btn" data-edit="${i}" aria-label="Sửa ${esc(name)}">✎</button>
            <button type="button" class="remove" data-remove="${i}" aria-label="Xóa ${esc(name)}">×</button>
          </div>
          ${
            isEditing
              ? `<div class="inline-member-edit">
                  <div class="input-grid-2">
                    <input class="input" data-edit-name="${i}" value="${esc(name)}" placeholder="Họ và tên *" aria-label="Sửa họ tên" />
                    <input class="input" data-edit-class="${i}" value="${esc(m.className || '')}" placeholder="Lớp" aria-label="Sửa lớp" />
                    <input class="input" data-edit-dob="${i}" value="${esc(m.dob || '')}" placeholder="Ngày sinh" aria-label="Sửa ngày sinh" />
                    <input class="input" data-edit-phone="${i}" value="${esc(m.phone || '')}" placeholder="SĐT" aria-label="Sửa số điện thoại" />
                  </div>
                  <div class="sheet-actions" style="margin-top:0">
                    <button type="button" class="btn sm" data-edit-cancel="${i}">Hủy</button>
                    <button type="button" class="btn sm primary" data-edit-save="${i}">✓ Lưu</button>
                  </div>
                </div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.edit);
      uiState.editingMemberIndex = uiState.editingMemberIndex === idx ? -1 : idx;
      renderMembers();
      if (uiState.editingMemberIndex === idx) {
        container.querySelector(`[data-edit-name="${idx}"]`)?.focus();
      }
    };
  });

  container.querySelectorAll('[data-edit-cancel]').forEach((btn) => {
    btn.onclick = () => {
      uiState.editingMemberIndex = -1;
      renderMembers();
    };
  });

  container.querySelectorAll('[data-edit-save]').forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.editSave);
      const nameVal = container.querySelector(`[data-edit-name="${idx}"]`).value;
      const dobVal = container.querySelector(`[data-edit-dob="${idx}"]`).value;
      const classVal = container.querySelector(`[data-edit-class="${idx}"]`).value;
      const phoneVal = container.querySelector(`[data-edit-phone="${idx}"]`).value;
      const res = updateMemberAt(data.names, idx, {
        name: nameVal,
        dob: dobVal,
        className: classVal,
        phone: phoneVal,
      });
      if (!res.ok) return toast(res.error);
      data.names = res.names;
      uiState.editingMemberIndex = -1;
      save();
      render();
      renderMembers();
      toast('✓ Đã cập nhật thông tin thành viên');
    };
  });

  container.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.onclick = async () => {
      const idx = Number(btn.dataset.remove);
      const targetName = memberName(data.names[idx]);
      const ok = await askConfirm({
        title: 'Xóa thành viên',
        message: `Bạn có chắc muốn xóa “${targetName}” khỏi danh sách đội tuyển?`,
        confirmText: 'Xóa',
        danger: true,
      });
      if (!ok) return;

      const prevNames = data.names.slice();
      const prevStatus = { ...data.status };
      const prevReasons = { ...data.reasons };

      const next = removeMemberAt(data.names, data.status, data.reasons, idx);
      data.names = next.names;
      data.status = next.status;
      data.reasons = next.reasons;
      if (uiState.editingMemberIndex === idx) uiState.editingMemberIndex = -1;
      save();
      render();
      renderMembers();
      toast(`Đã xóa ${targetName}`, () => {
        data.names = prevNames;
        data.status = prevStatus;
        data.reasons = prevReasons;
        save();
        render();
        renderMembers();
      });
    };
  });
}

function addOne() {
  const name = $('#singleName').value.trim();
  const dob = $('#singleDob').value.trim();
  const className = $('#singleClass').value.trim();
  const phone = $('#singlePhone').value.trim();
  if (!name) return toast('Hãy nhập tên thành viên');

  const res = addMembers(data.names, [{ name, dob, className, phone }]);
  data.names = res.names;
  save();
  render();
  renderMembers();

  $('#singleName').value = '';
  $('#singleDob').value = '';
  $('#singleClass').value = '';
  $('#singlePhone').value = '';
  toast(res.added ? `✓ Đã thêm ${name}` : 'Tên này đã có trong danh sách');
  $('#singleName').focus();
}

function addBulk() {
  const raw = $('#bulk').value;
  const arr = cleanLines(raw);
  if (!arr.length) return toast('Chưa có dữ liệu hợp lệ để thêm');

  const res = addMembers(data.names, arr);
  data.names = res.names;
  $('#bulk').value = '';
  save();
  render();
  renderMembers();
  toast(`✓ Thêm ${res.added} người${res.dupe ? ' · bỏ qua ' + res.dupe + ' tên trùng' : ''}`);
}

function openHistoryModal() {
  renderHistoryList();
  $('#historyModal').classList.add('open');
}

function closeHistoryModal() {
  $('#historyModal').classList.remove('open');
}

function renderHistoryList() {
  const listEl = $('#historyList');
  if (!data.history.length) {
    listEl.innerHTML =
      '<div class="empty">Chưa có buổi điểm danh nào được lưu. Bấm “💾 Lưu buổi này” trong phần Báo cáo hoặc nút Lưu bên trên.</div>';
    return;
  }

  listEl.innerHTML = data.history
    .map((h) => {
      const absents = (h.entries || []).filter((e) => e.status === 'absent');
      const absentText = absents.length
        ? absents
            .map(
              (e, idx) =>
                `${idx + 1}. ${esc(e.name)}${e.className ? ` (${esc(e.className)})` : ''}${
                  e.reason ? ` — ${esc(e.reason)}` : ''
                }`
            )
            .join('<br>')
        : 'Không có thành viên vắng.';

      return `
        <article class="history-item" data-hist-id="${esc(h.id)}">
          <div class="history-top">
            <div>
              <b>${esc(h.dateText)}${h.sessionLabel ? ' · ' + esc(h.sessionLabel) : ''}</b>
              <div class="history-meta">${esc(h.teamName)} · Có mặt ${h.counts?.present ?? 0}/${
        h.counts?.total ?? 0
      } · Vắng ${h.counts?.absent ?? 0}</div>
            </div>
            <button type="button" class="remove" data-hist-del="${esc(h.id)}" aria-label="Xóa bản lưu này">×</button>
          </div>
          <div class="history-absents">${absentText}</div>
          <div class="history-actions">
            <button type="button" class="btn sm" data-hist-copy="${esc(h.id)}">📋 Copy danh sách vắng</button>
            <button type="button" class="btn sm" data-hist-restore="${esc(h.id)}">↺ Khôi phục trạng thái</button>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-hist-copy]').forEach((btn) => {
    btn.onclick = () => {
      const item = data.history.find((h) => h.id === btn.dataset.histCopy);
      if (!item) return;
      const fakeNames = (item.entries || []).map((e) => ({
        name: e.name,
        dob: e.dob || '',
        className: e.className || '',
      }));
      const fakeStatus = {};
      const fakeReasons = {};
      (item.entries || []).forEach((e, idx) => {
        if (e.status === 'present' || e.status === 'absent') fakeStatus[idx] = e.status;
        if (e.reason) fakeReasons[idx] = e.reason;
      });
      const text = buildReportText({
        teamName: item.teamName,
        schoolYear: item.schoolYear,
        sessionLabel: item.sessionLabel,
        dateText: item.dateText,
        names: fakeNames,
        status: fakeStatus,
        reasons: fakeReasons,
        config: { ...data.reportConfig, category: 'absent' },
      });
      writeClip(text, 'Đã sao chép báo cáo đã lưu');
    };
  });

  listEl.querySelectorAll('[data-hist-restore]').forEach((btn) => {
    btn.onclick = async () => {
      const item = data.history.find((h) => h.id === btn.dataset.histRestore);
      if (!item) return;
      const ok = await askConfirm({
        title: 'Khôi phục buổi điểm danh',
        message: 'Thay thế danh sách và trạng thái hiện tại bằng bản lưu này?',
        confirmText: 'Khôi phục',
        danger: false,
      });
      if (!ok) return;

      data.name = item.teamName || data.name;
      data.schoolYear = item.schoolYear ?? data.schoolYear;
      data.sessionLabel = item.sessionLabel || '';
      data.names = (item.entries || []).map((e) => ({
        name: e.name,
        dob: e.dob || '',
        className: e.className || '',
      }));
      data.status = {};
      data.reasons = {};
      (item.entries || []).forEach((e, idx) => {
        if (e.status === 'present' || e.status === 'absent') data.status[idx] = e.status;
        if (e.reason) data.reasons[idx] = e.reason;
      });
      save();
      renderHeader();
      render();
      closeHistoryModal();
      toast('✓ Đã khôi phục buổi điểm danh');
    };
  });

  listEl.querySelectorAll('[data-hist-del]').forEach((btn) => {
    btn.onclick = () => {
      data.history = data.history.filter((h) => h.id !== btn.dataset.histDel);
      save();
      renderHeader();
      renderHistoryList();
      toast('Đã xóa bản lưu');
    };
  });
}

function openTopEdit() {
  $('#topTeamName').value = data.name;
  $('#topSchoolYear').value = data.schoolYear || '';
  $('#topSessionLabel').value = data.sessionLabel || '';
  $('#teamEdit').hidden = false;
  $('#topTeamName').focus();
}

function cancelTopEdit() {
  $('#teamEdit').hidden = true;
}

function saveTopEdit() {
  const name = $('#topTeamName').value.trim();
  const schoolYear = $('#topSchoolYear').value.trim();
  const sessionLabel = $('#topSessionLabel').value.trim();
  if (!name) return toast('Hãy nhập tên đội tuyển');

  data.name = name;
  data.schoolYear = schoolYear;
  data.sessionLabel = sessionLabel;
  save();
  renderHeader();
  if (!$('#report').hidden) renderReport(false);
  $('#teamEdit').hidden = true;
  toast('✓ Đã cập nhật thông tin đội tuyển');
}

function exportJsonBackup() {
  const payload = JSON.stringify(data, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `doituyenvan-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('✓ Đã tải file sao lưu JSON');
}

function importJsonBackup(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      data = normalizeState(parsed);
      save();
      applyTheme();
      renderHeader();
      render();
      renderMembers();
      toast('✓ Đã khôi phục dữ liệu từ file sao lưu');
    } catch {
      toast('File sao lưu không hợp lệ');
    }
  };
  reader.readAsText(file);
}

// Event bindings
$('#manage').onclick = openModal;
$('#close').onclick = closeModal;
$('#close2').onclick = closeModal;
$('#close3').onclick = closeModal;
$('#close4').onclick = closeModal;

$('#modal').onclick = (e) => {
  if (e.target === $('#modal')) closeModal();
};

$('#historyBtn').onclick = openHistoryModal;
$('#historyClose').onclick = closeHistoryModal;
$('#historyModal').onclick = (e) => {
  if (e.target === $('#historyModal')) closeHistoryModal();
};
$('#historySaveNow').onclick = () => {
  saveCurrentSessionToHistory();
  renderHistoryList();
};

$('#confirmCancel').onclick = () => closeConfirm(false);
$('#confirmOk').onclick = () => closeConfirm(true);
$('#confirmModal').onclick = (e) => {
  if (e.target === $('#confirmModal')) closeConfirm(false);
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('#confirmModal').classList.contains('open')) closeConfirm(false);
    else if ($('#historyModal').classList.contains('open')) closeHistoryModal();
    else if ($('#modal').classList.contains('open')) closeModal();
  }
});

$('#editTeamInfo').onclick = openTopEdit;
$('#saveTopEdit').onclick = saveTopEdit;
$('#cancelTopEdit').onclick = cancelTopEdit;
$('#topTeamName').onkeydown = (e) => {
  if (e.key === 'Enter') saveTopEdit();
};
$('#topSchoolYear').onkeydown = (e) => {
  if (e.key === 'Enter') saveTopEdit();
};
$('#topSessionLabel').onkeydown = (e) => {
  if (e.key === 'Enter') saveTopEdit();
};

$('#singleTab').onclick = () => switchTab('single');
$('#bulkTab').onclick = () => switchTab('bulk');
$('#backupTab').onclick = () => switchTab('backup');

$('#addOne').onclick = addOne;
[$('#singleName'), $('#singleDob'), $('#singleClass'), $('#singlePhone')].forEach((input) => {
  input.onkeydown = (e) => {
    if (e.key === 'Enter') addOne();
  };
});
$('#addBulk').onclick = addBulk;

$('#clearAllMembersBtn').onclick = async () => {
  const ok = await askConfirm({
    title: 'Xóa toàn bộ danh sách',
    message: `Xóa tất cả ${data.names.length} thành viên khỏi đội tuyển? Bạn có thể bấm Hoàn tác ngay sau đó.`,
    confirmText: 'Xóa tất cả',
    danger: true,
  });
  if (!ok) return;

  const prevNames = data.names.slice();
  const prevStatus = { ...data.status };
  const prevReasons = { ...data.reasons };

  data.names = [];
  data.status = {};
  data.reasons = {};
  save();
  render();
  renderMembers();
  toast('Đã xóa toàn bộ thành viên', () => {
    data.names = prevNames;
    data.status = prevStatus;
    data.reasons = prevReasons;
    save();
    render();
    renderMembers();
  });
};

$('#exportJsonBtn').onclick = exportJsonBackup;
$('#importJsonInput').onchange = (e) => {
  importJsonBackup(e.target.files?.[0]);
  e.target.value = '';
};

$('#search').oninput = render;
$('#searchClear').onclick = () => {
  $('#search').value = '';
  render();
  $('#search').focus();
};

$('#classFilter').onchange = (e) => {
  uiState.classFilter = e.target.value;
  render();
};

$('#statPresentBtn').onclick = () => {
  uiState.statusFilter = uiState.statusFilter === 'present' ? 'all' : 'present';
  render();
};
$('#statAbsentBtn').onclick = () => {
  uiState.statusFilter = uiState.statusFilter === 'absent' ? 'all' : 'absent';
  render();
};
$('#statPendingBtn').onclick = () => {
  uiState.statusFilter = uiState.statusFilter === 'pending' ? 'all' : 'pending';
  render();
};

$('#reportBtn').onclick = () => {
  renderReport(true);
  $('#report').scrollIntoView({ behavior: 'smooth' });
};

$('#all').onclick = () => {
  if (!data.names.length) return toast('Chưa có thành viên');
  const prevStatus = { ...data.status };
  let count = 0;
  data.names.forEach((_, i) => {
    if (!data.status[i]) {
      data.status[i] = 'present';
      count++;
    }
  });
  if (!count) return toast('Tất cả thành viên đã được điểm danh');
  save();
  render();
  renderReport(true);
  toast(`✓ Đã đánh dấu ${count} người chưa điểm danh là có mặt`, () => {
    data.status = prevStatus;
    save();
    render();
  });
};

$('#reset').onclick = async () => {
  const hasAny = Object.keys(data.status).length > 0 || Object.keys(data.reasons).length > 0;
  if (!hasAny) return toast('Chưa có trạng thái điểm danh nào để đặt lại');

  const ok = await askConfirm({
    title: 'Đặt lại điểm danh',
    message: 'Đặt lại toàn bộ trạng thái có mặt, vắng và lí do nghỉ của buổi này?',
    confirmText: 'Đặt lại',
    danger: true,
  });
  if (!ok) return;

  const prevStatus = { ...data.status };
  const prevReasons = { ...data.reasons };
  data.status = {};
  data.reasons = {};
  save();
  $('#report').hidden = true;
  render();
  toast('Đã đặt lại điểm danh', () => {
    data.status = prevStatus;
    data.reasons = prevReasons;
    save();
    render();
  });
};

$('#theme').onclick = () => {
  data.theme = data.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  save();
};

// Initial boot
save();
applyTheme();
renderHeader();
render();
