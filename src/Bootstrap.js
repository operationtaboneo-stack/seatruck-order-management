/**
 * Bundle data per role yang dimuat sekaligus oleh client, supaya perpindahan menu
 * tidak perlu memanggil server. Juga dilampirkan ke respons setiap action tulis.
 */

var BOOT_TRIP_PAST_DAYS = 7;     // operation: perjalanan sejak 7 hari lalu
var BOOT_TRIP_AHEAD_DAYS = 30;   // operation: s/d 30 hari ke depan
var BOOT_ORDER_HISTORY_DAYS = 90; // customer: riwayat order 90 hari terakhir

function bootstrap_(user) {
  var today = todayStr_();
  var staff = user.role === 'admin' || user.role === 'operation';
  var b = {
    role: user.role,
    server_time: Date.now(),
    today: today,
    order_types: listOrderTypes_(staff),
    routes: listRoutes_(staff),
    sites: listSites_(staff),
    reasons: listReasons_(staff),
    dashboard: dashboard_(user)
  };

  if (user.role === 'admin') {
    b.users = adminListUsers_();
  } else if (user.role === 'operation') {
    b.range = { from: addDays_(today, -BOOT_TRIP_PAST_DAYS), to: addDays_(today, BOOT_TRIP_AHEAD_DAYS) };
    b.templates = listTemplates_();
    b.trips = listTrips_(b.range);
    var ids = {};
    b.trips.forEach(function (t) { ids[t.id] = true; });
    b.trip_orders = ordersViewByTrip_(ids);
    // pengantaran di site
    b.customers = listCustomers_();
    b.fleets = listFleets_();
    b.seatrucks = listSeatrucks_();
    b.delivery_range = b.range;
    b.delivery_sessions = listDeliverySessions_(b.range);
    var sids = {};
    b.delivery_sessions.forEach(function (s) { sids[s.id] = true; });
    b.deliveries = deliveriesForSessions_(sids);
    b.urgent_queue = urgentQueue_();
    b.delivery_schedules = listDeliverySchedules_();
    // "Order Saya" operation: walk-in & pengantaran yang dibuat akun ini
    var mySince = addDays_(today, -BOOT_ORDER_HISTORY_DAYS);
    b.my_orders = myOrders_(user).filter(function (o) {
      var d = o.depart_at ? o.depart_at.slice(0, 10) : String(o.created_at).slice(0, 10);
      return d >= mySince;
    });
    b.my_deliveries = myDeliveries_(user);
    b.notifications = listNotifications_(user);
    b.unread = unreadCount_(user);
  } else if (user.role === 'seatruck') {
    // Menu "Semua Order" (read-only): perjalanan + order dimuat di bundle agar tanpa loading
    b.range = { from: addDays_(today, -BOOT_TRIP_PAST_DAYS), to: addDays_(today, BOOT_TRIP_AHEAD_DAYS) };
    b.trips = listTrips_(b.range);
    var tids = {};
    b.trips.forEach(function (t) { tids[t.id] = true; });
    b.trip_orders = ordersViewByTrip_(tids);
    b.tasks = myTasks_(user, {});
    b.notifications = listNotifications_(user);
    b.unread = unreadCount_(user);
  } else {
    b.fleets = listFleets_();
    b.open_delivery_sessions = openDeliverySessions_(user);
    b.my_deliveries = myDeliveries_(user);
    var since = addDays_(today, -BOOT_ORDER_HISTORY_DAYS);
    b.trips = customerTrips_(user, {});
    b.my_orders = myOrders_(user).filter(function (o) {
      var d = o.depart_at ? o.depart_at.slice(0, 10) : String(o.created_at).slice(0, 10);
      return d >= since;
    });
    b.notifications = listNotifications_(user);
    b.unread = unreadCount_(user);
  }
  return b;
}
