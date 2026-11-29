/**
 * Jalankan setup() SEKALI dari editor Apps Script:
 *  - membuat semua sheet + header (menambah kolom yang belum ada jika sheet sudah ada)
 *  - membuat akun admin awal (lihat INITIAL_ADMIN di Config.js; password tampil di log eksekusi)
 *  - membuat jenis order awal jika masih kosong
 *  - memasang trigger harian untuk generate perjalanan dari template
 * Aman dijalankan ulang.
 */
function setup() {
  var ss = ss_();
  Object.keys(SCHEMA).forEach(function (name) {
    var headers = SCHEMA[name];
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
    }
    var lastCol = sh.getLastColumn();
    var existing = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    if (existing.join('') === '') {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      var missing = headers.filter(function (h) { return existing.indexOf(h) < 0; });
      if (missing.length) {
        sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]);
      }
    }
    var cols = sh.getLastColumn();
    sh.getRange(1, 1, 1, cols).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
    // Semua sel data berformat teks
    if (sh.getMaxRows() > 1) sh.getRange(2, 1, sh.getMaxRows() - 1, cols).setNumberFormat('@');
  });
  DB_CACHE_ = {};

  // Admin awal (password dari Script Property INITIAL_ADMIN_PASSWORD, atau acak)
  var initialPassword = null;
  if (!findUserByUsername_(INITIAL_ADMIN.username)) {
    initialPassword = PropertiesService.getScriptProperties().getProperty('INITIAL_ADMIN_PASSWORD') ||
      Utilities.getUuid().replace(/-/g, '').slice(0, 10);
    var salt = newSalt_();
    dbInsert_('Users', {
      id: genId_('US'),
      username: INITIAL_ADMIN.username,
      password_hash: hashPassword_(initialPassword, salt),
      salt: salt,
      role: 'admin',
      display_name: INITIAL_ADMIN.display_name,
      active: 'TRUE',
      must_change_password: 'TRUE',
      created_at: nowStr_()
    });
  }

  // Jenis order awal
  if (dbAll_('OrderTypes').length === 0) {
    INITIAL_ORDER_TYPES.forEach(function (n) {
      dbInsert_('OrderTypes', { id: genId_('OT'), name: n, active: 'TRUE' });
    });
  }

  installTriggers();
  Logger.log('Setup selesai.' + (initialPassword
    ? ' Login admin awal: ' + INITIAL_ADMIN.username + ' / ' + initialPassword + ' (wajib ganti password saat login pertama).'
    : ' Akun admin sudah ada sebelumnya.'));
}

/** Pasang (ulang) trigger harian generate perjalanan pukul ~00:30 WITA. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'generateTripsTrigger') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('generateTripsTrigger')
    .timeBased()
    .everyDays(1)
    .atHour(0)
    .nearMinute(30)
    .inTimezone(TZ)
    .create();
}

/** Dipanggil oleh trigger harian. */
function generateTripsTrigger() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var n = generateTrips_(null);
    Logger.log('Trip dibuat: ' + n);
    var s = generateDeliverySessions_();
    Logger.log('Sesi pengantaran dibuat: ' + s);
  } finally {
    lock.releaseLock();
  }
}

/** Menu di spreadsheet untuk admin pemilik file. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Seatruck')
    .addItem('Setup / perbaiki struktur sheet', 'setup')
    .addItem('Generate perjalanan & sesi pengantaran sekarang', 'generateTripsTrigger')
    .addToUi();
}
