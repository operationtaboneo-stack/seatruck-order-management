/**
 * Data ringkasan dashboard per role (hanya baca).
 */

function dashboard_(user) {
  var base = { role: user.role, today: todayStr_(), server_time: Date.now() };
  var data;
  if (user.role === 'admin') data = adminDashboard_();
  else if (user.role === 'operation') data = opsDashboard_();
  else if (user.role === 'seatruck') data = seatruckDashboard_(user);
  else data = customerDashboard_(user);
  Object.keys(base).forEach(function (k) { data[k] = base[k]; });
  return data;
}

/** Deret 7 tanggal: offset awal (mis. -6 = enam hari lalu s/d hari ini). */
function dashDays_(startOffset) {
  var today = todayStr_();
  var out = [];
  for (var i = 0; i < 7; i++) out.push(addDays_(today, startOffset + i));
  return out;
}

function dashTs_(dt) {
  var d = parseDT_(dt);
  return d ? d.getTime() : 0;
}

function dashTrip_(v) {
  v.depart_ts = dashTs_(v.depart_at);
  return v;
}

/* =========================== OPERATION =========================== */
function opsDashboard_() {
  var now = new Date();
  var maps = lookupMaps_();
  var counts = countConfirmedByTrip_();
  var days = dashDays_(0);
  var first = days[0], last = days[6];
  var trips = dbAll_('Trips');
  var tripById = {};
  trips.forEach(function (t) { tripById[t.id] = t; });

  var weekTrips = trips.filter(function (t) {
    return t.status === TRIP_STATUS.ACTIVE && t.date >= first && t.date <= last;
  });
  var perDay = {};
  days.forEach(function (d) { perDay[d] = 0; });
  var slotsWeek = 0, bookedWeek = 0, openNow = 0;
  weekTrips.forEach(function (t) {
    var c = counts[t.id] || 0;
    perDay[t.date] += c;
    slotsWeek += Number(t.slots) || 0;
    bookedWeek += c;
    var st = tripState_(t, c, now);
    if (st === 'BUKA' || st === 'WAR') openNow++;
  });
  var weekIds = {};
  weekTrips.forEach(function (t) { weekIds[t.id] = true; });
  var cancelledWeek = dbWhere_('Orders', function (o) {
    return weekIds[o.trip_id] && o.status !== ORDER_STATUS.CONFIRMED && o.status !== ORDER_STATUS.WAITING;
  }).length;

  var upcoming = trips
    .filter(function (t) { return t.status === TRIP_STATUS.ACTIVE && parseDT_(t.depart_at) > now; })
    .sort(function (a, b) { return a.depart_at.localeCompare(b.depart_at); })
    .slice(0, 5)
    .map(function (t) { return dashTrip_(tripView_(t, maps, counts[t.id] || 0, now)); });

  var users = {};
  dbAll_('Users').forEach(function (u) { users[u.id] = u.display_name; });
  var recent = dbAll_('Orders').slice()
    .sort(function (a, b) { return b.created_at.localeCompare(a.created_at); })
    .slice(0, 5)
    .map(function (o) {
      var t = tripById[o.trip_id] || {};
      return {
        id: o.id,
        trip_id: o.trip_id,
        item_name: o.item_name,
        customer_label: o.customer_id ? (users[o.customer_id] || o.customer_id) : 'Walk-in',
        route_label: maps.routes[t.route_id] || '-',
        type_label: maps.types[t.order_type_id] || '-',
        depart_at: t.depart_at || '',
        status: o.status,
        created_at: o.created_at
      };
    });

  return {
    kpi: {
      trips_today: weekTrips.filter(function (t) { return t.date === first; }).length,
      trips_week: weekTrips.length,
      booked_week: bookedWeek,
      slots_week: slotsWeek,
      occupancy_pct: slotsWeek ? Math.round(bookedWeek / slotsWeek * 100) : 0,
      open_now: openNow
    },
    series: days.map(function (d) { return { date: d, value: perDay[d] }; }),
    next_trip: upcoming[0] || null,
    upcoming: upcoming,
    breakdown: { booked: bookedWeek, remaining: Math.max(0, slotsWeek - bookedWeek), cancelled: cancelledWeek },
    recent_orders: recent,
    urgent_pending: dbWhere_('Deliveries', function (d) { return d.status === DELIVERY_STATUS.PENDING_APPROVAL; }).length
  };
}

/* ============================ SEATRUCK ============================ */
function seatruckDashboard_(user) {
  var tasks = myTasks_(user, {});
  var count = function (st) { return tasks.filter(function (t) { return t.status === st; }).length; };
  var days = dashDays_(-6);
  var perDay = {};
  days.forEach(function (d) { perDay[d] = 0; });
  dbAll_('Deliveries').forEach(function (d) {
    if (d.seatruck_id !== user.id || d.status !== DELIVERY_STATUS.DELIVERED) return;
    var k = String(d.delivered_at).slice(0, 10);
    if (perDay[k] !== undefined) perDay[k]++;
  });
  var open = tasks.filter(function (t) { return t.status === 'ASSIGNED' || t.status === 'PICKED_UP'; });
  return {
    kpi: {
      total: tasks.length,
      assigned: count('ASSIGNED'),
      picked: count('PICKED_UP'),
      delivered: count('DELIVERED'),
      failed: count('FAILED'),
      remaining: open.length,
      urgent: open.filter(function (t) { return t.urgent; }).length
    },
    series: days.map(function (d) { return { date: d, value: perDay[d] }; }),
    next_task: open[0] || null,
    open_tasks: open.slice(0, 5),
    tasks: tasks
  };
}

/* ============================= ADMIN ============================= */
function adminDashboard_() {
  var now = new Date();
  var users = dbAll_('Users').filter(function (u) { return !isArchived_(u); }).map(publicUser_);
  var byRole = { admin: 0, operation: 0, customer: 0, seatruck: 0 };
  users.forEach(function (u) { if (byRole[u.role] !== undefined) byRole[u.role]++; });
  var types = listOrderTypes_(true);
  var routes = listRoutes_(true);
  var orders = dbAll_('Orders');
  var days = dashDays_(-6);
  var perDay = {};
  days.forEach(function (d) { perDay[d] = 0; });
  orders.forEach(function (o) {
    var d = String(o.created_at).slice(0, 10);
    if (perDay[d] !== undefined) perDay[d]++;
  });
  var upcoming = dbAll_('Trips').filter(function (t) {
    return t.status === TRIP_STATUS.ACTIVE && parseDT_(t.depart_at) > now;
  }).length;

  return {
    kpi: {
      users_total: users.length,
      users_active: users.filter(function (u) { return u.active; }).length,
      customers: byRole.customer,
      types_active: types.filter(function (t) { return t.active; }).length,
      types_total: types.length,
      routes_active: routes.filter(function (r) { return r.active; }).length,
      routes_total: routes.length,
      orders_total: orders.length,
      trips_upcoming: upcoming,
      pending_pw: users.filter(function (u) { return u.must_change_password; }).length
    },
    series: days.map(function (d) { return { date: d, value: perDay[d] }; }),
    breakdown: byRole,
    recent_users: users.slice().sort(function (a, b) {
      return String(b.created_at).localeCompare(String(a.created_at));
    }).slice(0, 5),
    types: types.map(function (t) { return { id: t.id, name: t.name, active: t.active, fields: t.fields.length }; })
  };
}

/* ============================ CUSTOMER ============================ */
function customerDashboard_(user) {
  var now = new Date();
  var trips = customerTrips_(user, {});
  var mine = myOrders_(user);
  var active = mine.filter(function (o) { return o.status === ORDER_STATUS.CONFIRMED && o.can_cancel; });

  var next = null;
  active.slice().sort(function (a, b) { return a.depart_at.localeCompare(b.depart_at); }).forEach(function (o) {
    if (next) {
      if (o.trip_id === next.trip_id) next.count++;
      return;
    }
    next = { trip_id: o.trip_id, depart_at: o.depart_at, depart_ts: dashTs_(o.depart_at), route_label: o.route_label,
      type_label: o.type_label, count: 1, item_name: o.item_name };
  });

  var days = dashDays_(-6);
  var perDay = {};
  days.forEach(function (d) { perDay[d] = 0; });
  mine.forEach(function (o) {
    var d = String(o.created_at).slice(0, 10);
    if (perDay[d] !== undefined) perDay[d]++;
  });

  var confirmed = mine.filter(function (o) { return o.status === ORDER_STATUS.CONFIRMED; }).length;
  var byMe = mine.filter(function (o) { return o.status === ORDER_STATUS.CANCELLED_BY_CUSTOMER; }).length;

  return {
    kpi: {
      my_active: active.length,
      can_order: trips.filter(function (t) { return t.can_order; }).length,
      unread: unreadCount_(user),
      my_total: mine.length,
      upcoming_trips: trips.length
    },
    series: days.map(function (d) { return { date: d, value: perDay[d] }; }),
    next_trip: next,
    open_trips: trips.filter(function (t) { return t.state === 'BUKA' || t.state === 'WAR' || t.state === 'BELUM_BUKA'; })
      .slice(0, 5).map(dashTrip_),
    breakdown: { confirmed: confirmed, cancelled_me: byMe, cancelled_other: mine.length - confirmed - byMe },
    recent_orders: mine.slice(0, 4),
    now_ts: now.getTime()
  };
}
