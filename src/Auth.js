/**
 * Autentikasi username + password dan manajemen sesi (token di CacheService).
 */

function hashPassword_(password, salt) {
  var h = salt + '|' + password;
  for (var i = 0; i < HASH_ITERATIONS; i++) {
    h = Utilities.base64Encode(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + '|' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function validatePassword_(pw) {
  if (!pw || String(pw).length < 6) throw new Error('Password minimal 6 karakter.');
}

function findUserByUsername_(username) {
  var u = str_(username).toLowerCase();
  var rows = dbAll_('Users');
  for (var i = 0; i < rows.length; i++) if (rows[i].username.toLowerCase() === u) return rows[i];
  return null;
}

/** Data user yang aman dikirim ke client. */
function publicUser_(u) {
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    display_name: u.display_name,
    active: bool_(u.active),
    must_change_password: bool_(u.must_change_password),
    created_at: u.created_at
  };
}

function login_(username, password) {
  var u = findUserByUsername_(username);
  if (!u || hashPassword_(String(password || ''), u.salt) !== u.password_hash) {
    throw new Error('Username atau password salah.');
  }
  if (!bool_(u.active)) throw new Error('Akun Anda dinonaktifkan. Hubungi admin.');
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('sess_' + token, u.id, SESSION_TTL_SECONDS);
  return { token: token, user: publicUser_(u) };
}

function logout_(token) {
  if (token) CacheService.getScriptCache().remove('sess_' + token);
  return true;
}

/** Validasi token, kembalikan user. Sesi diperpanjang (sliding) setiap dipakai. */
function sessionUser_(token) {
  if (!token) throw new Error('SESSION_EXPIRED');
  var cache = CacheService.getScriptCache();
  var userId = cache.get('sess_' + token);
  if (!userId) throw new Error('SESSION_EXPIRED');
  var u = dbFind_('Users', userId);
  if (!u || !bool_(u.active)) {
    cache.remove('sess_' + token);
    throw new Error('SESSION_EXPIRED');
  }
  cache.put('sess_' + token, userId, SESSION_TTL_SECONDS);
  return u;
}

function changePassword_(user, oldPassword, newPassword) {
  if (hashPassword_(String(oldPassword || ''), user.salt) !== user.password_hash) {
    throw new Error('Password lama salah.');
  }
  validatePassword_(newPassword);
  if (oldPassword === newPassword) throw new Error('Password baru harus berbeda dari password lama.');
  var salt = newSalt_();
  dbUpdate_('Users', user.id, {
    salt: salt,
    password_hash: hashPassword_(String(newPassword), salt),
    must_change_password: 'FALSE'
  });
  return true;
}
