/**
 * Master data rute (dikelola admin & operation).
 */

function listRoutes_(includeInactive) {
  return dbAll_('Routes')
    .filter(function (r) { return !isArchived_(r) && (includeInactive || bool_(r.active)); })
    .map(function (r) {
      return { id: r.id, origin: r.origin, destination: r.destination, active: bool_(r.active) };
    })
    .sort(function (a, b) {
      return (a.origin + a.destination).localeCompare(b.origin + b.destination);
    });
}

/** p: {id?, origin, destination, active} */
function saveRoute_(p) {
  var origin = str_(p.origin);
  var destination = str_(p.destination);
  if (!origin || !destination) throw new Error('Asal dan tujuan wajib diisi.');
  var dup = dbAll_('Routes').filter(function (r) {
    return !isArchived_(r) && r.origin.toLowerCase() === origin.toLowerCase() &&
      r.destination.toLowerCase() === destination.toLowerCase() && r.id !== p.id;
  });
  if (dup.length) throw new Error('Rute tersebut sudah ada.');
  var obj = { origin: origin, destination: destination, active: bool_(p.active) ? 'TRUE' : 'FALSE' };
  if (p.id) return clean_(dbUpdate_('Routes', p.id, obj));
  obj.id = genId_('RT');
  return clean_(dbInsert_('Routes', obj));
}

/* ============================== SITE ============================== */

function listSites_(includeInactive) {
  return dbAll_('Sites')
    .filter(function (s) { return !isArchived_(s) && (includeInactive || bool_(s.active)); })
    .map(function (s) { return { id: s.id, name: s.name, active: bool_(s.active) }; })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
}

/** p: {id?, name, active} */
function saveSite_(p) {
  var name = str_(p.name);
  if (!name) throw new Error('Nama site wajib diisi.');
  var dup = dbAll_('Sites').filter(function (s) { return !isArchived_(s) && s.name.toLowerCase() === name.toLowerCase() && s.id !== p.id; });
  if (dup.length) throw new Error('Site tersebut sudah ada.');
  var obj = { name: name, active: bool_(p.active) ? 'TRUE' : 'FALSE' };
  if (p.id) {
    if (!dbFind_('Sites', p.id)) throw new Error('Site tidak ditemukan.');
    return clean_(dbUpdate_('Sites', p.id, obj));
  }
  obj.id = genId_('ST');
  return clean_(dbInsert_('Sites', obj));
}

function siteMap_() {
  var m = {};
  dbAll_('Sites').forEach(function (s) { m[s.id] = s.name; });
  return m;
}

/* ===================== HAPUS AMAN (rute & site) ===================== */

/** Arsipkan (punya riwayat) atau hapus permanen (belum pernah dipakai). */
function archiveOrDelete_(sheetName, id, hasHistory) {
  if (hasHistory) {
    dbUpdate_(sheetName, id, { active: 'FALSE', deleted_at: nowStr_() });
    return { mode: 'archived' };
  }
  dbDelete_(sheetName, id);
  return { mode: 'deleted' };
}

/** Hapus rute. Ditolak jika masih dipakai template atau perjalanan aktif yang belum berangkat. */
function deleteRoute_(p) {
  var r = dbFind_('Routes', p.id);
  if (!r || isArchived_(r)) throw new Error('Rute tidak ditemukan.');
  var tpl = dbWhere_('Templates', function (t) { return t.route_id === r.id; });
  if (tpl.length) {
    throw new Error('Rute masih dipakai ' + tpl.length + ' template jadwal rutin (' +
      tpl.slice(0, 3).map(function (t) { return t.name; }).join(', ') + '). Ubah atau hapus template tersebut dulu.');
  }
  var now = new Date();
  var trips = dbWhere_('Trips', function (t) { return t.route_id === r.id; });
  var upcoming = trips.filter(function (t) { return t.status === TRIP_STATUS.ACTIVE && parseDT_(t.depart_at) > now; });
  if (upcoming.length) {
    throw new Error('Rute masih dipakai ' + upcoming.length + ' perjalanan aktif yang belum berangkat. Batalkan atau ubah perjalanan tersebut dulu.');
  }
  return archiveOrDelete_('Routes', r.id, trips.length > 0);
}

/** Hapus site. Ditolak jika masih dipakai jadwal sesi rutin atau sesi aktif hari ini / mendatang. */
function deleteSite_(p) {
  var s = dbFind_('Sites', p.id);
  if (!s || isArchived_(s)) throw new Error('Site tidak ditemukan.');
  var sched = dbWhere_('DeliverySchedules', function (x) { return x.site_id === s.id; });
  if (sched.length) throw new Error('Site masih dipakai ' + sched.length + ' jadwal sesi rutin. Hapus jadwal tersebut dulu.');
  var today = todayStr_();
  var sessions = dbWhere_('DeliverySessions', function (x) { return x.site_id === s.id; });
  var upcoming = sessions.filter(function (x) { return x.status === SESSION_STATUS.ACTIVE && x.date >= today; });
  if (upcoming.length) {
    throw new Error('Site masih punya ' + upcoming.length + ' sesi pengantaran aktif hari ini / mendatang. Batalkan sesi tersebut dulu.');
  }
  var history = sessions.length > 0 || dbWhere_('Deliveries', function (d) { return d.site_id === s.id; }).length > 0;
  return archiveOrDelete_('Sites', s.id, history);
}

/** Map id -> label rute dan jenis untuk tampilan. */
function lookupMaps_() {
  var routes = {};
  dbAll_('Routes').forEach(function (r) { routes[r.id] = r.origin + ' → ' + r.destination; });
  var types = {};
  dbAll_('OrderTypes').forEach(function (t) { types[t.id] = t.name; });
  return { routes: routes, types: types };
}
