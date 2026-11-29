/**
 * Fitur admin: kelola user, jenis order, dan field dinamis per jenis.
 */

/* ============================ USERS ============================ */

function adminListUsers_() {
  return dbAll_('Users').filter(function (u) { return !isArchived_(u); }).map(publicUser_).sort(function (a, b) {
    return a.role.localeCompare(b.role) || a.username.localeCompare(b.username);
  });
}

/**
 * Tambah / ubah user.
 * p: {id?, username, role, display_name, active, password? (wajib saat tambah)}
 */
function adminSaveUser_(actor, p) {
  var username = str_(p.username);
  var role = str_(p.role);
  var displayName = str_(p.display_name);
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(username)) {
    throw new Error('Username 3-30 karakter (huruf, angka, titik, minus, underscore).');
  }
  if (ROLES.indexOf(role) < 0) throw new Error('Role tidak valid.');
  if (!displayName) throw new Error('Nama tampilan wajib diisi (untuk customer: nama fleet).');
  var dup = findUserByUsername_(username);
  var active = bool_(p.active) ? 'TRUE' : 'FALSE';

  if (p.id) {
    var cur = dbFind_('Users', p.id);
    if (!cur) throw new Error('User tidak ditemukan.');
    if (dup && dup.id !== cur.id) throw new Error('Username sudah dipakai.');
    if (cur.id === actor.id && (role !== 'admin' || active !== 'TRUE')) {
      throw new Error('Anda tidak dapat menonaktifkan atau mengubah role akun Anda sendiri.');
    }
    var patch = { username: username, role: role, display_name: displayName, active: active };
    if (p.password) {
      validatePassword_(p.password);
      var s = newSalt_();
      patch.salt = s;
      patch.password_hash = hashPassword_(String(p.password), s);
      patch.must_change_password = 'TRUE';
    }
    return publicUser_(dbUpdate_('Users', cur.id, patch));
  }

  if (dup) throw new Error('Username sudah dipakai.');
  validatePassword_(p.password);
  var salt = newSalt_();
  return publicUser_(dbInsert_('Users', {
    id: genId_('US'),
    username: username,
    password_hash: hashPassword_(String(p.password), salt),
    salt: salt,
    role: role,
    display_name: displayName,
    active: active,
    must_change_password: 'TRUE',
    created_at: nowStr_()
  }));
}

function adminResetPassword_(p) {
  var cur = dbFind_('Users', p.id);
  if (!cur) throw new Error('User tidak ditemukan.');
  validatePassword_(p.password);
  var salt = newSalt_();
  dbUpdate_('Users', cur.id, {
    salt: salt,
    password_hash: hashPassword_(String(p.password), salt),
    must_change_password: 'TRUE'
  });
  return true;
}

/**
 * Hapus user secara aman:
 *  - belum punya riwayat  -> baris dihapus permanen (beserta notifikasinya)
 *  - sudah punya riwayat  -> diarsipkan: nonaktif, disembunyikan, username dibebaskan,
 *                            display_name tetap agar label riwayat tetap benar
 * @return {mode: 'deleted'|'archived'}
 */
function adminDeleteUser_(actor, p) {
  var u = dbFind_('Users', p.id);
  if (!u || isArchived_(u)) throw new Error('User tidak ditemukan.');
  if (u.id === actor.id) throw new Error('Anda tidak dapat menghapus akun Anda sendiri.');
  if (u.role === 'admin' && bool_(u.active)) {
    var admins = dbAll_('Users').filter(function (x) { return x.role === 'admin' && bool_(x.active) && !isArchived_(x); });
    if (admins.length <= 1) throw new Error('Tidak dapat menghapus admin aktif terakhir.');
  }
  var openTasks = dbWhere_('Deliveries', function (d) {
    return d.seatruck_id === u.id && (d.status === 'ASSIGNED' || d.status === 'PICKED_UP');
  }).length;
  if (openTasks) {
    throw new Error('Seatruck ini masih punya ' + openTasks + ' tugas antar yang berjalan. Alihkan tugas ke seatruck lain dulu.');
  }
  var used = dbWhere_('Orders', function (o) { return o.customer_id === u.id || o.created_by === u.id; }).length ||
    dbWhere_('Deliveries', function (d) {
      return d.sender_id === u.id || d.recipient_id === u.id || d.seatruck_id === u.id || d.created_by === u.id;
    }).length ||
    dbWhere_('DeliverySessions', function (s) { return s.seatruck_id === u.id; }).length ||
    dbWhere_('DeliverySchedules', function (s) { return s.seatruck_id === u.id; }).length;

  if (!used) {
    dbWhere_('Notifications', function (n) { return n.user_id === u.id; })
      .sort(function (a, b) { return b._row - a._row; }) // hapus dari bawah agar nomor baris tetap valid
      .forEach(function (n) { sheet_('Notifications').deleteRow(n._row); });
    delete DB_CACHE_['Notifications'];
    dbDelete_('Users', u.id);
    return { mode: 'deleted' };
  }
  var today = todayStr_();
  dbWhere_('DeliverySchedules', function (s) { return s.seatruck_id === u.id; })
    .forEach(function (s) { dbUpdate_('DeliverySchedules', s.id, { seatruck_id: '' }); });
  dbWhere_('DeliverySessions', function (s) { return s.seatruck_id === u.id && s.date >= today; })
    .forEach(function (s) { dbUpdate_('DeliverySessions', s.id, { seatruck_id: '' }); });
  dbUpdate_('Users', u.id, {
    active: 'FALSE',
    deleted_at: nowStr_(),
    username: u.username + '~arsip-' + u.id.slice(-4).toLowerCase()
  });
  return { mode: 'archived' };
}

/* ========================= ORDER TYPES ========================= */

/** Daftar jenis order beserta field dinamisnya. */
function listOrderTypes_(includeInactive) {
  var fields = dbAll_('OrderTypeFields');
  return dbAll_('OrderTypes')
    .filter(function (t) { return includeInactive || bool_(t.active); })
    .map(function (t) {
      return {
        id: t.id,
        name: t.name,
        active: bool_(t.active),
        fields: fields
          .filter(function (f) { return f.order_type_id === t.id; })
          .map(publicField_)
          .sort(function (a, b) { return a.sort - b.sort; })
      };
    })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function publicField_(f) {
  return {
    id: f.id,
    order_type_id: f.order_type_id,
    label: f.label,
    type: f.type,
    options: f.options ? f.options.split(',').map(function (s) { return s.trim(); }).filter(String) : [],
    required: bool_(f.required),
    sort: Number(f.sort) || 0
  };
}

function adminSaveOrderType_(p) {
  var name = str_(p.name);
  if (!name) throw new Error('Nama jenis order wajib diisi.');
  var dup = dbAll_('OrderTypes').filter(function (t) {
    return t.name.toLowerCase() === name.toLowerCase() && t.id !== p.id;
  });
  if (dup.length) throw new Error('Nama jenis order sudah ada.');
  var active = bool_(p.active) ? 'TRUE' : 'FALSE';
  if (p.id) return clean_(dbUpdate_('OrderTypes', p.id, { name: name, active: active }));
  return clean_(dbInsert_('OrderTypes', { id: genId_('OT'), name: name, active: active }));
}

/** p: {id?, order_type_id, label, type, options (string dipisah koma), required, sort} */
function adminSaveField_(p) {
  if (!dbFind_('OrderTypes', p.order_type_id)) throw new Error('Jenis order tidak ditemukan.');
  var label = str_(p.label);
  if (!label) throw new Error('Label field wajib diisi.');
  if (FIELD_TYPES.indexOf(p.type) < 0) throw new Error('Tipe field tidak valid.');
  var options = '';
  if (p.type === 'select') {
    var opts = String(p.options || '').split(',').map(function (s) { return s.trim(); }).filter(String);
    if (!opts.length) throw new Error('Field pilihan (dropdown) wajib punya minimal 1 opsi.');
    options = opts.join(', ');
  }
  var dup = dbAll_('OrderTypeFields').filter(function (f) {
    return f.order_type_id === p.order_type_id && f.label.toLowerCase() === label.toLowerCase() && f.id !== p.id;
  });
  if (dup.length) throw new Error('Label field sudah ada pada jenis order ini.');
  var obj = {
    order_type_id: p.order_type_id,
    label: label,
    type: p.type,
    options: options,
    required: bool_(p.required) ? 'TRUE' : 'FALSE',
    sort: String(Number(p.sort) || 0)
  };
  if (p.id) return publicField_(dbUpdate_('OrderTypeFields', p.id, obj));
  obj.id = genId_('FD');
  return publicField_(dbInsert_('OrderTypeFields', obj));
}

function adminDeleteField_(p) {
  dbDelete_('OrderTypeFields', p.id);
  return true;
}
