// Chống CSV injection (ô bắt đầu bằng = + - @) + escape dấu " , xuống dòng
function cell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(columns, rows) {
  const head = columns.map((c) => cell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(c.value(r))).join(','));
  return '\uFEFF' + [head, ...body].join('\r\n'); // BOM để Excel đọc đúng tiếng Việt
}

export { toCsv };
