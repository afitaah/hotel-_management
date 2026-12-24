import React, { useState } from "react";
import { Icon } from "./ui";
export function useSearch(initial = "") {
  const [search, setSearch] = useState(initial);
  const searchRows = (rows) =>
    rows.filter((r) =>
      JSON.stringify(r).toLowerCase().includes(search.toLowerCase()),
    );
  const searchBox = (
    <div className="search">
      <Icon name="search" size={18} />
      <input
        aria-label="Search records"
        placeholder="Search records…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
    </div>
  );
  return { searchRows, searchBox };
}
