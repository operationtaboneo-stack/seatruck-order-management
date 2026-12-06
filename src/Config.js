/**
 * Konfigurasi global aplikasi Seatruck Order Management.
 */

var APP_NAME = 'Seatruck Order Management';
var TZ = 'Asia/Makassar';          // WITA
var TZ_OFFSET = '+08:00';          // WITA tidak memakai DST
var SESSION_TTL_SECONDS = 21600;   // 6 jam (maksimum CacheService)
var HASH_ITERATIONS = 200;

/**
 * Akun admin awal yang dibuat oleh setup() (hanya jika belum ada). Password TIDAK disimpan di kode:
 * diambil dari Script Property INITIAL_ADMIN_PASSWORD, atau dibuat acak dan ditampilkan di log eksekusi.
 * Wajib ganti password saat login pertama.
 */
var INITIAL_ADMIN = {
  username: 'admin',
  display_name: 'Administrator'
};

/** Jenis order awal (hanya dibuat jika sheet OrderTypes masih kosong). */
var INITIAL_ORDER_TYPES = ['Orang', 'Material', '3rd Party'];

var ROLES = ['admin', 'operation', 'customer', 'seatruck'];
var FIELD_TYPES = ['text', 'number', 'select', 'date'];

/**
 * Mode batas order per customer:
 *  MAX1          : max 1 order per customer per perjalanan (selamanya)
 *  MAX1_THEN_WAR : max 1 order, setelah waktu war bebas order berkali-kali
 *  WAR           : war sejak awal (bebas order berkali-kali selama slot ada)
 */
var LIMIT_MODES = ['MAX1', 'MAX1_THEN_WAR', 'WAR'];

var ORDER_STATUS = {
  CONFIRMED: 'CONFIRMED',
  WAITING: 'WAITING',
  CANCELLED_BY_CUSTOMER: 'CANCELLED_BY_CUSTOMER',
  CANCELLED_BY_OPERATION: 'CANCELLED_BY_OPERATION',
  CANCELLED_TRIP: 'CANCELLED_TRIP'
};

var TRIP_STATUS = { ACTIVE: 'ACTIVE', CANCELLED: 'CANCELLED' };

/**
 * Status pengantaran barang antar fleet di site:
 *  PENDING_APPROVAL : pengajuan mendadak, menunggu persetujuan operation
 *  REQUESTED        : pengajuan terencana, belum diterbitkan ke seatruck
 *  ASSIGNED         : sudah ada di daftar tugas seatruck
 *  PICKED_UP / DELIVERED : diambil / diantar oleh seatruck
 *  CANCELLED / REJECTED / FAILED : selesai tanpa diantar
 */
var DELIVERY_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  REQUESTED: 'REQUESTED',
  ASSIGNED: 'ASSIGNED',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  REJECTED: 'REJECTED',
  FAILED: 'FAILED'
};
var SESSION_STATUS = { ACTIVE: 'ACTIVE', CANCELLED: 'CANCELLED' };

/** Jenis pengantaran di site: barang atau orang (penumpang/kru). */
var DELIVERY_KINDS = ['BARANG', 'ORANG'];

/** Struktur sheet (baris 1 = header). */
var SCHEMA = {
  Users: ['id', 'username', 'password_hash', 'salt', 'role', 'display_name', 'active',
          'must_change_password', 'created_at', 'deleted_at', 'blocked_until', 'block_reason', 'blocked_by'],
  OrderReasons: ['id', 'name', 'active', 'sort', 'deleted_at'],
  OrderTypes: ['id', 'name', 'active'],
  OrderTypeFields: ['id', 'order_type_id', 'label', 'type', 'options', 'required', 'sort'],
  Routes: ['id', 'origin', 'destination', 'active', 'deleted_at'],
  Templates: ['id', 'name', 'order_type_id', 'route_id', 'days_of_week', 'depart_time', 'slots',
              'open_offset_days', 'open_time', 'close_offset_days', 'close_time', 'limit_mode',
              'war_offset_days', 'war_time', 'generate_days_ahead', 'note', 'active'],
  Trips: ['id', 'template_id', 'date', 'depart_time', 'depart_at', 'order_type_id', 'route_id',
          'slots', 'open_at', 'close_at', 'limit_mode', 'war_at', 'note', 'status', 'cancel_reason'],
  Orders: ['id', 'trip_id', 'customer_id', 'item_name', 'extra_json', 'status', 'source',
           'created_at', 'created_by', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'reason', 'detail', 'queue_at'],
  Notifications: ['id', 'user_id', 'title', 'message', 'trip_id', 'order_id', 'created_at', 'read'],
  Sites: ['id', 'name', 'active', 'deleted_at'],
  DeliverySchedules: ['id', 'site_id', 'days_of_week', 'cutoff_offset_days', 'cutoff_time', 'seatruck_id',
                      'generate_days_ahead', 'note', 'active'],
  DeliverySessions: ['id', 'schedule_id', 'site_id', 'date', 'cutoff_at', 'seatruck_id', 'note', 'status',
                     'cancel_reason', 'created_at'],
  Deliveries: ['id', 'session_id', 'site_id', 'date', 'urgent', 'status', 'sender_id', 'sender_label',
               'recipient_id', 'recipient_label', 'pickup_location', 'dropoff_location', 'item_name', 'qty',
               'note', 'seatruck_id', 'created_at', 'created_by', 'approved_at', 'approved_by', 'picked_at',
               'delivered_at', 'received_by', 'closed_at', 'closed_by', 'reason', 'kind']
};
