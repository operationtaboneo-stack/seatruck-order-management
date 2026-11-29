/**
 * Pengantaran barang atau orang antar fleet di dalam site (mis. Taboneo).
 * kind: BARANG (item_name = nama barang) | ORANG (item_name = nama penumpang, qty = jumlah orang).
 *
 * Alur:
 *  - Operation membuka sesi per site + tanggal dengan batas pengajuan (manual / jadwal rutin).
 *  - Fleet mengajukan permintaan antar (REQUESTED) sebelum batas.
 *  - Operation menerbitkan daftar ke seatruck (ASSIGNED). Seatruck menandai PICKED_UP / DELIVERED / FAILED.
 *  - Pengiriman mendadak (hari ini): fleet mengajukan (PENDING_APPROVAL), operation menyetujui + menugaskan seatruck.
 */

var DLV_FINAL_ = ['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED'];

function dlvIsFinal_(status) { return DLV_FINAL_.indexOf(status) >= 0; }

function userMap_() {
  var m = {};
  dbAll_('Users').forEach(function (u) { m[u.id] = u.display_name; });
  return m;
}

function activeUsersByRole_(role) {
  return dbAll_('Users').filter(function (u) { return u.role === role && bool_(u.active); });
}

function listFleets_() {
  return activeUsersByRole_('customer')
    .map(function (u) { return { id: u.id, name: u.display_name }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function listSeatrucks_() {
  return activeUsersByRole_('seatruck')
    .map(function (u) { return { id: u.id, name: u.display_name }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function requireSeatruck_(id) {
  var u = dbFind_('Users', id);
  if (!u || u.role !== 'seatruck' || !bool_(u.active)) throw new Error('Seatruck tidak valid atau tidak aktif.');
  return u;
}

function requireActiveSite_(id) {
  var s = dbFind_('Sites', id);
  if (!s || !bool_(s.active)) throw new Error('Site tidak valid atau tidak aktif.');
  return s;
}

function nowMinute_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }

/* =========================== TAMPILAN =========================== */

function dlvKind_(d) { return d.kind === 'ORANG' ? 'ORANG' : 'BARANG'; }

function dlvView_(d, sites, users) {
  var o = clean_(d);
  o.kind = dlvKind_(d);
  o.urgent = bool_(d.urgent);
  o.site_label = sites[d.site_id] || '-';
  o.seatruck_label = d.seatruck_id ? (users[d.seatruck_id] || '-') : '';
  return o;
}

function dlvLabel_(d) {
  return (dlvKind_(d) === 'ORANG' ? 'penumpang ' : '') + '"' + d.item_name + '"' + (d.qty ? ' (' + d.qty + ')' : '') +
    ' dari ' + d.sender_label + ' ke ' + d.recipient_label;
}

/** Kirim notifikasi ke pengirim & penerima (jika akun fleet) + id tambahan. */
function notifyParties_(d, title, message, extraIds) {
  var sent = {};
  [d.sender_id, d.recipient_id].concat(extraIds || []).forEach(function (id) {
    if (id && !sent[id]) { sent[id] = true; notify_(id, title, message, '', d.id); }
  });
}

function notifyOperations_(title, message, refId) {
  activeUsersByRole_('operation').forEach(function (u) { notify_(u.id, title, message, '', refId || ''); });
}

/* ======================= JADWAL SESI RUTIN ======================= */

function publicDeliverySchedule_(s, sites, users) {
  return {
    id: s.id,
    site_id: s.site_id,
    site_label: sites[s.site_id] || '-',
    days_of_week: s.days_of_week ? s.days_of_week.split(',').map(Number) : [],
    cutoff_offset_days: Number(s.cutoff_offset_days),
    cutoff_time: s.cutoff_time,
    seatruck_id: s.seatruck_id,
    seatruck_label: s.seatruck_id ? (users[s.seatruck_id] || '-') : '',
    generate_days_ahead: Number(s.generate_days_ahead),
    note: s.note,
    active: bool_(s.active)
  };
}

function listDeliverySchedules_() {
  var sites = siteMap_(), users = userMap_();
  return dbAll_('DeliverySchedules').map(function (s) { return publicDeliverySchedule_(s, sites, users); })
    .sort(function (a, b) { return a.site_label.localeCompare(b.site_label); });
}

function saveDeliverySchedule_(p) {
  if (!dbFind_('Sites', p.site_id)) throw new Error('Site tidak valid.');
  var days = (Array.isArray(p.days_of_week) ? p.days_of_week : String(p.days_of_week || '').split(','))
    .map(Number).filter(function (d) { return d >= 1 && d <= 7; });
  days = days.filter(function (d, i) { return days.indexOf(d) === i; }).sort();
  if (!days.length) throw new Error('Pilih minimal 1 hari pengantaran.');
  if (!isTime_(p.cutoff_time)) throw new Error('Jam batas pengajuan tidak valid (HH:mm).');
  if (p.seatruck_id) requireSeatruck_(p.seatruck_id);
  var s = {
    site_id: p.site_id,
    days_of_week: days.join(','),
    cutoff_offset_days: String(intIn_(p.cutoff_offset_days, 0, 30, 'Batas pengajuan H-')),
    cutoff_time: p.cutoff_time,
    seatruck_id: p.seatruck_id || '',
    generate_days_ahead: String(intIn_(p.generate_days_ahead, 1, 60, 'Generate hari ke depan')),
    note: str_(p.note),
    active: bool_(p.active) ? 'TRUE' : 'FALSE'
  };
  if (p.id) {
    if (!dbFind_('DeliverySchedules', p.id)) throw new Error('Jadwal tidak ditemukan.');
    return clean_(dbUpdate_('DeliverySchedules', p.id, s));
  }
  s.id = genId_('DS');
  return clean_(dbInsert_('DeliverySchedules', s));
}

function deleteDeliverySchedule_(p) {
  dbDelete_('DeliverySchedules', p.id);
  return true;
}

/** Buat sesi dari jadwal rutin aktif. Site+tanggal yang sudah punya sesi aktif dilewati. @return jumlah sesi baru */
function generateDeliverySessions_() {
  var schedules = dbAll_('DeliverySchedules').filter(function (s) { return bool_(s.active); });
  if (!schedules.length) return 0;
  var existing = {};
  dbAll_('DeliverySessions').forEach(function (s) {
    if (s.status === SESSION_STATUS.ACTIVE || s.schedule_id) existing[s.site_id + '|' + s.date] = true;
  });
  var now = new Date(), today = todayStr_(), ts = nowStr_(), rows = [];
  schedules.forEach(function (sc) {
    var days = sc.days_of_week.split(',').map(Number);
    var ahead = Number(sc.generate_days_ahead) || 7;
    for (var i = 0; i <= ahead; i++) {
      var date = addDays_(today, i);
      if (days.indexOf(dayOfWeek_(date)) < 0 || existing[sc.site_id + '|' + date]) continue;
      var cutoff = addDays_(date, -Number(sc.cutoff_offset_days)) + ' ' + sc.cutoff_time;
      if (parseDT_(cutoff) <= now) continue;
      rows.push({
        id: genId_('SE'), schedule_id: sc.id, site_id: sc.site_id, date: date, cutoff_at: cutoff,
        seatruck_id: sc.seatruck_id, note: sc.note, status: SESSION_STATUS.ACTIVE, cancel_reason: '', created_at: ts
      });
      existing[sc.site_id + '|' + date] = true;
      Utilities.sleep(2);
    }
  });
  if (rows.length) {
    var sh = sheet_('DeliverySessions');
    var headers = dbHeaders_('DeliverySessions');
    var data = rows.map(function (r) { return rowFromObj_(headers, r); });
    sh.getRange(sh.getLastRow() + 1, 1, data.length, headers.length).setNumberFormat('@').setValues(data);
    delete DB_CACHE_['DeliverySessions'];
  }
  return rows.length;
}

/* ============================== SESI ============================== */

/** DIBATALKAN | DIBUKA (masih menerima pengajuan) | DITUTUP (hari ini / mendatang) | SELESAI */
function sessionState_(s, now) {
  if (s.status === SESSION_STATUS.CANCELLED) return 'DIBATALKAN';
  if (now < parseDT_(s.cutoff_at)) return 'DIBUKA';
  return s.date >= todayStr_() ? 'DITUTUP' : 'SELESAI';
}

function dlvCountsBySession_() {
  var c = {};
  dbAll_('Deliveries').forEach(function (d) {
    if (!d.session_id) return;
    var x = c[d.session_id] || (c[d.session_id] = { total: 0, pending: 0, requested: 0, assigned: 0, picked: 0, delivered: 0, failed: 0 });
    if (d.status === 'CANCELLED' || d.status === 'REJECTED') return;
    x.total++;
    if (d.status === 'PENDING_APPROVAL') x.pending++;
    else if (d.status === 'REQUESTED') x.requested++;
    else if (d.status === 'ASSIGNED') x.assigned++;
    else if (d.status === 'PICKED_UP') x.picked++;
    else if (d.status === 'DELIVERED') x.delivered++;
    else if (d.status === 'FAILED') x.failed++;
  });
  return c;
}

function sessionView_(s, sites, users, counts, now) {
  var o = clean_(s);
  o.site_label = sites[s.site_id] || '-';
  o.seatruck_label = s.seatruck_id ? (users[s.seatruck_id] || '-') : '';
  o.state = sessionState_(s, now);
  o.counts = (counts && counts[s.id]) || { total: 0, pending: 0, requested: 0, assigned: 0, picked: 0, delivered: 0, failed: 0 };
  return o;
}

/** p: {from, to, site_id?} */
function listDeliverySessions_(p) {
  p = p || {};
  var from = isDate_(p.from) ? p.from : todayStr_();
  var to = isDate_(p.to) ? p.to : addDays_(from, 7);
  var sites = siteMap_(), users = userMap_(), counts = dlvCountsBySession_(), now = new Date();
  return dbAll_('DeliverySessions')
    .filter(function (s) { return s.date >= from && s.date <= to && (!p.site_id || s.site_id === p.site_id); })
    .map(function (s) { return sessionView_(s, sites, users, counts, now); })
    .sort(function (a, b) { return (a.date + a.site_label).localeCompare(b.date + b.site_label); });
}

function activeSessionFor_(siteId, date, exceptId) {
  return dbAll_('DeliverySessions').filter(function (s) {
    return s.site_id === siteId && s.date === date && s.status === SESSION_STATUS.ACTIVE && s.id !== exceptId;
  })[0] || null;
}

/** p: {id?, site_id, date, cutoff_at, seatruck_id, note} */
function saveDeliverySession_(p) {
  var cur = p.id ? dbFind_('DeliverySessions', p.id) : null;
  if (p.id && !cur) throw new Error('Sesi tidak ditemukan.');
  if (cur && cur.status === SESSION_STATUS.CANCELLED) throw new Error('Sesi sudah dibatalkan.');
  if (!dbFind_('Sites', p.site_id)) throw new Error('Site tidak valid.');
  if (!isDate_(p.date)) throw new Error('Tanggal tidak valid.');
  if (!isDT_(p.cutoff_at)) throw new Error('Batas pengajuan tidak valid.');
  if (p.cutoff_at > p.date + ' 23:59') throw new Error('Batas pengajuan tidak boleh melewati tanggal pengantaran.');
  if (p.seatruck_id) requireSeatruck_(p.seatruck_id);
  if (activeSessionFor_(p.site_id, p.date, cur ? cur.id : null)) {
    throw new Error('Sudah ada sesi aktif untuk site dan tanggal tersebut.');
  }
  if (cur && (cur.site_id !== p.site_id || cur.date !== p.date)) {
    var moved = dbWhere_('Deliveries', function (d) { return d.session_id === cur.id && !dlvIsFinal_(d.status); });
    moved.forEach(function (d) { dbUpdate_('Deliveries', d.id, { site_id: p.site_id, date: p.date }); });
  }
  var s = { site_id: p.site_id, date: p.date, cutoff_at: p.cutoff_at, seatruck_id: p.seatruck_id || '', note: str_(p.note) };
  if (cur) return clean_(dbUpdate_('DeliverySessions', cur.id, s));
  s.id = genId_('SE');
  s.schedule_id = '';
  s.status = SESSION_STATUS.ACTIVE;
  s.cancel_reason = '';
  s.created_at = nowStr_();
  return clean_(dbInsert_('DeliverySessions', s));
}

function cancelDeliverySession_(actor, p) {
  var s = dbFind_('DeliverySessions', p.id);
  if (!s) throw new Error('Sesi tidak ditemukan.');
  if (s.status === SESSION_STATUS.CANCELLED) throw new Error('Sesi sudah dibatalkan.');
  var reason = str_(p.reason);
  dbUpdate_('DeliverySessions', s.id, { status: SESSION_STATUS.CANCELLED, cancel_reason: reason });
  var site = (dbFind_('Sites', s.site_id) || {}).name || '';
  dbWhere_('Deliveries', function (d) { return d.session_id === s.id && !dlvIsFinal_(d.status); }).forEach(function (d) {
    var assigned = d.status === 'ASSIGNED' || d.status === 'PICKED_UP';
    dbUpdate_('Deliveries', d.id, { status: 'CANCELLED', closed_at: nowStr_(), closed_by: actor.id, reason: reason || 'Sesi dibatalkan' });
    notifyParties_(d, 'Pengantaran dibatalkan',
      'Sesi pengantaran ' + site + ' ' + s.date + ' dibatalkan oleh operation. Pengantaran ' + dlvLabel_(d) + ' ikut dibatalkan.' +
      (reason ? ' Alasan: ' + reason : ''), assigned ? [d.seatruck_id] : []);
  });
  return true;
}

function deliverySessionDetail_(p) {
  var s = dbFind_('DeliverySessions', p.id);
  if (!s) throw new Error('Sesi tidak ditemukan.');
  var sites = siteMap_(), users = userMap_();
  var ids = {};
  ids[s.id] = true;
  return { session: sessionView_(s, sites, users, dlvCountsBySession_(), new Date()), items: deliveriesForSessions_(ids) };
}

/** Semua pengantaran pada sesi-sesi tertentu (untuk cache client operation). ids: {session_id: true} */
function deliveriesForSessions_(ids) {
  var sites = siteMap_(), users = userMap_();
  return dbWhere_('Deliveries', function (d) { return ids[d.session_id]; })
    .map(function (d) { return dlvView_(d, sites, users); })
    .sort(function (a, b) { return (a.pickup_location + a.created_at).localeCompare(b.pickup_location + b.created_at); });
}

/** Terbitkan semua pengajuan REQUESTED ke seatruck (seatruck per item, atau seatruck sesi). */
function publishSession_(actor, p) {
  var s = dbFind_('DeliverySessions', p.id);
  if (!s) throw new Error('Sesi tidak ditemukan.');
  if (s.status === SESSION_STATUS.CANCELLED) throw new Error('Sesi sudah dibatalkan.');
  var list = dbWhere_('Deliveries', function (d) { return d.session_id === s.id && d.status === 'REQUESTED'; });
  if (!list.length) throw new Error('Tidak ada pengajuan baru untuk diterbitkan.');
  var missing = list.filter(function (d) { return !(d.seatruck_id || s.seatruck_id); });
  if (missing.length) throw new Error(missing.length + ' pengantaran belum punya seatruck. Pilih seatruck sesi atau per item dulu.');
  var site = (dbFind_('Sites', s.site_id) || {}).name || '';
  var perTruck = {}, ts = nowStr_();
  list.forEach(function (d) {
    var truck = d.seatruck_id || s.seatruck_id;
    dbUpdate_('Deliveries', d.id, { status: 'ASSIGNED', seatruck_id: truck, approved_at: ts, approved_by: actor.id });
    perTruck[truck] = (perTruck[truck] || 0) + 1;
    notifyParties_(d, 'Pengantaran dijadwalkan',
      'Pengantaran ' + dlvLabel_(d) + ' dijadwalkan di ' + site + ' tanggal ' + s.date + '.');
  });
  Object.keys(perTruck).forEach(function (t) {
    notify_(t, 'Daftar pengantaran baru', perTruck[t] + ' tugas antar di ' + site + ' tanggal ' + s.date + '.', '', s.id);
  });
  return list.length;
}

/* ========================= FLEET (CUSTOMER) ========================= */

/** Sesi yang masih menerima pengajuan. */
function openDeliverySessions_(user) {
  var sites = siteMap_(), users = userMap_(), now = new Date();
  var mine = {};
  dbAll_('Deliveries').forEach(function (d) {
    if (d.sender_id === user.id && !dlvIsFinal_(d.status)) mine[d.session_id] = (mine[d.session_id] || 0) + 1;
  });
  return dbAll_('DeliverySessions')
    .filter(function (s) { return s.status === SESSION_STATUS.ACTIVE && now < parseDT_(s.cutoff_at); })
    .map(function (s) {
      var v = sessionView_(s, sites, users, null, now);
      v.my_count = mine[s.id] || 0;
      return v;
    })
    .sort(function (a, b) { return a.cutoff_at.localeCompare(b.cutoff_at); });
}

/** Tentukan penerima: akun fleet (bukan pengirim) atau "Lainnya" (teks bebas). */
/** excludeId: fleet yang tidak boleh dipilih (pengirim barang); null = bebas (mis. antar orang). */
function dlvParty_(id, label, excludeId, what) {
  if (id && id !== 'OTHER') {
    var u = dbFind_('Users', id);
    if (!u || u.role !== 'customer' || !bool_(u.active)) throw new Error(what + ' tidak valid.');
    if (u.id === excludeId) throw new Error('Pengirim dan penerima tidak boleh fleet yang sama.');
    return { id: u.id, label: u.display_name };
  }
  var l = str_(label);
  if (!l) throw new Error('Nama ' + what.toLowerCase() + ' wajib diisi.');
  return { id: '', label: l };
}

function dlvFields_(p) {
  var kind = str_(p.kind) || 'BARANG';
  if (DELIVERY_KINDS.indexOf(kind) < 0) throw new Error('Jenis pengantaran tidak valid.');
  var orang = kind === 'ORANG';
  var item = str_(p.item_name);
  if (!item) throw new Error(orang ? 'Nama penumpang wajib diisi.' : 'Nama barang wajib diisi.');
  var pickup = str_(p.pickup_location), dropoff = str_(p.dropoff_location);
  if (!pickup) throw new Error(orang ? 'Lokasi jemput wajib diisi.' : 'Lokasi ambil wajib diisi.');
  if (!dropoff) throw new Error(orang ? 'Lokasi tujuan wajib diisi.' : 'Lokasi antar wajib diisi.');
  return { kind: kind, item_name: item, qty: str_(p.qty), note: str_(p.note), pickup_location: pickup, dropoff_location: dropoff };
}

/**
 * p: {session_id} untuk pengajuan terencana, atau {urgent:true, site_id} untuk mendadak (hari ini);
 *    + recipient_id ('OTHER' = lainnya), recipient_label, pickup_location, dropoff_location, item_name, qty, note
 */
function createDeliveryRequest_(user, p) {
  var urgent = bool_(p.urgent);
  var session, siteId, date, status;
  if (urgent) {
    siteId = requireActiveSite_(p.site_id).id;
    date = todayStr_();
    session = activeSessionFor_(siteId, date, null);
    status = 'PENDING_APPROVAL';
  } else {
    session = dbFind_('DeliverySessions', p.session_id);
    if (!session || session.status !== SESSION_STATUS.ACTIVE) throw new Error('Sesi pengantaran tidak ditemukan.');
    if (new Date() >= parseDT_(session.cutoff_at)) {
      throw new Error('Batas pengajuan sudah lewat (' + session.cutoff_at + ' WITA). Gunakan pengiriman mendadak bila untuk hari ini.');
    }
    siteId = session.site_id;
    date = session.date;
    status = 'REQUESTED';
  }
  var f = dlvFields_(p);
  var rcp = dlvParty_(p.recipient_id, p.recipient_label, f.kind === 'BARANG' ? user.id : null, f.kind === 'ORANG' ? 'Tujuan' : 'Penerima');
  var d = {
    id: genId_('DL'), session_id: session ? session.id : '', site_id: siteId, date: date, urgent: urgent ? 'TRUE' : 'FALSE',
    status: status, sender_id: user.id, sender_label: user.display_name, recipient_id: rcp.id, recipient_label: rcp.label,
    pickup_location: f.pickup_location, dropoff_location: f.dropoff_location, item_name: f.item_name, qty: f.qty, note: f.note,
    seatruck_id: '', created_at: nowStr_(), created_by: user.id, approved_at: '', approved_by: '', picked_at: '',
    delivered_at: '', received_by: '', closed_at: '', closed_by: '', reason: '', kind: f.kind
  };
  dbInsert_('Deliveries', d);
  if (urgent) {
    notifyOperations_('Pengiriman mendadak menunggu persetujuan',
      user.display_name + ' mengajukan ' + dlvLabel_(d) + ' di ' + (dbFind_('Sites', siteId) || {}).name + ' hari ini.', d.id);
  }
  return clean_(d);
}

/** Kiriman saya + barang masuk untuk saya. */
function myDeliveries_(user) {
  var sites = siteMap_(), users = userMap_();
  var sort = function (a, b) { return (b.date + b.created_at).localeCompare(a.date + a.created_at); };
  var all = dbAll_('Deliveries');
  return {
    sent: all.filter(function (d) { return d.sender_id === user.id; }).map(function (d) { return dlvView_(d, sites, users); }).sort(sort).slice(0, 200),
    incoming: all.filter(function (d) { return d.recipient_id === user.id; }).map(function (d) { return dlvView_(d, sites, users); }).sort(sort).slice(0, 200)
  };
}

function cancelMyDelivery_(user, p) {
  var d = dbFind_('Deliveries', p.id);
  if (!d || d.sender_id !== user.id) throw new Error('Pengantaran tidak ditemukan.');
  if (['PENDING_APPROVAL', 'REQUESTED', 'ASSIGNED'].indexOf(d.status) < 0) {
    throw new Error('Pengantaran tidak dapat dibatalkan (status: ' + d.status + ').');
  }
  var wasAssigned = d.status === 'ASSIGNED';
  dbUpdate_('Deliveries', d.id, { status: 'CANCELLED', closed_at: nowStr_(), closed_by: user.id, reason: str_(p.reason) || 'Dibatalkan pengirim' });
  if (wasAssigned) {
    notifyParties_({ id: d.id, sender_id: '', recipient_id: d.recipient_id }, 'Pengantaran dibatalkan',
      'Pengantaran ' + dlvLabel_(d) + ' dibatalkan oleh pengirim.', [d.seatruck_id]);
  }
  return true;
}

/* ============================ OPERATION ============================ */

function urgentQueue_() {
  var sites = siteMap_(), users = userMap_();
  return dbWhere_('Deliveries', function (d) { return d.status === 'PENDING_APPROVAL'; })
    .map(function (d) { return dlvView_(d, sites, users); })
    .sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
}

/** Sesi aktif site+tanggal; dibuat otomatis (tertutup untuk pengajuan) bila belum ada. */
function ensureSession_(siteId, date) {
  var s = activeSessionFor_(siteId, date, null);
  if (s) return s;
  return dbInsert_('DeliverySessions', {
    id: genId_('SE'), schedule_id: '', site_id: siteId, date: date, cutoff_at: nowMinute_(), seatruck_id: '',
    note: 'Dibuat otomatis untuk pengiriman mendadak', status: SESSION_STATUS.ACTIVE, cancel_reason: '', created_at: nowStr_()
  });
}

/** p: {id, seatruck_id} */
function approveUrgent_(actor, p) {
  var d = dbFind_('Deliveries', p.id);
  if (!d) throw new Error('Pengantaran tidak ditemukan.');
  if (d.status !== 'PENDING_APPROVAL') throw new Error('Pengajuan ini sudah diproses.');
  requireSeatruck_(p.seatruck_id);
  var date = d.date < todayStr_() ? todayStr_() : d.date;
  var s = ensureSession_(d.site_id, date);
  dbUpdate_('Deliveries', d.id, {
    session_id: s.id, date: date, status: 'ASSIGNED', seatruck_id: p.seatruck_id, approved_at: nowStr_(), approved_by: actor.id
  });
  notifyParties_(d, 'Pengiriman mendadak disetujui', 'Pengantaran ' + dlvLabel_(d) + ' disetujui dan segera diproses seatruck.');
  notify_(p.seatruck_id, 'Tugas antar MENDADAK', 'Tugas baru: ' + dlvLabel_(d) + '. Ambil di ' + d.pickup_location + '.', '', d.id);
  return true;
}

/** Tolak / keluarkan pengantaran yang belum diambil. p: {id, reason} */
function rejectDelivery_(actor, p) {
  var d = dbFind_('Deliveries', p.id);
  if (!d) throw new Error('Pengantaran tidak ditemukan.');
  if (['PENDING_APPROVAL', 'REQUESTED', 'ASSIGNED'].indexOf(d.status) < 0) throw new Error('Pengantaran tidak dapat ditolak pada status ini.');
  var reason = str_(p.reason);
  var wasAssigned = d.status === 'ASSIGNED';
  dbUpdate_('Deliveries', d.id, { status: 'REJECTED', closed_at: nowStr_(), closed_by: actor.id, reason: reason });
  notifyParties_(d, 'Pengantaran ditolak', 'Pengantaran ' + dlvLabel_(d) + ' ditolak oleh operation.' + (reason ? ' Alasan: ' + reason : ''),
    wasAssigned ? [d.seatruck_id] : []);
  return true;
}

/**
 * Operation menambah / mengubah pengantaran (mis. fleet melapor lewat telepon).
 * p: {id?, session_id, urgent, sender_id ('OTHER'), sender_label, recipient_id, recipient_label,
 *     pickup_location, dropoff_location, item_name, qty, note, seatruck_id, assign_now}
 */
function opsSaveDelivery_(actor, p) {
  var cur = p.id ? dbFind_('Deliveries', p.id) : null;
  if (p.id && !cur) throw new Error('Pengantaran tidak ditemukan.');
  if (cur && ['PENDING_APPROVAL', 'REQUESTED', 'ASSIGNED'].indexOf(cur.status) < 0) {
    throw new Error('Pengantaran yang sudah diambil/selesai tidak dapat diubah.');
  }
  var s = dbFind_('DeliverySessions', p.session_id);
  if (!s || s.status !== SESSION_STATUS.ACTIVE) throw new Error('Sesi pengantaran tidak valid.');
  var f = dlvFields_(p);
  var snd = dlvParty_(p.sender_id, p.sender_label, null, 'Pengirim');
  var rcp = dlvParty_(p.recipient_id, p.recipient_label, f.kind === 'BARANG' ? (snd.id || null) : null, f.kind === 'ORANG' ? 'Tujuan' : 'Penerima');
  if (p.seatruck_id) requireSeatruck_(p.seatruck_id);
  var obj = {
    session_id: s.id, site_id: s.site_id, date: s.date, urgent: bool_(p.urgent) ? 'TRUE' : 'FALSE', kind: f.kind,
    sender_id: snd.id, sender_label: snd.label, recipient_id: rcp.id, recipient_label: rcp.label,
    pickup_location: f.pickup_location, dropoff_location: f.dropoff_location, item_name: f.item_name, qty: f.qty, note: f.note,
    seatruck_id: p.seatruck_id || ''
  };
  var assignNow = bool_(p.assign_now) && (obj.seatruck_id || s.seatruck_id);
  if (cur) {
    if (cur.status === 'ASSIGNED' && !obj.seatruck_id) obj.seatruck_id = cur.seatruck_id;
    if (cur.status === 'PENDING_APPROVAL' || (cur.status === 'REQUESTED' && assignNow)) {
      if (assignNow) { obj.status = 'ASSIGNED'; obj.seatruck_id = obj.seatruck_id || s.seatruck_id; obj.approved_at = nowStr_(); obj.approved_by = actor.id; }
      else if (cur.status === 'PENDING_APPROVAL') obj.status = 'REQUESTED';
    }
    var upd = dbUpdate_('Deliveries', cur.id, obj);
    if (upd.status === 'ASSIGNED' && (cur.status !== 'ASSIGNED' || cur.seatruck_id !== upd.seatruck_id)) {
      notify_(upd.seatruck_id, 'Tugas antar baru', 'Tugas: ' + dlvLabel_(upd) + ' (' + upd.date + ').', '', upd.id);
    }
    return clean_(upd);
  }
  obj.id = genId_('DL');
  obj.status = assignNow ? 'ASSIGNED' : 'REQUESTED';
  if (assignNow) obj.seatruck_id = obj.seatruck_id || s.seatruck_id;
  obj.created_at = nowStr_();
  obj.created_by = actor.id;
  obj.approved_at = assignNow ? obj.created_at : '';
  obj.approved_by = assignNow ? actor.id : '';
  ['picked_at', 'delivered_at', 'received_by', 'closed_at', 'closed_by', 'reason'].forEach(function (k) { obj[k] = ''; });
  dbInsert_('Deliveries', obj);
  if (assignNow) {
    notify_(obj.seatruck_id, (bool_(obj.urgent) ? 'Tugas antar MENDADAK' : 'Tugas antar baru'), 'Tugas: ' + dlvLabel_(obj) + ' (' + obj.date + ').', '', obj.id);
    notifyParties_(obj, 'Pengantaran dijadwalkan', 'Pengantaran ' + dlvLabel_(obj) + ' dijadwalkan tanggal ' + obj.date + '.');
  }
  return clean_(obj);
}

/** Ganti seatruck untuk satu pengantaran. p: {id, seatruck_id} */
function assignDelivery_(actor, p) {
  var d = dbFind_('Deliveries', p.id);
  if (!d) throw new Error('Pengantaran tidak ditemukan.');
  if (['PENDING_APPROVAL', 'REQUESTED', 'ASSIGNED'].indexOf(d.status) < 0) throw new Error('Seatruck tidak dapat diganti pada status ini.');
  if (p.seatruck_id) requireSeatruck_(p.seatruck_id);
  else if (d.status === 'ASSIGNED') throw new Error('Pengantaran yang sudah diterbitkan wajib punya seatruck.');
  dbUpdate_('Deliveries', d.id, { seatruck_id: p.seatruck_id || '' });
  if (d.status === 'ASSIGNED' && p.seatruck_id !== d.seatruck_id) {
    notify_(p.seatruck_id, 'Tugas antar baru', 'Tugas dialihkan ke Anda: ' + dlvLabel_(d) + ' (' + d.date + ').', '', d.id);
    notify_(d.seatruck_id, 'Tugas antar dialihkan', 'Tugas ' + dlvLabel_(d) + ' dialihkan ke seatruck lain.', '', d.id);
  }
  return true;
}

/** Pindahkan ke sesi lain (mis. setelah gagal). p: {id, session_id} */
function rescheduleDelivery_(actor, p) {
  var d = dbFind_('Deliveries', p.id);
  if (!d) throw new Error('Pengantaran tidak ditemukan.');
  if (['FAILED', 'REQUESTED', 'ASSIGNED', 'PENDING_APPROVAL'].indexOf(d.status) < 0) throw new Error('Pengantaran tidak dapat dijadwalkan ulang.');
  var s = dbFind_('DeliverySessions', p.session_id);
  if (!s || s.status !== SESSION_STATUS.ACTIVE) throw new Error('Sesi tujuan tidak valid.');
  var oldTruck = d.status === 'ASSIGNED' ? d.seatruck_id : '';
  dbUpdate_('Deliveries', d.id, {
    session_id: s.id, site_id: s.site_id, date: s.date, status: 'REQUESTED', seatruck_id: '',
    picked_at: '', reason: '', approved_at: '', approved_by: ''
  });
  notifyParties_(d, 'Pengantaran dijadwalkan ulang', 'Pengantaran ' + dlvLabel_(d) + ' dipindah ke tanggal ' + s.date + '.',
    oldTruck ? [oldTruck] : []);
  return true;
}

/* ============================ SEATRUCK ============================ */

var TASK_ORDER_ = { PICKED_UP: 0, ASSIGNED: 1, FAILED: 2, DELIVERED: 3 };

/** Tugas seatruck untuk tanggal p.date (default hari ini) + tugas tertunda dari hari sebelumnya. */
function myTasks_(user, p) {
  var today = todayStr_();
  var date = p && isDate_(p.date) ? p.date : today;
  var sites = siteMap_(), users = userMap_();
  return dbWhere_('Deliveries', function (d) {
    if (d.seatruck_id !== user.id || TASK_ORDER_[d.status] === undefined) return false;
    if (d.date === date) return true;
    return date === today && d.date < today && (d.status === 'ASSIGNED' || d.status === 'PICKED_UP');
  })
    .map(function (d) { var v = dlvView_(d, sites, users); v.overdue = d.date < date; return v; })
    .sort(function (a, b) {
      return (b.urgent - a.urgent) || (TASK_ORDER_[a.status] - TASK_ORDER_[b.status]) ||
        (a.pickup_location + a.created_at).localeCompare(b.pickup_location + b.created_at);
    });
}

function seatruckTask_(user, id, allowed) {
  var d = dbFind_('Deliveries', id);
  if (!d || d.seatruck_id !== user.id) throw new Error('Tugas tidak ditemukan.');
  if (allowed.indexOf(d.status) < 0) throw new Error('Status tugas sudah berubah. Muat ulang daftar.');
  return d;
}

function markPicked_(user, p) {
  var d = seatruckTask_(user, p.id, ['ASSIGNED']);
  dbUpdate_('Deliveries', d.id, { status: 'PICKED_UP', picked_at: nowStr_() });
  var orang = dlvKind_(d) === 'ORANG';
  notifyParties_(d, orang ? 'Penumpang sudah dijemput' : 'Barang sudah diambil',
    'Pengantaran ' + dlvLabel_(d) + (orang ? ' sudah dijemput oleh ' : ' sudah diambil oleh ') + user.display_name + ' dan sedang diantar.');
  return true;
}

function markDelivered_(user, p) {
  var d = seatruckTask_(user, p.id, ['ASSIGNED', 'PICKED_UP']);
  var ts = nowStr_();
  var recv = str_(p.received_by);
  dbUpdate_('Deliveries', d.id, { status: 'DELIVERED', picked_at: d.picked_at || ts, delivered_at: ts, received_by: recv });
  var orang = dlvKind_(d) === 'ORANG';
  notifyParties_(d, orang ? 'Penumpang sudah diantar' : 'Barang sudah diantar',
    'Pengantaran ' + dlvLabel_(d) + (orang ? ' sudah tiba di ' + d.dropoff_location : ' sudah diterima') + (recv ? ' (diterima ' + recv + ')' : '') + '.');
  return true;
}

function markFailed_(user, p) {
  var d = seatruckTask_(user, p.id, ['ASSIGNED', 'PICKED_UP']);
  var reason = str_(p.reason);
  if (!reason) throw new Error('Alasan gagal wajib diisi.');
  dbUpdate_('Deliveries', d.id, { status: 'FAILED', closed_at: nowStr_(), closed_by: user.id, reason: reason });
  notifyParties_(d, 'Pengantaran gagal', 'Pengantaran ' + dlvLabel_(d) + ' gagal. Alasan: ' + reason);
  notifyOperations_('Pengantaran gagal', user.display_name + ': ' + dlvLabel_(d) + ' gagal. Alasan: ' + reason, d.id);
  return true;
}
