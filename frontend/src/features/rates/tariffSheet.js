import { nextDate } from "../../shared/format";

export const header = "room_type,rate,effective_from,effective_to,currency,hotel_code,room_type_id";

function cell(value) {
  let text = String(value);
  if (/^\s*[=+@-]|^[\p{Cc}]/u.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function tariffSheet(types, first, hotel, demo = false) {
  const row = (type, rate, start, end) =>
    [type.name, rate, start, end, hotel.currency, hotel.hotel_code, type.id].map(cell).join(",");
  const second = nextDate(first);
  const rows = demo
    ? [row(types[0], "2500", first, ""), row(types[0], "2800", second, nextDate(nextDate(second)))]
    : types.map(type => row(type, "", first, ""));
  return {
    filename: demo ? "tariffs-example.csv" : "tariffs-template.csv",
    content_type: "text/csv;charset=utf-8",
    csv: "\uFEFF" + [header, ...rows, ""].join("\r\n"),
  };
}
