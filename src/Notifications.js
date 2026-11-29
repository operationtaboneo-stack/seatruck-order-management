/**
 * Notifikasi in-app untuk customer.
 */

function notify_(userId, title, message, tripId, orderId) {
  return dbInsert_('Notifications', {
    id: genId_('NT'),
    user_id: userId,
    title: title,
    message: message,
    trip_id: tripId || '',
    order_id: orderId || '',
    created_at: nowStr_(),
    read: 'FALSE'
  });
}

function listNotifications_(user) {
  return dbWhere_('Notifications', function (n) { return n.user_id === user.id; })
    .map(function (n) {
      var v = clean_(n);
      v.read = bool_(n.read);
      return v;
    })
    .sort(function (a, b) { return b.created_at.localeCompare(a.created_at); })
    .slice(0, 100);
}

function unreadCount_(user) {
  return dbWhere_('Notifications', function (n) { return n.user_id === user.id && !bool_(n.read); }).length;
}

/** Tandai sudah dibaca. p.ids: array id; kosong = semua. */
function markNotificationsRead_(user, p) {
  var ids = (p && p.ids) || [];
  var sh = sheet_('Notifications');
  var col = dbHeaders_('Notifications').indexOf('read') + 1;
  dbWhere_('Notifications', function (n) {
    return n.user_id === user.id && !bool_(n.read) && (!ids.length || ids.indexOf(n.id) >= 0);
  }).forEach(function (n) {
    sh.getRange(n._row, col).setNumberFormat('@').setValue('TRUE');
  });
  delete DB_CACHE_['Notifications'];
  return true;
}
