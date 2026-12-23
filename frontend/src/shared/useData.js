import { useState, useEffect } from "react";

function retainRequestedData(data, ops) {
  const entries = Object.entries(data);
  const retained = entries.filter(([op]) => ops.includes(op));
  return retained.length === entries.length ? data : Object.fromEntries(retained);
}

export function useData(api, ops, version) {
  const [data, setData] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const key = ops.join("|");
  useEffect(() => {
    let alive = true;
    const requested = key.split("|").filter(Boolean);
    setLoading(true);
    setError("");
    setData((previous) => retainRequestedData(previous, requested));
    Promise.all(
      requested.map(async (op) => {
        try {
          const rows = await api(op);
          if (["reservations", "guests", "folios"].includes(op)) {
            let count = rows.length;
            while (alive && count === 500) {
              const page = await api(op + "?offset=" + rows.length);
              if (page.length && page[0].id === rows[rows.length - count].id)
                throw new Error("The server repeated a page. Refresh after updating the API.");
              count = page.length;
              rows.push(...page);
            }
            return [op, Array.from(new Map(rows.map(row => [row.id, row])).values())];
          }
          return [op, rows];
        } catch (error) {
          if (alive && error.status === 403) {
            const remaining = requested.filter((name) => name !== op);
            setData((previous) => retainRequestedData(previous, remaining));
          }
          throw error;
        }
      }),
    )
      .then((p) => {
        if (!alive) return;
        setData(Object.fromEntries(p));
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, key, version]);
  return { data: retainRequestedData(data, ops), error, loading };
}
