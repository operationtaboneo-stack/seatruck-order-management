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
  var me = dbFind_('Users', user.id);
  if (isBlocked_(me)) throw new Error(blockMessage_(me));
  var trip = dbFind_('Trips', p.trip_id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  var now = new Date();
  if (trip.status !== TRIP_STATUS.ACTIVE) throw new Error('Perjalanan ini sudah dibatalkan.');
  if (now >= parseDT_(trip.depart_at)) throw new Error('Perjalanan sudah berangkat.');
  if (now < parseDT_(trip.open_at)) throw new Error('Order belum dibuka. Order dibuka pada ' + trip.open_at + ' WITA.');
  if (now > parseDT_(trip.close_at)) throw new Error('Masa order sudah berakhir (' + trip.close_at + ' WITA).');

  var confirmed = confirmedOrders_(trip.id);
  // Slot penuh bukan alasan menolak: order masuk waiting list.
  var isFull = confirmed.length >= Number(trip.slots);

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
  var reason = requireReason_(p.reason);
  var detail = str_(p.detail).slice(0, 200);
  var extra = validateExtra_(fieldsForType_(trip.order_type_id), p.extra);

  return clean_(dbInsert_('Orders', {
    id: genId_('OR'),
    trip_id: trip.id,
    customer_id: user.id,
    item_name: itemName,
    reason: reason,
    detail: detail,
    extra_json: JSON.stringify(extra),
    status: isFull ? ORDER_STATUS.WAITING : ORDER_STATUS.CONFIRMED,
    source: 'CUSTOMER',
    queue_at: nowStr_(),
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
  if (o.status !== ORDER_STATUS.CONFIRMED && o.status !== ORDER_STATUS.WAITING) throw new Error('Order sudah dibatalkan.');
  var trip = dbFind_('Trips', o.trip_id);
  if (trip && new Date() >= parseDT_(trip.depart_at)) throw new Error('Perjalanan sudah berangkat, order tidak dapat dibatalkan.');
  var wasConfirmed = o.status === ORDER_STATUS.CONFIRMED;
  dbUpdate_('Orders', o.id, {
    status: ORDER_STATUS.CANCELLED_BY_CUSTOMER,
    cancelled_at: nowStr_(),
    cancelled_by: user.id,
    cancel_reason: str_(p.reason)
  });
  if (wasConfirmed) promoteWaiting_(trip);
  return true;
}

/** Daftar perjalanan untuk customer (yang belum berangkat). p: {date?, order_type_id?} */
function customerTrips_(user, p) {
  p = p || {};
  var now = new Date();
  var maps = lookupMaps_();
  var counts = countConfirmedByTrip_();
  var waits = countWaitingByTrip_();
  var blockedUser = dbFind_('Users', user.id);
  var blocked = isBlocked_(blockedUser);
  var mine = {}, myWait = {};
  dbAll_('Orders').forEach(function (o) {
    if (o.customer_id !== user.id) return;
    if (o.status === ORDER_STATUS.CONFIRMED) mine[o.trip_id] = (mine[o.trip_id] || 0) + 1;
    else if (o.status === ORDER_STATUS.WAITING) myWait[o.trip_id] = (myWait[o.trip_id] || 0) + 1;
  });
  return dbAll_('Trips')
    .filter(function (t) {
      return t.status === TRIP_STATUS.ACTIVE && parseDT_(t.depart_at) > now &&
        (!p.date || t.date === p.date) && (!p.order_type_id || t.order_type_id === p.order_type_id);
    })
    .map(function (t) {
      var v = tripView_(t, maps, counts[t.id] || 0, now, waits[t.id] || 0);
      v.my_count = mine[t.id] || 0;
      v.my_waiting = myWait[t.id] || 0;
      v.is_full = v.booked >= v.slots;
      // Saat penuh order tetap boleh (masuk waiting list); batas per customer hanya dihitung dari order confirmed.
      var openState = v.state === 'BUKA' || v.state === 'WAR' || v.state === 'PENUH';
      v.can_order = !blocked && openState && (isWarActive_(t, now) || v.my_count < 1);
      v.blocked = blocked;
      v.blocked_until = blocked ? blockedUser.blocked_until : '';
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
  var byCreator = user.role === 'operation'; // operation: order walk-in yang ia buat sendiri
  return dbWhere_('Orders', function (o) { return byCreator ? o.created_by === user.id : o.customer_id === user.id; })
    .map(function (o) {
      var t = trips[o.trip_id] || {};
      var v = clean_(o);
      v.extra = parseExtra_(o.extra_json);
      v.depart_at = t.depart_at || '';
      v.route_label = maps.routes[t.route_id] || '-';
      v.type_label = maps.types[t.order_type_id] || '-';
      v.trip_status = t.status || '';
      v.can_cancel = (o.status === ORDER_STATUS.CONFIRMED || o.status === ORDER_STATUS.WAITING) && t.depart_at && now < parseDT_(t.depart_at);
      v.ticket_token = ticketToken_(o.id);
      return v;
    })
    .sort(function (a, b) { return b.created_at.localeCompare(a.created_at); });
}

/* ============================ TIKET ============================ */

/** Token verifikasi tiket: SHA-256(rahasia + id), 10 heksa pertama. Rahasia = Script Property TICKET_SECRET (dibuat otomatis). */
function ticketToken_(orderId) {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('TICKET_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('TICKET_SECRET', secret);
  }
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret + '|' + orderId, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b)).toString(16)).slice(-2); }).join('').slice(0, 10);
}

/**
 * Verifikasi tiket dari kode QR "ID.TOKEN" (publik, tanpa login). Hanya mengembalikan data terbatas.
 * status: VALID | SUDAH_BERANGKAT | DIBATALKAN | PERJALANAN_DIBATALKAN
 */
function verifyTicket_(code) {
  var m = String(code || '').trim().match(/^([A-Za-z0-9-]{4,40})\.([0-9a-f]{10})$/);
  if (!m) return { ok: false, error: 'Kode tiket tidak valid.' };
  var o = dbFind_('Orders', m[1]);
  if (!o || ticketToken_(o.id) !== m[2]) return { ok: false, error: 'Tiket tidak ditemukan atau kode tidak valid.' };
  var trip = dbFind_('Trips', o.trip_id) || {};
  var maps = lookupMaps_();
  var owner = o.customer_id ? dbFind_('Users', o.customer_id) : null;
  var status;
  if (trip.status === TRIP_STATUS.CANCELLED || o.status === ORDER_STATUS.CANCELLED_TRIP) status = 'PERJALANAN_DIBATALKAN';
  else if (o.status === ORDER_STATUS.WAITING) status = 'WAITING_LIST';
  else if (o.status !== ORDER_STATUS.CONFIRMED) status = 'DIBATALKAN';
  else if (trip.depart_at && new Date() >= parseDT_(trip.depart_at)) status = 'SUDAH_BERANGKAT';
  else status = 'VALID';
  return {
    ok: true,
    data: {
      id: o.id,
      status: status,
      item_name: o.item_name,
      route_label: maps.routes[trip.route_id] || '-',
      type_label: maps.types[trip.order_type_id] || '-',
      depart_at: trip.depart_at || '',
      fleet: owner ? owner.display_name : 'Walk-in',
      extra: parseExtra_(o.extra_json),
      created_at: o.created_at,
      server_time: Date.now()
    }
  };
}

/** Operation menambah penumpang manual (nama bebas). Jika slot penuh, masuk waiting list. */
function addWalkIn_(actor, p) {
  var trip = dbFind_('Trips', p.trip_id);
  if (!trip) throw new Error('Perjalanan tidak ditemukan.');
  if (trip.status !== TRIP_STATUS.ACTIVE) throw new Error('Perjalanan sudah dibatalkan.');
  var isFull = confirmedOrders_(trip.id).length >= Number(trip.slots);
  var itemName = str_(p.item_name);
  if (!itemName) throw new Error('Nama penumpang/barang wajib diisi.');
  var reason = requireReason_(p.reason);
  var extra = validateExtra_(fieldsForType_(trip.order_type_id), p.extra);
  var detail = str_(p.detail).slice(0, 200);
  return clean_(dbInsert_('Orders', {
    id: genId_('OR'),
    trip_id: trip.id,
    customer_id: '',
    item_name: itemName,
    reason: reason,
    detail: detail,
    extra_json: JSON.stringify(extra),
    status: isFull ? ORDER_STATUS.WAITING : ORDER_STATUS.CONFIRMED,
    source: 'OPERATION',
    queue_at: nowStr_(),
    created_at: nowStr_(),
    created_by: actor.id,
    cancelled_at: '',
    cancelled_by: '',
    cancel_reason: ''
  }));
}

/**
 * Operation memindahkan order antara penumpang (CONFIRMED) dan waiting list (WAITING).
 * p: {id, to: 'CONFIRMED' | 'WAITING'}. Tidak memicu auto-promote (pengaturan manual).
 */
function moveOrder_(actor, p) {
  var o = dbFind_('Orders', p.id);
  if (!o) throw new Error('Order tidak ditemukan.');
  var to = p.to === 'WAITING' ? ORDER_STATUS.WAITING : (p.to === 'CONFIRMED' ? ORDER_STATUS.CONFIRMED : '');
  if (!to) throw new Error('Tujuan pemindahan tidak valid.');
  if (o.status !== ORDER_STATUS.CONFIRMED && o.status !== ORDER_STATUS.WAITING) throw new Error('Order sudah dibatalkan.');
  if (o.status === to) return true;
  var trip = dbFind_('Trips', o.trip_id);
  if (!trip || trip.status !== TRIP_STATUS.ACTIVE) throw new Error('Perjalanan sudah dibatalkan.');
  var label = tripLabel_(trip, lookupMaps_());
  if (to === ORDER_STATUS.CONFIRMED) {
    if (confirmedOrders_(trip.id).length >= Number(trip.slots)) {
      throw new Error('Slot penuh. Pindahkan penumpang lain ke waiting list atau tambah slot terlebih dahulu.');
    }
    dbUpdate_('Orders', o.id, { status: to });
    if (o.customer_id) {
      notify_(o.customer_id, 'Order naik dari waiting list',
        'Order "' + o.item_name + '" pada perjalanan ' + label + ' kini berstatus confirmed.', trip.id, o.id);
    }
  } else {
    dbUpdate_('Orders', o.id, { status: to, queue_at: nowStr_() });
    if (o.customer_id) {
      notify_(o.customer_id, 'Order dipindah ke waiting list',
        'Order "' + o.item_name + '" pada perjalanan ' + label + ' dipindahkan ke waiting list oleh operation.', trip.id, o.id);
    }
  }
  return true;
}

/** Operation mengeluarkan / membatalkan order. Customer terkait mendapat notifikasi. */
function removeOrder_(actor, p) {
  var o = dbFind_('Orders', p.id);
  if (!o) throw new Error('Order tidak ditemukan.');
  if (o.status !== ORDER_STATUS.CONFIRMED && o.status !== ORDER_STATUS.WAITING) throw new Error('Order sudah dibatalkan.');
  var reason = str_(p.reason);
  var wasConfirmed = o.status === ORDER_STATUS.CONFIRMED;
  dbUpdate_('Orders', o.id, {
    status: ORDER_STATUS.CANCELLED_BY_OPERATION,
    cancelled_at: nowStr_(),
    cancelled_by: actor.id,
    cancel_reason: reason
  });
  var trip = dbFind_('Trips', o.trip_id);
  if (wasConfirmed) promoteWaiting_(trip);
  if (o.customer_id) {
    var label = trip ? tripLabel_(trip, lookupMaps_()) : '';
    notify_(o.customer_id, 'Order dibatalkan oleh operation',
      'Order "' + o.item_name + '" pada perjalanan ' + label + ' dibatalkan oleh operation.' +
      (reason ? ' Alasan: ' + reason : ''), o.trip_id, o.id);
  }
  return true;
}
