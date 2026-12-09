import { useState, useEffect, useRef } from "react";

export function useData(api, ops, version) {
  const [data, setData] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const key = ops.join("|");
  const hasData = useRef(false);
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
        if (!alive) return;
        setData(Object.fromEntries(p));
        hasData.current = true;
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message);
        if (!hasData.current) setData({});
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
