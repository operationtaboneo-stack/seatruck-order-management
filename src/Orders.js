/**
 * Order: dibuat customer (dengan aturan masa buka/expire, slot, dan batas per customer),
 * walk-in oleh operation, pembatalan oleh customer maupun operation.
 */

function parseExtra_(json) {
  if (!json) return {};
  try { return JSON.parse(json); } catch (e) { return {}; }
}

function fieldsForType_(orderTypeId) {
  return dbWhere_('OrderTypeFields', function (f) { return f.order_type_id === orderTypeId; })
    .map(publicField_)
    .sort(function (a, b) { return a.sort - b.sort; });
}

/**
 * Validasi isian field dinamis. extra: {field_id: value}
 * @return objek {label: value} untuk disimpan.
 */
function validateExtra_(fields, extra) {
  extra = extra || {};
  var out = {};
  fields.forEach(function (f) {
    var v = str_(extra[f.id]);
    if (!v) {
      if (f.required) throw new Error('Field "' + f.label + '" wajib diisi.');
      return;
    }
    if (f.type === 'number' && !isFinite(Number(v))) throw new Error('Field "' + f.label + '" harus berupa angka.');
    if (f.type === 'date' && !isDate_(v)) throw new Error('Field "' + f.label + '" harus berupa tanggal.');
    if (f.type === 'select' && f.options.indexOf(v) < 0) throw new Error('Pilihan "' + f.label + '" tidak valid.');
    out[f.label] = f.type === 'number' ? Number(v) : v;
  });
  return out;
}

/** Customer membuat order (1 order = 1 slot). p: {trip_id, item_name, extra} */
function createOrder_(user, p) {
  var trip = dbFind_('Trips', p.trip_id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  var now = new Date();
  if (trip.status !== TRIP_STATUS.ACTIVE) throw new Error('Perjalanan ini sudah dibatalkan.');
  if (now >= parseDT_(trip.depart_at)) throw new Error('Perjalanan sudah berangkat.');
  if (now < parseDT_(trip.open_at)) throw new Error('Order belum dibuka. Order dibuka pada ' + trip.open_at + ' WITA.');
  if (now > parseDT_(trip.close_at)) throw new Error('Masa order sudah berakhir (' + trip.close_at + ' WITA).');

  var confirmed = confirmedOrders_(trip.id);
  if (confirmed.length >= Number(trip.slots)) throw new Error('Slot sudah penuh.');

  if (!isWarActive_(trip, now)) {
    var mine = confirmed.filter(function (o) { return o.customer_id === user.id; }).length;
    if (mine >= 1) {
      throw new Error(trip.limit_mode === 'MAX1_THEN_WAR'
        ? 'Anda sudah memiliki 1 order di perjalanan ini. Order tambahan bisa dilakukan saat war dimulai (' + trip.war_at + ' WITA).'
        : 'Setiap customer hanya boleh 1 order di perjalanan ini.');
    }
  }

  var itemName = str_(p.item_name);
  if (!itemName) throw new Error('Nama penumpang/barang wajib diisi.');
  var extra = validateExtra_(fieldsForType_(trip.order_type_id), p.extra);

  return clean_(dbInsert_('Orders', {
    id: genId_('OR'),
    trip_id: trip.id,
    customer_id: user.id,
    item_name: itemName,
    extra_json: JSON.stringify(extra),
    status: ORDER_STATUS.CONFIRMED,
    source: 'CUSTOMER',
    created_at: nowStr_(),
    created_by: user.id,
    cancelled_at: '',
    cancelled_by: '',
    cancel_reason: ''
  }));
}

/** Customer membatalkan order miliknya (sampai jam keberangkatan). */
function cancelMyOrder_(user, p) {
  var o = dbFind_('Orders', p.id);
  if (!o || o.customer_id !== user.id) throw new Error('Order tidak ditemukan.');
  if (o.status !== ORDER_STATUS.CONFIRMED) throw new Error('Order sudah dibatalkan.');
  var trip = dbFind_('Trips', o.trip_id);
  if (trip && new Date() >= parseDT_(trip.depart_at)) throw new Error('Perjalanan sudah berangkat, order tidak dapat dibatalkan.');
  dbUpdate_('Orders', o.id, {
    status: ORDER_STATUS.CANCELLED_BY_CUSTOMER,
    cancelled_at: nowStr_(),
    cancelled_by: user.id,
    cancel_reason: str_(p.reason)
  });
  return true;
}

/** Daftar perjalanan untuk customer (yang belum berangkat). p: {date?, order_type_id?} */
function customerTrips_(user, p) {
  p = p || {};
  var now = new Date();
  var maps = lookupMaps_();
  var counts = countConfirmedByTrip_();
  var mine = {};
  dbAll_('Orders').forEach(function (o) {
    if (o.customer_id === user.id && o.status === ORDER_STATUS.CONFIRMED) mine[o.trip_id] = (mine[o.trip_id] || 0) + 1;
  });
  return dbAll_('Trips')
    .filter(function (t) {
      return t.status === TRIP_STATUS.ACTIVE && parseDT_(t.depart_at) > now &&
        (!p.date || t.date === p.date) && (!p.order_type_id || t.order_type_id === p.order_type_id);
    })
    .map(function (t) {
      var v = tripView_(t, maps, counts[t.id] || 0, now);
      v.my_count = mine[t.id] || 0;
      v.can_order = (v.state === 'BUKA' && v.my_count < 1) || v.state === 'WAR';
      return v;
    })
    .sort(function (a, b) { return a.depart_at.localeCompare(b.depart_at); });
}

/** Riwayat order milik customer. */
function myOrders_(user) {
  var maps = lookupMaps_();
  var trips = {};
  dbAll_('Trips').forEach(function (t) { trips[t.id] = t; });
  var now = new Date();
  return dbWhere_('Orders', function (o) { return o.customer_id === user.id; })
    .map(function (o) {
      var t = trips[o.trip_id] || {};
      var v = clean_(o);
      v.extra = parseExtra_(o.extra_json);
      v.depart_at = t.depart_at || '';
      v.route_label = maps.routes[t.route_id] || '-';
      v.type_label = maps.types[t.order_type_id] || '-';
      v.trip_status = t.status || '';
      v.can_cancel = o.status === ORDER_STATUS.CONFIRMED && t.depart_at && now < parseDT_(t.depart_at);
      return v;
    })
    .sort(function (a, b) { return b.created_at.localeCompare(a.created_at); });
}

/** Operation menambah penumpang manual (nama bebas). Ditolak jika slot penuh. */
function addWalkIn_(actor, p) {
  var trip = dbFind_('Trips', p.trip_id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  if (trip.status !== TRIP_STATUS.ACTIVE) throw new Error('Perjalanan sudah dibatalkan.');
  var confirmed = confirmedOrders_(trip.id);
  if (confirmed.length >= Number(trip.slots)) {
    throw new Error('Slot penuh. Tambah slot atau batalkan order yang ada terlebih dahulu.');
  }
  var itemName = str_(p.item_name);
  if (!itemName) throw new Error('Nama penumpang/barang wajib diisi.');
  var extra = validateExtra_(fieldsForType_(trip.order_type_id), p.extra);
  return clean_(dbInsert_('Orders', {
    id: genId_('OR'),
    trip_id: trip.id,
    customer_id: '',
    item_name: itemName,
    extra_json: JSON.stringify(extra),
    status: ORDER_STATUS.CONFIRMED,
    source: 'OPERATION',
    created_at: nowStr_(),
    created_by: actor.id,
    cancelled_at: '',
    cancelled_by: '',
    cancel_reason: ''
  }));
}

/** Operation mengeluarkan / membatalkan order. Customer terkait mendapat notifikasi. */
function removeOrder_(actor, p) {
  var o = dbFind_('Orders', p.id);
  if (!o) throw new Error('Order tidak ditemukan.');
  if (o.status !== ORDER_STATUS.CONFIRMED) throw new Error('Order sudah dibatalkan.');
  var reason = str_(p.reason);
  dbUpdate_('Orders', o.id, {
    status: ORDER_STATUS.CANCELLED_BY_OPERATION,
    cancelled_at: nowStr_(),
    cancelled_by: actor.id,
    cancel_reason: reason
  });
  if (o.customer_id) {
    var trip = dbFind_('Trips', o.trip_id);
    var label = trip ? tripLabel_(trip, lookupMaps_()) : '';
    notify_(o.customer_id, 'Order dibatalkan oleh operation',
      'Order "' + o.item_name + '" pada perjalanan ' + label + ' dibatalkan oleh operation.' +
      (reason ? ' Alasan: ' + reason : ''), o.trip_id, o.id);
  }
  return true;
}
