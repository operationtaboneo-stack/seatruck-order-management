/**
 * Daftar customer untuk operation + blokir order berjangka waktu.
 */

/** Apakah customer sedang diblokir (blocked_until masih di masa depan). */
function isBlocked_(u) {
  if (!u || !u.blocked_until) return false;
  var until = parseDT_(u.blocked_until);
  return !!until && new Date() < until;
}

function blockMessage_(u) {
  return 'Akun Anda diblokir dari membuat order sampai ' + u.blocked_until + ' WITA.' +
    (u.block_reason ? ' Alasan: ' + u.block_reason : '');
}

function listCustomers_() {
  var counts = {}, last = {};
  dbAll_('Orders').forEach(function (o) {
    if (!o.customer_id) return;
    counts[o.customer_id] = (counts[o.customer_id] || 0) + 1;
    if (!last[o.customer_id] || o.created_at > last[o.customer_id]) last[o.customer_id] = o.created_at;
  });
  return dbAll_('Users')
    .filter(function (u) { return u.role === 'customer' && !isArchived_(u); })
    .map(function (u) {
      var blocked = isBlocked_(u);
      return {
        id: u.id,
        username: u.username,
        display_name: u.display_name,
        active: bool_(u.active),
        order_count: counts[u.id] || 0,
        last_order_at: last[u.id] || '',
        blocked: blocked,
        blocked_until: blocked ? u.blocked_until : '',
        block_reason: blocked ? u.block_reason : ''
      };
    })
    .sort(function (a, b) { return a.display_name.localeCompare(b.display_name); });
}

/** p: {id, until ('yyyy-MM-dd HH:mm' WITA), reason?} */
function blockCustomer_(actor, p) {
  var u = dbFind_('Users', p.id);
  if (!u || u.role !== 'customer' || isArchived_(u)) throw new Error('Customer tidak ditemukan.');
  var until = str_(p.until);
  if (!isDT_(until)) throw new Error('Waktu akhir blokir tidak valid.');
  if (parseDT_(until) <= new Date()) throw new Error('Waktu akhir blokir harus di masa depan.');
  var reason = str_(p.reason).slice(0, 200);
  var upd = dbUpdate_('Users', u.id, { blocked_until: until, block_reason: reason, blocked_by: actor.id });
  notify_(u.id, 'Akun diblokir dari order', blockMessage_(upd), '', '');
  return true;
}

function unblockCustomer_(actor, p) {
  var u = dbFind_('Users', p.id);
  if (!u || u.role !== 'customer' || isArchived_(u)) throw new Error('Customer tidak ditemukan.');
  dbUpdate_('Users', u.id, { blocked_until: '', block_reason: '', blocked_by: '' });
  notify_(u.id, 'Blokir order dibuka', 'Blokir order pada akun Anda telah dibuka oleh operation. Anda dapat membuat order kembali.', '', '');
  return true;
}
