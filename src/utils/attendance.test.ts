import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMemberLine,
  cleanLines,
  addMembers,
  removeMemberAt,
  updateMemberAt,
  computeCounts,
  getUniqueClasses,
  filterMembers,
  formatMemberExportLine,
  buildReportText,
  buildCsvContent,
  buildSessionCsvContent,
  buildMonthlyAttendanceTrend,
  createHistorySnapshot,
} from './attendance.js';

test('parseMemberLine and cleanLines handle messy space/tab/wrapped copies cleanly without creating class-only phantom rows', () => {
  const messyPaste = [
    'STT\tHọ và tên\tNgày sinh\tLớp\tSĐT',
    'Phùng Gia Huy 04/01/2011 10B4',
    '0819572314',
    'Lê Hạnh Dung 26/11/2011 10B4',
    '979339036',
    'Phạm Vũ Khôi Nguyên 08/08/2011 10B7 349654638',
    'Đinh Thuỳ Chi 27/9/2011 10B4',
    '828827911',
    '10B4',
    '01\tLê Minh C\t12/04/2010\t10C2\t0912345678',
  ].join('\n');

  const parsed = cleanLines(messyPaste);
  assert.equal(parsed.length, 5);
  assert.deepEqual(parsed[0], {
    name: 'Phùng Gia Huy',
    dob: '04/01/2011',
    className: '10B4',
    phone: '0819572314',
  });
  assert.deepEqual(parsed[1], {
    name: 'Lê Hạnh Dung',
    dob: '26/11/2011',
    className: '10B4',
    phone: '979339036',
  });
  assert.deepEqual(parsed[2], {
    name: 'Phạm Vũ Khôi Nguyên',
    dob: '08/08/2011',
    className: '10B7',
    phone: '349654638',
  });
  assert.deepEqual(parsed[3], {
    name: 'Đinh Thuỳ Chi',
    dob: '27/9/2011',
    className: '10B4',
    phone: '828827911',
  });
  assert.deepEqual(parsed[4], {
    no: '01',
    name: 'Lê Minh C',
    dob: '12/04/2010',
    className: '10C2',
    phone: '0912345678',
  });
});

test('parseMemberLine handles 1 and 2 columns cleanly', () => {
  assert.deepEqual(parseMemberLine('Nguyễn Văn A'), {
    name: 'Nguyễn Văn A',
    dob: '',
    className: '',
    phone: '',
  });
  assert.deepEqual(parseMemberLine('Trần Thị B\t10A1'), {
    name: 'Trần Thị B',
    dob: '',
    className: '10A1',
    phone: '',
  });
  assert.equal(parseMemberLine('   '), null);
});

test('addMembers deduplicates case-insensitively and preserves existing members', () => {
  const existing = [{ name: 'Nguyễn An', dob: '', className: '10A1' }];
  const incoming = cleanLines('nguyễn an\nPhạm Bình\t10A2');
  const res = addMembers(existing, incoming);
  assert.equal(res.added, 1);
  assert.equal(res.dupe, 1);
  assert.equal(res.names.length, 2);
  assert.equal(res.names[1].className, '10A2');
});

test('removeMemberAt shifts both status and reasons indices', () => {
  const names = [
    { name: 'A', dob: '', className: '10A1' },
    { name: 'B', dob: '', className: '10A2' },
    { name: 'C', dob: '', className: '10A1' },
  ];
  const status = { 0: 'present', 1: 'absent', 2: 'absent' };
  const reasons = { 1: 'Ốm', 2: 'Có phép' };

  const res = removeMemberAt(names, status, reasons, 1);
  assert.deepEqual(
    res.names.map((x) => x.name),
    ['A', 'C']
  );
  assert.deepEqual(res.status, { 0: 'present', 1: 'absent' });
  assert.deepEqual(res.reasons, { 1: 'Có phép' });
});

test('updateMemberAt validates empty names and duplicates', () => {
  const names = [
    { name: 'Nguyễn An', dob: '', className: '10A1' },
    { name: 'Trần Bình', dob: '', className: '10A2' },
  ];
  assert.equal(updateMemberAt(names, 0, { name: '  ' }).ok, false);
  assert.equal(updateMemberAt(names, 0, { name: 'trần bình' }).ok, false);
  const okRes = updateMemberAt(names, 0, { name: 'Nguyễn An Khang', dob: '01/01/2010', className: '10A3' });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.names[0].className, '10A3');
});

test('filterMembers supports Vietnamese accent-insensitive search, status, and class filter', () => {
  const names = [
    { name: 'Nguyễn Ánh Dương', dob: '', className: '10A1' },
    { name: 'Trần Bảo Châu', dob: '', className: '10A2' },
    { name: 'Lê Minh Quân', dob: '', className: '10A1' },
  ];
  const status = { 0: 'present', 1: 'absent' };
  const reasons = { 1: 'Đau bụng có phép' };

  assert.deepEqual(getUniqueClasses(names), ['10A1', '10A2']);
  assert.equal(filterMembers(names, status, reasons, { query: 'anh duong' }).length, 1);
  assert.equal(filterMembers(names, status, reasons, { query: 'dau bung' }).length, 1);
  assert.equal(filterMembers(names, status, reasons, { statusFilter: 'pending' }).length, 1);
  assert.equal(filterMembers(names, status, reasons, { classFilter: '10A1' }).length, 2);
});

test('computeCounts calculates totals accurately', () => {
  const counts = computeCounts([{}, {}, {}, {}], { 0: 'present', 1: 'absent', 2: 'present' });
  assert.deepEqual(counts, { total: 4, present: 2, absent: 1, pending: 1, done: 3, percent: 75 });
});

test('formatMemberExportLine & buildReportText classify fields as requested (only name, class, reason)', () => {
  const names = [
    { name: 'Nguyễn An', dob: '10/02/2010', className: '10A1' },
    { name: 'Lê Hoa', dob: '22/08/2010', className: '10A2' },
  ];
  const status = { 0: 'present', 1: 'absent' };
  const reasons = { 1: 'Có phép - Ốm' };

  const text = buildReportText({
    teamName: 'Đội tuyển Văn 10',
    schoolYear: '2026–2027',
    sessionLabel: 'Chiều T3',
    dateText: 'Thứ Ba, 25/11/2026',
    names,
    status,
    reasons,
    config: {
      category: 'absent',
      format: 'text',
      includeHeader: false,
      fields: {
        index: true,
        name: true,
        dob: false,
        className: true,
        reason: true,
        status: false,
      },
    },
  });

  assert.equal(text, '1. Lê Hoa - 10A2 — Lí do: Có phép - Ốm');

  const onlyNameReason = formatMemberExportLine(
    { member: names[1], status: 'absent', reason: 'Việc gia đình' },
    1,
    { index: false, name: true, dob: false, className: false, reason: true, status: false },
    'text'
  );
  assert.equal(onlyNameReason, 'Lê Hoa — Lí do: Việc gia đình');

  const tsv = buildReportText({
    teamName: 'Đội tuyển Văn 10',
    schoolYear: '2026–2027',
    sessionLabel: '',
    dateText: '25/11/2026',
    names,
    status,
    reasons,
    config: {
      category: 'absent',
      format: 'tsv',
      includeHeader: true,
      fields: { index: false, name: true, dob: false, className: true, reason: true, status: false },
    },
  });
  assert.equal(tsv, 'Họ và tên\tLớp\tLí do nghỉ\nLê Hoa\t10A2\tCó phép - Ốm');
});

test('buildCsvContent escapes quotes and includes UTF-8 BOM', () => {
  const csv = buildCsvContent({
    names: [{ name: 'Nguyễn "An"', dob: '', className: '10A1' }],
    status: { 0: 'absent' },
    reasons: { 0: 'Bận, có phép' },
    category: 'absent',
    fields: { index: true, name: true, dob: false, className: true, status: true, reason: true },
  });
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Nguyễn ""An"""'));
  assert.ok(csv.includes('"Bận, có phép"'));
});

test('buildSessionCsvContent exports Name, Class, Status, and Reason for absence for all members', () => {
  const csv = buildSessionCsvContent({
    names: [
      { name: 'Nguyễn Minh Anh', dob: '12/05/2010', className: '10A1' },
      { name: 'Trần Bảo Châu', dob: '', className: '10A2' },
      { name: 'Phạm Thu Hà', dob: '', className: '10A3' },
    ],
    status: { 0: 'present', 1: 'absent' },
    reasons: { 0: 'Ignored', 1: 'Ốm, có phép' },
  });
  assert.ok(csv.startsWith('\uFEFFName,Class,Status,Reason for absence\r\n'));
  const rows = csv.slice(1).split('\r\n');
  assert.equal(rows.length, 4);
  assert.equal(rows[1], 'Nguyễn Minh Anh,10A1,Present,');
  assert.equal(rows[2], 'Trần Bảo Châu,10A2,Absent,"Ốm, có phép"');
  assert.equal(rows[3], 'Phạm Thu Hà,10A3,Pending,');
});

test('buildMonthlyAttendanceTrend builds 30-day series combining history and live session', () => {
  const now = new Date(2026, 10, 25, 10, 0, 0);
  const history = [
    {
      savedAt: new Date(2026, 10, 20, 9, 0, 0).toISOString(),
      counts: { total: 4, present: 3, absent: 1, pending: 0 },
    },
    {
      savedAt: new Date(2026, 10, 23, 9, 0, 0).toISOString(),
      counts: { total: 4, present: 4, absent: 0, pending: 0 },
    },
  ];
  const current = {
    names: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
    status: { 0: 'present', 1: 'absent' },
  };

  const trend = buildMonthlyAttendanceTrend(history, current, now, 30);
  assert.equal(trend.days.length, 30);
  assert.equal(trend.summary.recordedDays, 3);
  assert.equal(trend.summary.totalPresent, 8);
  assert.equal(trend.summary.totalAbsent, 2);
  assert.equal(trend.summary.avgPresentRate, 80);
  assert.equal(trend.summary.avgAbsentRate, 20);
  const today = trend.days[trend.days.length - 1];
  assert.equal(today.dateKey, '2026-11-25');
  assert.equal(today.presentRate, 50);
  assert.equal(today.absentRate, 50);
});

test('createHistorySnapshot captures counts and entries cleanly', () => {
  const snap = createHistorySnapshot(
    {
      name: 'Đội tuyển Văn 10',
      schoolYear: '2026–2027',
      sessionLabel: 'Sáng T7',
      names: [{ name: 'A', dob: '', className: '10A1' }],
      status: { 0: 'absent' },
      reasons: { 0: 'Ốm' },
    },
    'Thứ Bảy, 29/11/2026'
  );
  assert.equal(snap.counts.absent, 1);
  assert.equal(snap.entries[0].reason, 'Ốm');
  assert.equal(snap.sessionLabel, 'Sáng T7');
});
