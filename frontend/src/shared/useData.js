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
          return [op, await api(op)];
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
