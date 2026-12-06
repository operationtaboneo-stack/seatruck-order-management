/**
 * Template jadwal rutin, generate perjalanan (trip), edit trip, tambah slot, batalkan trip.
 */

/* ============================ TEMPLATE ============================ */

function intIn_(v, min, max, label) {
  var n = Number(v);
  if (String(v).trim() === '' || !isFinite(n) || Math.floor(n) !== n || n < min || (max !== undefined && n > max)) {
    throw new Error(label + ' harus bilangan bulat' + (max !== undefined ? ' ' + min + '-' + max : ' >= ' + min) + '.');
  }
  return n;
}

function publicTemplate_(t) {
  return {
    id: t.id,
    name: t.name,
    order_type_id: t.order_type_id,
    route_id: t.route_id,
    days_of_week: t.days_of_week ? t.days_of_week.split(',').map(Number) : [],
    depart_time: t.depart_time,
    slots: Number(t.slots),
    open_offset_days: Number(t.open_offset_days),
    open_time: t.open_time,
    close_offset_days: Number(t.close_offset_days),
    close_time: t.close_time,
    limit_mode: t.limit_mode,
    war_offset_days: t.war_offset_days === '' ? '' : Number(t.war_offset_days),
    war_time: t.war_time,
    generate_days_ahead: Number(t.generate_days_ahead),
    note: t.note,
    active: bool_(t.active)
  };
}

function listTemplates_() {
  var maps = lookupMaps_();
  return dbAll_('Templates').map(function (t) {
    var o = publicTemplate_(t);
    o.route_label = maps.routes[t.route_id] || '-';
    o.type_label = maps.types[t.order_type_id] || '-';
    return o;
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

/** Hitung waktu absolut trip dari template untuk tanggal tertentu. */
function computeTripTimes_(t, date) {
  var res = {
    depart_at: date + ' ' + t.depart_time,
    open_at: addDays_(date, -Number(t.open_offset_days)) + ' ' + t.open_time,
    close_at: addDays_(date, -Number(t.close_offset_days)) + ' ' + t.close_time,
    war_at: ''
  };
  if (t.limit_mode === 'MAX1_THEN_WAR') {
    res.war_at = addDays_(date, -Number(t.war_offset_days)) + ' ' + t.war_time;
  }
  return res;
}

/** Validasi urutan waktu: buka < tutup <= berangkat; war di antara buka dan tutup. */
function validateTimes_(times, mode) {
  var o = parseDT_(times.open_at), c = parseDT_(times.close_at), d = parseDT_(times.depart_at);
  if (!(o < c)) throw new Error('Waktu buka order harus sebelum waktu expire.');
  if (!(c <= d)) throw new Error('Waktu expire order tidak boleh melewati jam keberangkatan.');
  if (mode === 'MAX1_THEN_WAR') {
    var w = parseDT_(times.war_at);
    if (!w) throw new Error('Waktu mulai war wajib diisi untuk mode "Max 1 lalu war".');
    if (w < o || w > c) throw new Error('Waktu mulai war harus di antara waktu buka dan expire.');
  }
}

/** p: data template dari form. */
function saveTemplate_(p) {
  var name = str_(p.name);
  if (!name) throw new Error('Nama template wajib diisi.');
  if (!dbFind_('OrderTypes', p.order_type_id)) throw new Error('Jenis order tidak valid.');
  if (!dbFind_('Routes', p.route_id)) throw new Error('Rute tidak valid.');
  var days = (Array.isArray(p.days_of_week) ? p.days_of_week : String(p.days_of_week || '').split(','))
    .map(Number).filter(function (d) { return d >= 1 && d <= 7; });
  days = days.filter(function (d, i) { return days.indexOf(d) === i; }).sort();
  if (!days.length) throw new Error('Pilih minimal 1 hari keberangkatan.');
  if (!isTime_(p.depart_time)) throw new Error('Jam berangkat tidak valid (HH:mm).');
  if (!isTime_(p.open_time) || !isTime_(p.close_time)) throw new Error('Jam buka/expire tidak valid (HH:mm).');
  if (LIMIT_MODES.indexOf(p.limit_mode) < 0) throw new Error('Mode batas order tidak valid.');

  var t = {
    name: name,
    order_type_id: p.order_type_id,
    route_id: p.route_id,
    days_of_week: days.join(','),
    depart_time: p.depart_time,
    slots: String(intIn_(p.slots, 1, undefined, 'Slot')),
    open_offset_days: String(intIn_(p.open_offset_days, 0, 60, 'Buka H-')),
    open_time: p.open_time,
    close_offset_days: String(intIn_(p.close_offset_days, 0, 60, 'Expire H-')),
    close_time: p.close_time,
    limit_mode: p.limit_mode,
    war_offset_days: '',
    war_time: '',
    generate_days_ahead: String(intIn_(p.generate_days_ahead, 1, 90, 'Generate hari ke depan')),
    note: str_(p.note),
    active: bool_(p.active) ? 'TRUE' : 'FALSE'
  };
  if (t.limit_mode === 'MAX1_THEN_WAR') {
    t.war_offset_days = String(intIn_(p.war_offset_days, 0, 60, 'War H-'));
    if (!isTime_(p.war_time)) throw new Error('Jam mulai war tidak valid (HH:mm).');
    t.war_time = p.war_time;
  }
  // Validasi urutan waktu dengan tanggal contoh
  validateTimes_(computeTripTimes_(t, todayStr_()), t.limit_mode);

  if (p.id) {
    if (!dbFind_('Templates', p.id)) throw new Error('Template tidak ditemukan.');
    return publicTemplate_(dbUpdate_('Templates', p.id, t));
  }
  t.id = genId_('TP');
  return publicTemplate_(dbInsert_('Templates', t));
}

/** Hapus template. Perjalanan yang sudah dibuat tetap ada. */
function deleteTemplate_(p) {
  dbDelete_('Templates', p.id);
  return true;
}

/**
 * Generate trip dari template aktif untuk hari ini s/d +generate_days_ahead.
 * Trip yang sudah ada (termasuk yang dibatalkan) untuk template+tanggal yang sama tidak dibuat ulang.
 * @return jumlah trip baru
 */
function generateTrips_(templateId) {
  var templates = dbAll_('Templates').filter(function (t) {
    return bool_(t.active) && (!templateId || t.id === templateId);
  });
  var existing = {};
  dbAll_('Trips').forEach(function (tr) {
    if (tr.template_id) existing[tr.template_id + '|' + tr.date] = true;
  });
  var now = new Date();
  var today = todayStr_();
  var rows = [];
  templates.forEach(function (t) {
    var days = t.days_of_week.split(',').map(Number);
    var ahead = Number(t.generate_days_ahead) || 7;
    for (var i = 0; i <= ahead; i++) {
      var date = addDays_(today, i);
      if (days.indexOf(dayOfWeek_(date)) < 0) continue;
      if (existing[t.id + '|' + date]) continue;
      var times = computeTripTimes_(t, date);
      if (parseDT_(times.depart_at) <= now) continue;
      rows.push({
        id: genId_('TR'),
        template_id: t.id,
        date: date,
        depart_time: t.depart_time,
        depart_at: times.depart_at,
        order_type_id: t.order_type_id,
        route_id: t.route_id,
        slots: t.slots,
        open_at: times.open_at,
        close_at: times.close_at,
        limit_mode: t.limit_mode,
        war_at: times.war_at,
        note: t.note,
        status: TRIP_STATUS.ACTIVE,
        cancel_reason: ''
      });
      existing[t.id + '|' + date] = true;
      Utilities.sleep(2); // jaga keunikan id
    }
  });
  if (rows.length) {
    var sh = sheet_('Trips');
    var headers = dbHeaders_('Trips');
    var data = rows.map(function (r) { return rowFromObj_(headers, r); });
    sh.getRange(sh.getLastRow() + 1, 1, data.length, headers.length).setNumberFormat('@').setValues(data);
    delete DB_CACHE_['Trips'];
  }
  return rows.length;
}

/* ============================== TRIP ============================== */

function confirmedOrders_(tripId) {
  return dbWhere_('Orders', function (o) {
    return o.trip_id === tripId && o.status === ORDER_STATUS.CONFIRMED;
  });
}

/** Order waiting list satu perjalanan, urut antrean (FIFO). */
function waitingOrders_(tripId) {
  return dbWhere_('Orders', function (o) {
    return o.trip_id === tripId && o.status === ORDER_STATUS.WAITING;
  }).sort(function (a, b) {
    return String(a.queue_at || a.created_at).localeCompare(String(b.queue_at || b.created_at));
  });
}

function countWaitingByTrip_() {
  var counts = {};
  dbAll_('Orders').forEach(function (o) {
    if (o.status === ORDER_STATUS.WAITING) counts[o.trip_id] = (counts[o.trip_id] || 0) + 1;
  });
  return counts;
}

/**
 * Naikkan order waiting list terdepan menjadi penumpang selama masih ada slot kosong.
 * Hanya untuk trip aktif yang belum berangkat. Customer dinotifikasi.
 */
function promoteWaiting_(trip) {
  if (!trip || trip.status !== TRIP_STATUS.ACTIVE || new Date() >= parseDT_(trip.depart_at)) return 0;
  var free = Number(trip.slots) - confirmedOrders_(trip.id).length;
  if (free <= 0) return 0;
  var queue = waitingOrders_(trip.id).slice(0, free);
  var label = tripLabel_(trip, lookupMaps_());
  queue.forEach(function (o) {
    dbUpdate_('Orders', o.id, { status: ORDER_STATUS.CONFIRMED });
    if (o.customer_id) {
      notify_(o.customer_id, 'Order naik dari waiting list',
        'Order "' + o.item_name + '" pada perjalanan ' + label + ' kini berstatus confirmed.', trip.id, o.id);
    }
  });
  return queue.length;
}

/**
 * Status trip untuk tampilan:
 * DIBATALKAN | BERANGKAT | BELUM_BUKA | TUTUP | PENUH | WAR | BUKA
 */
function tripState_(trip, confirmedCount, now) {
  now = now || new Date();
  if (trip.status === TRIP_STATUS.CANCELLED) return 'DIBATALKAN';
  if (now >= parseDT_(trip.depart_at)) return 'BERANGKAT';
  if (now < parseDT_(trip.open_at)) return 'BELUM_BUKA';
  if (now > parseDT_(trip.close_at)) return 'TUTUP';
  if (confirmedCount >= Number(trip.slots)) return 'PENUH';
  if (isWarActive_(trip, now)) return 'WAR';
  return 'BUKA';
}

function isWarActive_(trip, now) {
  if (trip.limit_mode === 'WAR') return true;
  if (trip.limit_mode === 'MAX1_THEN_WAR' && trip.war_at && now >= parseDT_(trip.war_at)) return true;
  return false;
}

function tripView_(trip, maps, confirmedCount, now, waitingCount) {
  var o = clean_(trip);
  o.slots = Number(trip.slots);
  o.booked = confirmedCount;
  o.remaining = Math.max(0, o.slots - confirmedCount);
  o.waiting = waitingCount || 0;
  o.route_label = maps.routes[trip.route_id] || '-';
  o.type_label = maps.types[trip.order_type_id] || '-';
  o.state = tripState_(trip, confirmedCount, now);
  return o;
}

function countConfirmedByTrip_() {
  var counts = {};
  dbAll_('Orders').forEach(function (o) {
    if (o.status === ORDER_STATUS.CONFIRMED) counts[o.trip_id] = (counts[o.trip_id] || 0) + 1;
  });
  return counts;
}

/** p: {from, to, order_type_id?} (tanggal 'yyyy-MM-dd') */
function listTrips_(p) {
  p = p || {};
  var from = isDate_(p.from) ? p.from : todayStr_();
  var to = isDate_(p.to) ? p.to : addDays_(from, 14);
  var maps = lookupMaps_();
  var counts = countConfirmedByTrip_();
  var waits = countWaitingByTrip_();
  var now = new Date();
  return dbAll_('Trips')
    .filter(function (t) {
      return t.date >= from && t.date <= to && (!p.order_type_id || t.order_type_id === p.order_type_id);
    })
    .map(function (t) { return tripView_(t, maps, counts[t.id] || 0, now, waits[t.id] || 0); })
    .sort(function (a, b) { return a.depart_at.localeCompare(b.depart_at); });
}

/**
 * Buat trip manual (tanpa template) atau edit trip.
 * p: {id?, date, depart_time, order_type_id, route_id, slots, open_at, close_at, limit_mode, war_at, note}
 */
function saveTrip_(p) {
  var cur = p.id ? dbFind_('Trips', p.id) : null;
  if (p.id && !cur) throw new Error('Perjalanan tidak ditemukan.');
  if (cur && cur.status === TRIP_STATUS.CANCELLED) throw new Error('Perjalanan sudah dibatalkan, tidak dapat diubah.');
  if (!isDate_(p.date)) throw new Error('Tanggal tidak valid.');
  if (!isTime_(p.depart_time)) throw new Error('Jam berangkat tidak valid (HH:mm).');
  if (!dbFind_('OrderTypes', p.order_type_id)) throw new Error('Jenis order tidak valid.');
  if (!dbFind_('Routes', p.route_id)) throw new Error('Rute tidak valid.');
  if (!isDT_(p.open_at) || !isDT_(p.close_at)) throw new Error('Waktu buka/expire tidak valid.');
  if (LIMIT_MODES.indexOf(p.limit_mode) < 0) throw new Error('Mode batas order tidak valid.');
  var warAt = '';
  if (p.limit_mode === 'MAX1_THEN_WAR') {
    if (!isDT_(p.war_at)) throw new Error('Waktu mulai war tidak valid.');
    warAt = p.war_at;
  }
  var booked = cur ? confirmedOrders_(cur.id).length : 0;
  var slots = intIn_(p.slots, 1, undefined, 'Slot');
  if (slots < booked) {
    throw new Error('Slot tidak boleh kurang dari jumlah order aktif (' + booked + '). Batalkan order dulu.');
  }
  if (cur && cur.order_type_id !== p.order_type_id) {
    var anyOrder = dbWhere_('Orders', function (o) { return o.trip_id === cur.id; }).length;
    if (anyOrder) throw new Error('Jenis order tidak dapat diubah karena perjalanan sudah memiliki order.');
  }
  var t = {
    date: p.date,
    depart_time: p.depart_time,
    depart_at: p.date + ' ' + p.depart_time,
    order_type_id: p.order_type_id,
    route_id: p.route_id,
    slots: String(slots),
    open_at: p.open_at,
    close_at: p.close_at,
    limit_mode: p.limit_mode,
    war_at: warAt,
    note: str_(p.note)
  };
  validateTimes_(t, t.limit_mode);
  if (cur) {
    var saved = dbUpdate_('Trips', cur.id, t);
    promoteWaiting_(saved);
    return clean_(saved);
  }
  t.id = genId_('TR');
  t.template_id = '';
  t.status = TRIP_STATUS.ACTIVE;
  t.cancel_reason = '';
  return clean_(dbInsert_('Trips', t));
}

/** Tambah slot (p.add > 0). */
function addSlots_(p) {
  var trip = dbFind_('Trips', p.id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  if (trip.status === TRIP_STATUS.CANCELLED) throw new Error('Perjalanan sudah dibatalkan.');
  var add = intIn_(p.add, 1, undefined, 'Jumlah tambahan slot');
  var updated = dbUpdate_('Trips', trip.id, { slots: String(Number(trip.slots) + add) });
  promoteWaiting_(updated);
  return clean_(updated);
}

/** Batalkan seluruh perjalanan, semua order aktif dibatalkan dan customer dinotifikasi. */
function cancelTrip_(actor, p) {
  var trip = dbFind_('Trips', p.id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  if (trip.status === TRIP_STATUS.CANCELLED) throw new Error('Perjalanan sudah dibatalkan.');
  var reason = str_(p.reason);
  dbUpdate_('Trips', trip.id, { status: TRIP_STATUS.CANCELLED, cancel_reason: reason });
  var maps = lookupMaps_();
  var label = tripLabel_(trip, maps);
  var notified = {};
  var ts = nowStr_();
  confirmedOrders_(trip.id).concat(waitingOrders_(trip.id)).forEach(function (o) {
    dbUpdate_('Orders', o.id, {
      status: ORDER_STATUS.CANCELLED_TRIP,
      cancelled_at: ts,
      cancelled_by: actor.id,
      cancel_reason: reason
    });
    if (o.customer_id && !notified[o.customer_id]) {
      notified[o.customer_id] = true;
      notify_(o.customer_id, 'Perjalanan dibatalkan',
        'Perjalanan ' + label + ' dibatalkan oleh operation. Semua order Anda pada perjalanan ini dibatalkan.' +
        (reason ? ' Alasan: ' + reason : ''), trip.id, '');
    }
  });
  return true;
}

function tripLabel_(trip, maps) {
  return (maps.types[trip.order_type_id] || '') + ' ' + (maps.routes[trip.route_id] || '') +
    ' (' + trip.depart_at + ' WITA)';
}

/** Detail trip + semua order (manifest) untuk operation. */
/**
 * Manifest order per trip untuk tampilan operation.
 * @param tripIds objek {trip_id: true}
 * @return {trip_id: [order view, urut waktu dibuat]}
 */
function ordersViewByTrip_(tripIds) {
  var users = {};
  dbAll_('Users').forEach(function (u) { users[u.id] = u.display_name + ' (' + u.username + ')'; });
  var out = {};
  dbAll_('Orders').forEach(function (o) {
    if (!tripIds[o.trip_id]) return;
    var v = clean_(o);
    v.extra = parseExtra_(o.extra_json);
    v.customer_label = o.customer_id ? (users[o.customer_id] || o.customer_id) : 'Walk-in (operation)';
    v.created_by_label = users[o.created_by] || '';
    v.queue_at = o.queue_at || o.created_at;
    (out[o.trip_id] = out[o.trip_id] || []).push(v);
  });
  Object.keys(out).forEach(function (k) {
    out[k].sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
  });
  return out;
}

/** Perjalanan + order dalam satu rentang tanggal (untuk cetak manifest harian/mingguan). p: {from, to, order_type_id?} */
function manifestRange_(p) {
  var trips = listTrips_(p);
  var ids = {};
  trips.forEach(function (t) { ids[t.id] = true; });
  return { trips: trips, trip_orders: ordersViewByTrip_(ids) };
}

function tripDetail_(p) {
  var trip = dbFind_('Trips', p.id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  var maps = lookupMaps_();
  var ids = {};
  ids[trip.id] = true;
  var orders = ordersViewByTrip_(ids)[trip.id] || [];
  var booked = orders.filter(function (o) { return o.status === ORDER_STATUS.CONFIRMED; }).length;
  var type = listOrderTypes_(true).filter(function (t) { return t.id === trip.order_type_id; })[0];
  var waiting = orders.filter(function (o) { return o.status === ORDER_STATUS.WAITING; }).length;
  return { trip: tripView_(trip, maps, booked, new Date(), waiting), orders: orders, fields: type ? type.fields : [] };
}
