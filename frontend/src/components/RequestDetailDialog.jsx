import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/*
 * Shared pieces for the coordinator's request pages (Extra-Hours Requests and
 * Mandatory-Course Removal Requests): a details dialog, labelled sections, a
 * label/value list and a coloured badge. Styles live in styles/request-pages.css.
 */

export function RequestDetailDialog({ title, subtitle, badge, onClose, children }) {
  const panelRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();

    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="rq-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="rq-panel" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panelRef}>
        <header className="rq-panel-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {badge}
          <button type="button" className="rq-close" onClick={onClose} aria-label="Close details">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="rq-panel-body">{children}</div>
      </div>
    </div>
  );
}

// The same details as RequestDetailDialog, shown as a whole page (the top bar's Back button returns to the list)
export function RequestDetailPage({ title, subtitle, badge, children }) {
  return (
    <div className="rq-page">
      <header className="rq-page-header">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {badge}
      </header>

      <div className="rq-page-body">{children}</div>
    </div>
  );
}

export function DetailSection({ title, badge = null, children, wide = false }) {
  return (
    <section className={`rq-section${wide ? " wide" : ""}`}>
      <div className="rq-section-head">
        <h3>{title}</h3>
        {badge}
      </div>
      {children}
    </section>
  );
}

// items: [[label, value], ...]; empty values show an em dash
export function Facts({ items }) {
  return (
    <dl className="rq-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value === null || value === undefined || value === "" ? "—" : value}</dd>
        </div>
      ))}
    </dl>
  );
}

// tone: good | warn | bad | muted
export function Badge({ tone = "muted", children }) {
  return <span className={`rq-badge ${tone}`}>{children}</span>;
}

export const shortDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const longDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
