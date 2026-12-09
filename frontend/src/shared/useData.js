import { useState, useEffect } from "react";

export function useData(api, ops, version) {
  const [data, setData] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const key = ops.join("|");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    Promise.all(
      key
        .split("|")
        .filter(Boolean)
        .map(async (op) => [op, await api(op)]),
    )
      .then((p) => {
        if (alive) setData(Object.fromEntries(p));
      })
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, key, version]);
  return { data, error, loading };
}
