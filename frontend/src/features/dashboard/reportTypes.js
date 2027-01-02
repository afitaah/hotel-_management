import { money, pretty } from "../../shared/format";

export const reportTypes = [
  ["finance","Revenue & collections","folios.view","Business dates with postings. Revenue excludes separately posted tax. Charges include tax. Collections include reversals.",
    "day:Business date,revenue:Revenue,tax:Tax,charges:Charges,collected:Collected","revenue tax charges collected"],
  ["expenses","Expenses","expenses.view","Paid expenses by business date. Voided records are excluded.",
    "day:Business date,paid_date:Paid on,category:Category,reason:Reason,payee:Paid to,paid_by:Paid by,method:Method,receipt_no:Receipt,recorder:Recorded by,amount:Paid","amount"],
  ["payments","Payment methods","folios.view","Net payments recorded on each business date, including reversals and refunds.",
    "day:Business date,cash:Cash,bank:Bank,mobile:Mobile,other:Other,collected:Total","cash bank mobile other collected"],
  ["adjustments","Refunds & waivers","folios.view","Refunds and waived charges by business date, including the reason and staff member.",
    "day:Business date,room:Room,guest:Guest,reference:Reservation,adjustment:Type,reason:Reason,staff:Recorded by,amount:Amount","amount"],
  ["balances","Outstanding balances","folios.view","Accounts still owing at the end of the period. Change includes charges less payments during the period. Credits are excluded.",
    "room:Room,guest:Guest,reference:Reservation,opening:Opening,movement:Change,balance:Amount due","opening movement balance"],
  ["occupancy","Room occupancy","rooms.view","Estimated from recorded stays and current active capacity. Checkout day is excluded. Stays missing a checkout date after checkout are excluded.",
    "day:Hotel date,occupied:Occupied,capacity:Active rooms,occupancy:Estimated %",""],
  ["stays","Guest stays","reservations.view","Stays overlapping this period. Nights cover the entire stay through checkout or today. Missing checkout records are included by arrival date only.",
    "room:Room,guest:Guest,reference:Reservation,arrival:Arrival,planned:Planned exit,checkout:Checkout,nights:Nights,status:Status",""],
  ["housekeeping","Housekeeping","housekeeping.view","Current status of cleaning tasks created during this period, grouped by assigned staff name.",
    "staff:Assigned to,tasks:Tasks,pending:Pending,in_progress:In progress,done:Completed","tasks pending in_progress done"],
  ["staff","Staff activity","audit.view","Successful recorded actions by hotel date. View the audit trail for details.",
    "day:Hotel date,staff:Staff member,action:Action,actions:Count","actions"],
].map(([id,title,permission,description,spec,sums]) => ({
  id,title,permission,description,financial:permission === "folios.view" || id === "expenses",
  columns:spec.split(",").map(pair => pair.split(":")), sums:sums ? sums.split(" ") : [],
}));

export function periodRange(period, anchor) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) || anchor.startsWith("0000")) return ["",""];
  const end = new Date(anchor + "T00:00:00Z");
  if (!Number.isFinite(end.getTime()) || end.toISOString().slice(0,10) !== anchor) return ["",""];
  const start = new Date(end);
  if (period === "Last 7 days") {
    start.setUTCDate(start.getUTCDate() - 6);
  } else if (period === "Week") {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
    end.setTime(start.getTime() + 6 * 86400000);
  } else if (period === "Month" || period === "This month") {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  } else if (period === "Year") {
    start.setUTCMonth(0,1);
    end.setUTCMonth(11,31);
  }
  return [start,end].map(d => d.toISOString().slice(0,10));
}

export function totals(report, rows) {
  return Object.fromEntries(report.sums.map(k => [k,
    rows.reduce((n,r) => n + Math.round(Number(r[k]) * 100),0) / 100]));
}

export function reportValue(report, key, value, currency, raw = false) {
  if (value == null) return "—";
  if (key === "status" || key === "action") return pretty(value);
  if (raw) return value;
  if (key === "occupancy") return value + "%";
  return report.financial && report.sums.includes(key) ? money(value, currency) : value;
}


const activityDescriptions = {
  finance: "Charges and payments by the date staff recorded them at the hotel. Revenue excludes separate tax. Collections include reversals.",
  expenses: "Expenses by date paid. Voided records are excluded.",
  payments: "Net payments by the date recorded at the hotel, including reversals and refunds.",
  adjustments: "Refunds and waivers by the date recorded at the hotel, including the reason and staff member.",
  balances: "Accounts owing at the end of the selected period, using the hotel-local date of each entry. Credits are excluded.",
};

export function datedReport(report, basis) {
  if (!report.financial) return report;
  if (basis === "business") return { ...report, basis };
  return {
    ...report, basis,
    description: activityDescriptions[report.id],
    columns: report.columns.filter(([key]) => key !== "paid_date").map(([key, label]) =>
      [key, key === "day" ? (report.id === "expenses" ? "Paid on" : "Activity date") : label]),
  };
}
