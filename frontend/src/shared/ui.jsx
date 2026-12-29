import React, { useState, useEffect } from "react";
import { pretty } from "./format";
import { BrandLogo } from "./branding/BrandLogo";
import { branding } from "./branding/config";

const icons = {
  laundry: "M5 2h14a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1ZM4 7h16M7 4.5h2m7 0h1M7 14a5 5 0 1 0 10 0 5 5 0 0 0-10 0Zm0 0q2-2 5 0t5 0",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeOff: "M3 3l18 18 M9 5.5A10 10 0 0 1 12 5c6.5 0 10 7 10 7s-1 2-3 3.8 M6 7C3.4 9.1 2 12 2 12s3.5 7 10 7q2 0 4-1 M10 10a3 3 0 0 0 4 4",
  reports: "M4 3v18h17 M8 16v-4 M13 16V5 M18 16V9",
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  front: "M3 20V7l9-4 9 4v13 M3 20h18 M9 20v-6h6v6",
  bed: "M3 18V7 M21 18v-7 M3 15h18 M3 10h6v5 M9 9h9a3 3 0 0 1 3 3v3",
  calendar: "M4 5h16v16H4z M8 2v6 M16 2v6 M4 10h16",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M18 15a4 4 0 0 1 3 4v2",
  wallet: "M3 5h18v15H3z M3 5l14-3v3 M21 10h-7v5h7",
  clean: "M14 3l7 7 M17 6L8 15 M5 12l7 7-6 2-3-3z",
  moon: "M21 12a9 9 0 1 1-9-9 7 7 0 0 0 9 9z",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2",
  shield: "M12 2l8 4v7c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6",
  plus: "M12 5v14 M5 12h14",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6",
  arrow: "M9 18l6-6-6-6",
  logout: "M10 4H4v16h6 M10 12h11 M17 8l4 4-4 4",
  hotel: "M4 21V3h16v18 M2 21h20 M8 7h2 M14 7h2 M8 11h2 M14 11h2 M10 21v-5h4v5",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  close: "M6 6l12 12 M18 6L6 18",
  check: "M4 12l5 5L20 6",
  refresh: "M20 7a9 9 0 1 0 1 8 M20 3v5h-5",
};
export function Icon({ name = "dashboard", size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name] || icons.dashboard} />
    </svg>
  );
}
/** Platform product brand (HotelHub). Prefer BrandLogo for new call sites. */
export function Brand({ size = "md", showTagline = true }) {
  return (
    <BrandLogo
      size={size}
      showWordmark
      showTagline={showTagline}
      className="brand-chrome"
    />
  );
}

export { BrandLogo, branding };
export function Button({
  children,
  icon,
  onClick,
  type = "button",
  kind = "primary",
  disabled = false,
}) {
  return (
    <button
      className={`btn ${kind}`}
      type={type}
      onClick={onClick}
      disabled={disabled}
    >
      {icon && <Icon name={icon} size={16} />} {children}
    </button>
  );
}
export function Pill({ value }) {
  const v = String(value);
  return (
    <span
      className={
        "pill " +
        (/CLEAN|VACANT|DONE|CHECKED_OUT|^ACTIVE$|^true$/.test(v) &&
        !v.includes("DIRTY")
          ? "green"
          : /CHECKED_IN|OCCUPIED|IN_PROGRESS/.test(v)
            ? "blue"
            : /CANCELLED|DIRTY|NO_SHOW|false/.test(v)
              ? "red"
              : "amber")
      }
    >
      <i />
      {pretty(v)}
    </span>
  );
}
export function PasswordField({ label, hint, id, className = "field", autoComplete = "new-password", ...props }) {
  const generatedId = React.useId();
  const inputId = id || generatedId;
  const input = React.useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const hide = () => setVisible(false);
    form.addEventListener("submit", hide);
    form.addEventListener("reset", hide);
    return () => {
      form.removeEventListener("submit", hide);
      form.removeEventListener("reset", hide);
    };
  }, []);
  return (
    <div className={className}>
      <div>
        <label htmlFor={inputId}>{label}</label>
        {hint && <small id={inputId + "-hint"}>{hint}</small>}
      </div>
      <div className="password-entry">
        <input required {...props} id={inputId} ref={input} type={visible ? "text" : "password"}
          autoComplete={autoComplete} spellCheck={false} autoCapitalize="none" autoCorrect="off"
          aria-describedby={hint ? inputId + "-hint" : undefined} />
        <button type="button" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => setVisible(current => !current)}>
          <Icon name={visible ? "eyeOff" : "eye"} size={18} />
        </button>
      </div>
    </div>
  );
}

export function Field({
  label,
  name,
  value,
  onChange,
  type = "text",
  options,
  required = true,
  placeholder,
  min,
  max,
  step,
  hint, pattern, title, maxLength, readOnly, uppercase,
}) {
  if (type === "password") {
    return <PasswordField {...{name, label, required, placeholder, hint, pattern, title, maxLength, readOnly}}
      value={value ?? ""} onChange={e => onChange(name, e.target.value)} />;
  }
  return (
    <label className="field">
      <span>{label}</span>
      {options ? (
        <select
          required={required}
          value={value ?? ""}
          onChange={(e) => onChange(name, e.target.value)}
        >
          <option value="">{placeholder || "Select "+label.toLowerCase()}</option>
          {options.map((o) => (
            <option value={o.value} key={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          pattern={pattern}
          maxLength={maxLength}
          readOnly={readOnly}
          title={title}
          required={required}
          value={value ?? ""}
          onChange={(e) => onChange(name, uppercase ? e.target.value.toUpperCase() : e.target.value)}
          placeholder={placeholder}
          min={min}
          max={max}
          step={step ?? (type === "number" ? "any" : undefined)}
        />
      )}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}
export function Form({
  fields,
  initial = {},
  onSubmit,
  submit = "Save changes",
  onCancel,
  children,
}) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (k, v) => setData((d) => ({
    ...d, [k]: v,
    ...(["rate","type_id","effective_from","effective_to","stay_date"].includes(k) && d.approve_zero
      ? { approve_zero: false } : {}),
    ...(k === "amount" && d.generated_reference ? { received: false, _block_submit: true } : {}),
  }));
  const blocked = !!data._block_submit;
  return (
    <form
      className="modal-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (blocked) {
          setError("Complete the required steps before submitting.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          await onSubmit(data);
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="modal-body">
        <div className="form-grid">
          {fields.map((f) => (
            <Field key={f.name} {...f} value={data[f.name]} onChange={update} />
          ))}
          {children?.(data, update)}
        </div>
        {error && <div className="error">{error}</div>}
      </div>
      <div className="modal-footer form-footer">
        {onCancel && (
          <Button type="button" kind="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || blocked}>
          {busy ? "Saving..." : typeof submit === "function" ? submit(data) : submit}
        </Button>
      </div>
    </form>
  );
}
export function Modal({
  title,
  subtitle,
  close,
  children,
  size = "md",
  compact = false,
}) {
  const titleId = "modal-title";
  const descId = "modal-desc";
  useEffect(() => {
    const f = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [close]);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className={
          "modal" +
          (size === "sm" ? " modal-sm" : "") +
          (size === "lg" ? " modal-lg" : "") +
          (compact ? " modal-compact" : "")
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? descId : undefined}
      >
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && !compact ? (
              <p id={descId}>{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            className="icon-btn modal-close"
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Panel({ title, subtitle, action, children }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Table({
  compact = false,
  columns,
  rows,
  empty = "No records yet.",
  loading = false,
}) {
  if (loading && !rows.length) {
    return (
      <div className="table-wrap skeleton-panel" aria-busy="true">
        <div className="skeleton-line wide" />
        <div className="skeleton-line" />
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
      </div>
    );
  }
  return (
    <div className={"table-wrap" + (compact ? " compact-table" : "") + (loading ? " is-loading" : "")}>
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c[0]}>{c[0]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || i}>
              {columns.map((c) => (
                <td key={c[0]} data-label={c[0]}>
                  {typeof c[1] === "function" ? c[1](r) : (r[c[1]] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <div className="empty">
          <Icon name="search" size={26} />
          <p>{empty}</p>
        </div>
      )}
    </div>
  );
}
export const fields = (...arr) =>
  arr.map((item) => {
    if (!Array.isArray(item)) return item;
    const [name, label, type, options, required, extra] = item;
    return { name, label, type, options, required, ...extra };
  });
export const opts = (a, label = "name") =>
  a.map((x) => ({ value: x.id, label: x[label] }));
export function PageHead({ eyebrow, title, description, action }) {
  return (
    <div className="page-head">
      <div className="page-head-copy">
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {action ? <div className="page-head-actions">{action}</div> : null}
    </div>
  );
}
export function Metric({ t, v, i, sub }) {
  return (
    <article className="metric">
      <div className="metric-top">
        <span>{t}</span>
        {i ? (
          <span className="metric-icon" aria-hidden="true">
            <Icon name={i} size={18} />
          </span>
        ) : null}
      </div>
      <strong>{v}</strong>
      {sub ? <small>{sub}</small> : null}
    </article>
  );
}
