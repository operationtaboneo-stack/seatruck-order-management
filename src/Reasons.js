/**
 * Master data "Reason" order (dropdown wajib saat membuat order).
 * Dikelola admin & operation.
 */

function listReasons_(includeInactive) {
  return dbAll_('OrderReasons')
    .filter(function (r) { return !isArchived_(r) && (includeInactive || bool_(r.active)); })
    .map(function (r) { return { id: r.id, name: r.name, active: bool_(r.active) }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
}

/** p: {id?, name, active} */
function saveReason_(p) {
  var name = str_(p.name).slice(0, 100);
  if (!name) throw new Error('Nama reason wajib diisi.');
  var dup = dbAll_('OrderReasons').filter(function (r) {
    return !isArchived_(r) && r.name.toLowerCase() === name.toLowerCase() && r.id !== p.id;
  });
  if (dup.length) throw new Error('Reason tersebut sudah ada.');
  var obj = { name: name, active: bool_(p.active) ? 'TRUE' : 'FALSE' };
  if (p.id) {
    var cur = dbFind_('OrderReasons', p.id);
    if (!cur || isArchived_(cur)) throw new Error('Reason tidak ditemukan.');
    return clean_(dbUpdate_('OrderReasons', p.id, obj));
  }
  obj.id = genId_('RS');
  obj.sort = '0';
  return clean_(dbInsert_('OrderReasons', obj));
}

function deleteReason_(p) {
  var r = dbFind_('OrderReasons', p.id);
  if (!r || isArchived_(r)) throw new Error('Reason tidak ditemukan.');
  var used = dbWhere_('Orders', function (o) { return o.reason === r.name; }).length > 0;
  return archiveOrDelete_('OrderReasons', r.id, used);
}

/** Validasi reason dari klien: harus ada di daftar aktif. Mengembalikan nama reason. */
function requireReason_(value) {
  var name = str_(value);
  if (!name) throw new Error('Reason wajib dipilih.');
  var ok = listReasons_(false).filter(function (r) { return r.name === name; });
  if (!ok.length) throw new Error('Reason tidak valid atau sudah tidak aktif.');
  return name;
}
