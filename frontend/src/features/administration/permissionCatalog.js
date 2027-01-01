// Keep labels independent of permission codes and the billing module taxonomy.
// Unknown actions never become bulk-selectable by default.
const definitions = {
  Overview: {
    "dashboard.view": ["View dashboard", "See the hotel overview and available reports.", true],
  },
  "Room board": {
    "rooms.view": ["View rooms", "See rooms and occupancy.", true],
    "rooms.create": ["Add rooms", "", true],
    "rooms.update": ["Edit rooms", "", true],
    "rooms.deactivate": ["Deactivate rooms"],
    "rooms.ready": ["Mark rooms ready", "", true],
    "room_types.view": ["View room types", "", true],
    "room_types.create": ["Add room types", "", true],
    "room_types.update": ["Edit room types", "", true],
    "room_types.deactivate": ["Retire room types"],
  },
  "Special pricing": {
    "rates.view": ["View room rates", "", true],
    "rates.create": ["Add room rates"],
    "rates.update": ["Edit room rates"],
    "rates.import": ["Import room rates"],
  },
  Guests: {
    "guests.view": ["View guests", "See guest profiles and contact details.", true],
    "guests.create": ["Add guests", "", true],
  },
  Reservations: {
    "reservations.view": ["View reservations", "See bookings and stays.", true],
    "reservations.create": ["Create reservations", "", true],
    "reservations.cancel": ["Cancel reservations"],
    "reservations.rate_override": ["Change the nightly rate on a booking"],
  },
  "Stay management": {
    "stays.check_in": ["Check guests in", "", true],
    "stays.check_out": ["Check guests out"],
    "stays.extend": ["Extend a stay", "", true],
  },
  "Guest accounts": {
    "folios.view": [
      "View guest accounts",
      "Includes balances, payment details and related financial reports.",
    ],
    "payments.collect": ["Receive payments", "Record money received from a guest."],
    "folios.charge": ["Add charges", "Add a new charge to a checked-in guest’s account."],
    "payments.refund": ["Refund guest credit", "Return money when a guest has a credit balance."],
    "folios.reverse": [
      "Reverse a charge or payment",
      "Cancel an eligible transaction and adjust the balance.",
    ],
  },
  Expenses: {
    "expenses.view": ["View expenses", "See expenses, receipts and expense reports."],
    "expenses.create": [
      "Record expenses and add categories",
      "Requires View expenses to use the expense form.",
    ],
    "expenses.edit": ["Edit expenses", "Correct a paid expense without voiding it."],
    "expenses.rename": [
      "Rename expense categories",
      "Change a category name on all matching expenses at this branch.",
    ],
    "expenses.void": [
      "Void expenses",
      "With view and record access, also allows editing expenses and renaming categories.",
    ],
  },
  "Financial reports": {
    "reports.financial.view": [
      "View financial reports",
      "See revenue, collections, payment methods and balances. Expense reports also require View expenses.",
    ],
    "reports.financial.export": [
      "Export financial reports",
      "Download the financial reports you can view as Excel or PDF.",
    ],
  },
  Housekeeping: {
    "housekeeping.view": ["View cleaning tasks", "", true],
    "housekeeping.manage": ["Manage cleaning tasks", "", true],
  },
  Laundry: {
    "laundry.view": ["View laundry services", "", true],
    "laundry.create": ["Add laundry services", "", true],
    "laundry.update": ["Edit laundry services", "", true],
    "laundry.deactivate": ["Retire or restore laundry services"],
  },
  "Night audit": {
    "night_audit.view": ["View night audit"],
    "night_audit.close": ["Close the business day"],
  },
  "Staff and roles": {
    "members.view": ["View staff"],
    "members.create": ["Add staff"],
    "members.update": ["Edit staff details"],
    "members.deactivate": ["Deactivate staff accounts"],
    "roles.view": ["View roles"],
    "roles.create": ["Create roles"],
    "roles.update": ["Edit roles and permissions"],
    "roles.assign": ["Assign roles"],
    "roles.revoke": ["Remove assigned roles"],
  },
  "Hotel settings": {
    "hotels.view": ["View hotels", "", true],
    "hotels.update": ["Edit hotel details"],
    "hotels.deactivate": ["Deactivate hotels"],
    "menus.view": ["View menu settings", "", true],
    "menus.manage": ["Change menu settings"],
    "modules.view": ["View hotel services", "", true],
    "modules.manage": ["Manage hotel services"],
    "audit.view": ["View the audit log"],
  },
};
const catalog = new Map();
for (const [section, rows] of Object.entries(definitions)) {
  for (const [code, [label, hint = "", bulk = false]] of Object.entries(rows)) {
    catalog.set(code, { section, label, hint, bulk, order: catalog.size });
  }
}

export function permissionGroups(
  permissions,
  original,
  modules = [],
  canBulk = () => true,
  split = false,
) {
  const records = new Map(permissions.map((p) => [p.code, p]));
  const items = [];
  for (const code of new Set([...records.keys(), ...original])) {
    const p = records.get(code);
    const module = modules.find((m) => m.code === p?.module_code);
    const hints = split && {
      "folios.view": "See guest balances and payment details.",
      "expenses.view": "See expenses and receipts. Reports require separate access.",
      "expenses.void": "Cancel a recorded expense and keep the reason in its history.",
    };
    const entry = hints[code] ? { ...catalog.get(code), hint: hints[code] } : catalog.get(code);
    const legacy =
      [
        "roles.update",
        "roles.create",
        "roles.assign",
        "roles.revoke",
        "roles.view",
        "members.create",
        "members.update",
        "members.deactivate",
        "members.view",
        "menus.view",
        "menus.manage",
        "modules.view",
        "modules.manage",
        "rooms.manage",
        "audit.close",
        "admin.manage",
      ].includes(code) || /legacy/i.test(p?.title);
    const locked = !p || legacy || code.startsWith("platform.") || code === "hotels.create";
    if (locked && !original.has(code)) continue;
    const section = locked
      ? "Existing access"
      : entry?.section || module?.title || "Other permissions";
    const label = entry?.label || p?.title || code;
    const unavailable =
      p?.available === false ||
      module?.ready === false ||
      module?.enabled === false ||
      module?.entitled === false ||
      module?.branch_off ||
      (code.startsWith("rates.") && module?.pricing_off);
    const bulk = !!entry?.bulk && !locked && !unavailable && canBulk(code);
    const hint = locked
      ? "Kept unchanged. This permission is managed separately."
      : unavailable
        ? "Unavailable at this branch. Existing access is kept."
        : entry?.hint;
    const search = [section, label, code, p?.title, p?.module_code, module?.title, entry?.hint]
      .join(" ")
      .toLowerCase();
    items.push({
      code,
      section,
      label,
      search,
      bulk,
      hint,
      locked: locked || unavailable,
      order: entry?.order ?? 999,
    });
  }
  items.sort(
    (a, b) =>
      a.order - b.order || a.section.localeCompare(b.section) || a.label.localeCompare(b.label),
  );
  return items;
}

export function visiblePermissions(items, selected, query, only) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return items.filter(
    (p) => (!only || selected.has(p.code)) && words.every((word) => p.search.includes(word)),
  );
}

export function selectionPlan(items, selected, add) {
  const eligible = items.filter((p) => p.bulk);
  const changes = eligible.filter((p) => selected.has(p.code) !== add);
  return { changes, skipped: items.length - eligible.length, eligible: eligible.length };
}

export function applySelection(selected, items, add) {
  const next = new Set(selected);
  for (const p of items) if (!p.locked) add ? next.add(p.code) : next.delete(p.code);
  return next;
}

const needsPage = {
  "folios.charge": "folios.view",
  "payments.collect": "folios.view",
  "folios.reverse": "folios.view",
  "payments.refund": "folios.view",
  "expenses.create": "expenses.view",
  "expenses.edit": "expenses.view",
  "expenses.rename": "expenses.view",
  "expenses.void": "expenses.view",
  "night_audit.close": "night_audit.view",
  "reports.financial.export": "reports.financial.view",
  "reports.financial.view": "dashboard.view",
  "guests.create": "guests.view",
  "reservations.create": "reservations.view",
  "reservations.cancel": "reservations.view",
  "stays.check_in": "reservations.view",
  "stays.check_out": "reservations.view",
  "stays.extend": "reservations.view",
  "housekeeping.manage": "housekeeping.view",
};

export function requiredAccess(items, selected) {
  const missing = new Set();
  for (const item of items) {
    if (item.locked || !selected.has(item.code)) continue;
    for (let code = needsPage[item.code]; code; code = needsPage[code]) {
      if (!selected.has(code)) missing.add(code);
    }
  }
  return items.filter((item) => missing.has(item.code));
}

export function permissionLabel(code) {
  return catalog.get(code)?.label || code;
}
