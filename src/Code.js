/**
 * Entry point Web App + router API tunggal untuk client (google.script.run.api).
 */

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(APP_NAME)
    .setFaviconUrl('https://operationtaboneo-stack.github.io/seatruck-order-management/favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * API JSON untuk tampilan yang disajikan dari luar Apps Script (GitHub Pages).
 * Body (text/plain agar tanpa preflight CORS): {"fn": "api"|"apiLogin"|"apiLogout", "args": [...]}
 * Hasilnya sama persis dengan pemanggilan google.script.run.
 */
var POST_FNS_ = {
  api: function (a) { return api(a[0], a[1], a[2]); },
  apiLogin: function (a) { return apiLogin(a[0], a[1]); },
  apiLogout: function (a) { return apiLogout(a[0]); },
  verifyTicket: function (a) { return verifyTicket_(a[0]); } // publik: verifikasi tiket dari QR (tanpa login)
};

function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fn = POST_FNS_[body.fn];
    if (!fn || !POST_FNS_.hasOwnProperty(body.fn)) throw new Error('Fungsi tidak dikenal.');
    out = fn(Array.isArray(body.args) ? body.args : []);
  } catch (err) {
    out = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

var ALL_ROLES_ = ['admin', 'operation', 'customer', 'seatruck'];
var NOTIF_ROLES_ = ['customer', 'seatruck', 'operation'];

/**
 * Daftar action. roles: role yang boleh memanggil; write: perlu lock (mengubah data).
 */
var ACTIONS_ = {
  // ---- umum ----
  me: { roles: ALL_ROLES_, fn: function (u) { return publicUser_(u); } },
  bootstrap: { roles: ALL_ROLES_, fn: function (u) { return bootstrap_(u); } },
  dashboard: { roles: ALL_ROLES_, fn: function (u) { return dashboard_(u); } },
  changePassword: { roles: ALL_ROLES_, write: true, fn: function (u, p) { return changePassword_(u, p.old_password, p.new_password); } },
  orderTypes: { roles: ALL_ROLES_, fn: function (u, p) { return listOrderTypes_(u.role === 'admin' && p.include_inactive); } },
  routes: { roles: ALL_ROLES_, fn: function (u, p) { return listRoutes_(u.role !== 'customer' && p.include_inactive); } },

  // ---- admin ----
  listUsers: { roles: ['admin'], fn: function () { return adminListUsers_(); } },
  saveUser: { roles: ['admin'], write: true, fn: function (u, p) { return adminSaveUser_(u, p); } },
  resetPassword: { roles: ['admin'], write: true, fn: function (u, p) { return adminResetPassword_(p); } },
  deleteUser: { roles: ['admin'], write: true, fn: function (u, p) { return adminDeleteUser_(u, p); } },
  saveOrderType: { roles: ['admin'], write: true, fn: function (u, p) { return adminSaveOrderType_(p); } },
  saveField: { roles: ['admin'], write: true, fn: function (u, p) { return adminSaveField_(p); } },
  deleteField: { roles: ['admin'], write: true, fn: function (u, p) { return adminDeleteField_(p); } },

  // ---- admin & operation ----
  reasons: { roles: ['admin', 'operation', 'customer'], fn: function (u, p) { return listReasons_(u.role !== 'customer' && p.include_inactive); } },
  saveReason: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return saveReason_(p); } },
  deleteReason: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return deleteReason_(p); } },
  customers: { roles: ['operation'], fn: function () { return listCustomers_(); } },
  blockCustomer: { roles: ['operation'], write: true, fn: function (u, p) { return blockCustomer_(u, p); } },
  unblockCustomer: { roles: ['operation'], write: true, fn: function (u, p) { return unblockCustomer_(u, p); } },
  saveRoute: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return saveRoute_(p); } },
  deleteRoute: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return deleteRoute_(p); } },

  // ---- operation ----
  listTemplates: { roles: ['operation'], fn: function () { return listTemplates_(); } },
  saveTemplate: { roles: ['operation'], write: true, fn: function (u, p) { return saveTemplate_(p); } },
  deleteTemplate: { roles: ['operation'], write: true, fn: function (u, p) { return deleteTemplate_(p); } },
  generateTrips: { roles: ['operation'], write: true, fn: function (u, p) { return generateTrips_(p.template_id || null); } },
  listTrips: { roles: ['operation', 'seatruck'], fn: function (u, p) { return listTrips_(p); } },
  tripDetail: { roles: ['operation', 'seatruck'], fn: function (u, p) { return tripDetail_(p); } },
  manifestRange: { roles: ['operation', 'seatruck'], fn: function (u, p) { return manifestRange_(p); } },
  saveTrip: { roles: ['operation'], write: true, fn: function (u, p) { return saveTrip_(p); } },
  addSlots: { roles: ['operation'], write: true, fn: function (u, p) { return addSlots_(p); } },
  cancelTrip: { roles: ['operation'], write: true, fn: function (u, p) { return cancelTrip_(u, p); } },
  addWalkIn: { roles: ['operation'], write: true, fn: function (u, p) { return addWalkIn_(u, p); } },
  moveOrder: { roles: ['operation'], write: true, fn: function (u, p) { return moveOrder_(u, p); } },
  removeOrder: { roles: ['operation'], write: true, fn: function (u, p) { return removeOrder_(u, p); } },

  // ---- customer ----
  customerTrips: { roles: ['customer'], fn: function (u, p) { return customerTrips_(u, p); } },
  createOrder: { roles: ['customer'], write: true, fn: function (u, p) { return createOrder_(u, p); } },
  myOrders: { roles: ['customer', 'operation'], fn: function (u) { return myOrders_(u); } },
  cancelMyOrder: { roles: ['customer'], write: true, fn: function (u, p) { return cancelMyOrder_(u, p); } },
  notifications: { roles: NOTIF_ROLES_, fn: function (u) { return listNotifications_(u); } },
  unreadCount: { roles: NOTIF_ROLES_, fn: function (u) { return unreadCount_(u); } },
  markRead: { roles: NOTIF_ROLES_, write: true, fn: function (u, p) { return markNotificationsRead_(u, p); } },

  // ---- pengantaran di site ----
  sites: { roles: ALL_ROLES_, fn: function (u, p) { return listSites_(u.role !== 'customer' && u.role !== 'seatruck' && p.include_inactive); } },
  saveSite: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return saveSite_(p); } },
  deleteSite: { roles: ['admin', 'operation'], write: true, fn: function (u, p) { return deleteSite_(p); } },
  fleets: { roles: ['customer', 'operation'], fn: function () { return listFleets_(); } },
  seatrucks: { roles: ['operation'], fn: function () { return listSeatrucks_(); } },
  deliverySchedules: { roles: ['operation'], fn: function () { return listDeliverySchedules_(); } },
  saveDeliverySchedule: { roles: ['operation'], write: true, fn: function (u, p) { return saveDeliverySchedule_(p); } },
  deleteDeliverySchedule: { roles: ['operation'], write: true, fn: function (u, p) { return deleteDeliverySchedule_(p); } },
  generateDeliverySessions: { roles: ['operation'], write: true, fn: function () { return generateDeliverySessions_(); } },
  deliverySessions: { roles: ['operation'], fn: function (u, p) { return listDeliverySessions_(p); } },
  saveDeliverySession: { roles: ['operation'], write: true, fn: function (u, p) { return saveDeliverySession_(p); } },
  cancelDeliverySession: { roles: ['operation'], write: true, fn: function (u, p) { return cancelDeliverySession_(u, p); } },
  deliverySessionDetail: { roles: ['operation'], fn: function (u, p) { return deliverySessionDetail_(p); } },
  publishSession: { roles: ['operation'], write: true, fn: function (u, p) { return publishSession_(u, p); } },
  urgentQueue: { roles: ['operation'], fn: function () { return urgentQueue_(); } },
  approveUrgent: { roles: ['operation'], write: true, fn: function (u, p) { return approveUrgent_(u, p); } },
  rejectDelivery: { roles: ['operation'], write: true, fn: function (u, p) { return rejectDelivery_(u, p); } },
  opsSaveDelivery: { roles: ['operation'], write: true, fn: function (u, p) { return opsSaveDelivery_(u, p); } },
  assignDelivery: { roles: ['operation'], write: true, fn: function (u, p) { return assignDelivery_(u, p); } },
  rescheduleDelivery: { roles: ['operation'], write: true, fn: function (u, p) { return rescheduleDelivery_(u, p); } },
  openDeliverySessions: { roles: ['customer'], fn: function (u) { return openDeliverySessions_(u); } },
  createDeliveryRequest: { roles: ['customer'], write: true, fn: function (u, p) { return createDeliveryRequest_(u, p); } },
  myDeliveries: { roles: ['customer'], fn: function (u) { return myDeliveries_(u); } },
  cancelMyDelivery: { roles: ['customer', 'operation'], write: true, fn: function (u, p) { return cancelMyDelivery_(u, p); } },
  myTasks: { roles: ['seatruck'], fn: function (u, p) { return myTasks_(u, p); } },
  markPicked: { roles: ['seatruck'], write: true, fn: function (u, p) { return markPicked_(u, p); } },
  markDelivered: { roles: ['seatruck'], write: true, fn: function (u, p) { return markDelivered_(u, p); } },
  markFailed: { roles: ['seatruck'], write: true, fn: function (u, p) { return markFailed_(u, p); } }
};

/** Login (tanpa token). */
function apiLogin(username, password) {
  try {
    return { ok: true, data: login_(username, password) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function apiLogout(token) {
  logout_(token);
  return { ok: true };
}

/**
 * Router utama. Selalu mengembalikan {ok, data, bundle?} atau {ok:false, error, code?}.
 * Action tulis yang sukses juga membawa `bundle` (data terbaru, lihat bootstrap_)
 * supaya client tidak perlu memanggil server lagi untuk memperbarui tampilan.
 */
function api(action, token, payload) {
  var res = runAction_(action, token, payload);
  if (res.ok && res._user) {
    try {
      res.bundle = bootstrap_(res._user); // dibangun setelah lock dilepas
    } catch (e) {
      // data utama sudah tersimpan; client akan sync ulang sendiri
    }
  }
  delete res._user;
  return res;
}

function runAction_(action, token, payload) {
  var lock = null;
  try {
    var def = ACTIONS_[action];
    if (!def) throw new Error('Aksi tidak dikenal: ' + action);
    var user = sessionUser_(token);
    if (def.roles.indexOf(user.role) < 0) throw new Error('Anda tidak memiliki akses untuk aksi ini.');
    if (bool_(user.must_change_password) && action !== 'changePassword' && action !== 'me') {
      throw new Error('Silakan ganti password terlebih dahulu.');
    }
    if (def.write) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, silakan coba lagi.');
      DB_CACHE_ = {}; // baca ulang data terbaru setelah mendapat lock
    }
    var data = def.fn(user, payload || {});
    if (def.write) SpreadsheetApp.flush();
    var res = { ok: true, data: data };
    if (def.write) res._user = dbFind_('Users', user.id) || user;
    return res;
  } catch (e) {
    if (e.message === 'SESSION_EXPIRED') {
      return { ok: false, code: 'SESSION_EXPIRED', error: 'Sesi berakhir, silakan login kembali.' };
    }
    return { ok: false, error: e.message };
  } finally {
    if (lock) lock.releaseLock();
  }
}
