/**
 * Lapisan akses data generik di atas Google Sheet.
 * Semua nilai ditulis sebagai teks (format '@') agar tanggal/jam tidak dikonversi otomatis.
 */

var DB_CACHE_ = {};
var SHEET_CHECKED_ = {};

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh && SCHEMA[name]) {
    // Sheet baru (fitur tambahan) dibuat otomatis tanpa perlu menjalankan setup() ulang.
    sh = ss_().insertSheet(name);
    sh.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
    if (sh.getMaxRows() > 1) sh.getRange(2, 1, sh.getMaxRows() - 1, SCHEMA[name].length).setNumberFormat('@');
  }
  if (!sh) throw new Error('Sheet "' + name + '" tidak ditemukan. Jalankan setup() terlebih dahulu.');
  if (SCHEMA[name] && !SHEET_CHECKED_[name]) {
    // Kolom baru di SCHEMA ditambahkan otomatis ke header sheet lama (sekali per eksekusi).
    SHEET_CHECKED_[name] = true;
    var lastCol = sh.getLastColumn();
    var existing = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var missing = SCHEMA[name].filter(function (h) { return existing.indexOf(h) < 0; });
    if (missing.length) {
      sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold').setBackground('#e8eef7');
      if (sh.getMaxRows() > 1) sh.getRange(2, existing.length + 1, sh.getMaxRows() - 1, missing.length).setNumberFormat('@');
      delete DB_CACHE_[name];
    }
  }
  return sh;
}

/** Normalisasi nilai sel (jika sel diedit manual dan berubah menjadi Date/number/boolean). */
function cellToString_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    if (v.getFullYear() <= 1900) return Utilities.formatDate(v, TZ, 'HH:mm');
    var hm = Utilities.formatDate(v, TZ, 'HH:mm');
    var d = Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
    return hm === '00:00' ? d : d + ' ' + hm;
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

/** Ambil semua baris sebagai array objek. Setiap objek punya properti _row (nomor baris sheet). */
function dbAll_(name) {
  if (DB_CACHE_[name]) return DB_CACHE_[name];
  var sh = sheet_(name);
  var values = sh.getDataRange().getValues();
  var headers = values[0].map(String);
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (r.join('') === '') continue;
    var o = { _row: i + 1 };
    for (var j = 0; j < headers.length; j++) {
      if (headers[j]) o[headers[j]] = cellToString_(r[j]);
    }
    rows.push(o);
  }
  DB_CACHE_[name] = rows;
  return rows;
}

function dbHeaders_(name) {
  var sh = sheet_(name);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}

function dbFind_(name, id) {
  var rows = dbAll_(name);
  for (var i = 0; i < rows.length; i++) if (rows[i].id === String(id)) return rows[i];
  return null;
}

function dbWhere_(name, fn) {
  return dbAll_(name).filter(fn);
}

function rowFromObj_(headers, obj) {
  return headers.map(function (h) {
    var v = obj[h];
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return String(v);
  });
}

function dbInsert_(name, obj) {
  var sh = sheet_(name);
  var headers = dbHeaders_(name);
  if (!obj.id) obj.id = genId_(name.substring(0, 2).toUpperCase());
  var row = rowFromObj_(headers, obj);
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, headers.length).setNumberFormat('@').setValues([row]);
  delete DB_CACHE_[name];
  obj._row = r;
  return obj;
}

/** Update baris berdasarkan id dengan patch (hanya kolom yang ada di header). */
function dbUpdate_(name, id, patch) {
  var cur = dbFind_(name, id);
  if (!cur) throw new Error('Data tidak ditemukan (' + name + ' ' + id + ')');
  var headers = dbHeaders_(name);
  var merged = {};
  headers.forEach(function (h) { merged[h] = cur[h]; });
  Object.keys(patch).forEach(function (k) {
    if (headers.indexOf(k) >= 0 && k !== 'id') merged[k] = patch[k];
  });
  merged.id = cur.id;
  var row = rowFromObj_(headers, merged);
  sheet_(name).getRange(cur._row, 1, 1, headers.length).setNumberFormat('@').setValues([row]);
  delete DB_CACHE_[name];
  merged._row = cur._row;
  return merged;
}

function dbDelete_(name, id) {
  var cur = dbFind_(name, id);
  if (!cur) return false;
  sheet_(name).deleteRow(cur._row);
  delete DB_CACHE_[name];
  return true;
}

function genId_(prefix) {
  return (prefix || 'ID') + '-' + Date.now().toString(36).toUpperCase() +
    ('00' + Math.floor(Math.random() * 46656).toString(36).toUpperCase()).slice(-3);
}

/** Hapus properti internal (diawali _) sebelum dikirim ke client. */
function clean_(o) {
  var c = {};
  Object.keys(o).forEach(function (k) { if (k.charAt(0) !== '_') c[k] = o[k]; });
  return c;
}

/** Baris yang diarsipkan (dihapus tetapi disimpan karena punya riwayat). */
function isArchived_(row) { return !!(row && row.deleted_at); }

function bool_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE' || String(v) === '1';
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

/* ===================== Utilitas tanggal (WITA) ===================== */

/** 'yyyy-MM-dd HH:mm' (WITA) -> Date */
function parseDT_(s) {
  if (!s) return null;
  var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00' + TZ_OFFSET);
}

function fmtDT_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm'); }
function fmtDate_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function nowStr_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function todayStr_() { return fmtDate_(new Date()); }

/** 'yyyy-MM-dd' + n hari -> 'yyyy-MM-dd' */
function addDays_(dateStr, n) {
  var d = new Date(dateStr + 'T12:00:00' + TZ_OFFSET);
  d.setTime(d.getTime() + n * 86400000);
  return fmtDate_(d);
}

/** Hari dalam minggu: 1=Senin ... 7=Minggu */
function dayOfWeek_(dateStr) {
  return Number(Utilities.formatDate(new Date(dateStr + 'T12:00:00' + TZ_OFFSET), TZ, 'u'));
}

function isTime_(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || '')); }
function isDate_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
function isDT_(s) { return /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(String(s || '')); }
