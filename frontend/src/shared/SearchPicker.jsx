import React, { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./ui";

export function filterOptions(options, query) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return options.filter(option => {
    const text = (option.label + " " + (option.keywords || "")).toLowerCase();
    const compact = text.replace(/[\s(),+-]/g, "");
    return terms.every(term => text.includes(term) ||
      (/^[+\d()-]+$/.test(term) && compact.includes(term.replace(/[()+-]/g, ""))));
  });
}

export function SearchPicker({ name, label, placeholder, options, value, onChange, optional = false }) {
  const id = useId();
  const input = useRef(null);
  const [query, setQuery] = useState(null);
  const [index, setIndex] = useState(0);
  const open = query !== null;
  const selected = options.find(o => o.value === value);
  const matches = open ? filterOptions(options, query) : [];
  if (optional && query?.trim()) {
    const term=query.trim().toLowerCase();
    const rank=o=>o.code?.toLowerCase()===term?0:o.label.toLowerCase().startsWith(term)?1:2;
    matches.sort((a,b)=>rank(a)-rank(b));
  }
  const active = Math.min(index, matches.length - 1);
  const optionId = i => id + "-option-" + i;
  useEffect(() => {
    if (open) input.current.closest(".search-picker").scrollIntoView({ block: "nearest" });
  }, [open]);
  useEffect(() => {
    if (open && active >= 0)
      document.getElementById(id + "-option-" + active)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id, query]);

  function show() {
    if (open) return;
    setIndex(Math.max(0, options.indexOf(selected)));
    setQuery("");
  }
  function choose(option) {
    onChange(name, option.value);
    setQuery(null);
  }
  function keyDown(e) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      e.preventDefault();
      setQuery(null);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) show();
      else setIndex(Math.max(0, Math.min(matches.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (matches[active]) choose(matches[active]);
    }
  }

  return <section className="search-picker">
    <label className="field" htmlFor={id}><span>{label}{optional && " (optional)"}</span></label>
    <div className="picker-input">
      <input id={id} ref={input} role="combobox" type="text" autoComplete="off"
        aria-autocomplete="list" aria-required={!optional} aria-expanded={open}
        aria-controls={open ? id + "-list" : undefined}
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        placeholder={selected?.label || placeholder} value={open ? query : selected?.label || ""}
        onFocus={show} onClick={show} onKeyDown={keyDown} onBlur={() => setQuery(null)}
        onChange={e => {
          if (value) onChange(name, "");
          setQuery(e.target.value);
          setIndex(0);
        }} />
      {optional && (value||query) && <button type="button" className="picker-clear" aria-label={"Clear "+label.toLowerCase()}
        onMouseDown={e=>e.preventDefault()} onClick={()=>{onChange(name,""); input.current.focus(); setQuery(""); setIndex(0);}}>&times;</button>}
      <button type="button" tabIndex={-1} aria-label={(open ? "Close " : "Show ") + label.toLowerCase() + " options"}
        onMouseDown={e => e.preventDefault()} onClick={() => {
          if (open) setQuery(null);
          else { input.current.focus(); show(); }
        }}><Icon name="arrow" size={16} /></button>
    </div>
    {open && <>
      <div id={id + "-list"} role="listbox" aria-label={label}>
        {matches.map((o, i) => <div key={o.value} id={optionId(i)} role="option"
          aria-selected={o.value === value} className={i === active ? "highlight" : ""}
          onMouseDown={e => e.preventDefault()} onClick={() => choose(o)}>{o.label}{o.code&&<small>{o.code}</small>}</div>)}
      </div>
      {!matches.length && <small role="status">No matches. Try another search.</small>}
    </>}
  </section>;
}
