import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";

// One reason per row: a short title; pressing it opens its details, and only one is open at a time
function Reasons({ items, horizontal }) {
  const [openIndex, setOpenIndex] = useState(-1);

  // Horizontal: the reasons are small chips side by side and the opened one shows below them
  if (horizontal) {
    return (
      <div className="reasons-h">
        <div className="reason-chips">
          {items.map(([title], index) => (
            <button
              key={title}
              type="button"
              className={`reason-chip${openIndex === index ? " open" : ""}`}
              aria-expanded={openIndex === index}
              onClick={() => setOpenIndex(openIndex === index ? -1 : index)}
            >
              {title}
            </button>
          ))}
        </div>
        <p className="reason-detail reserved">{openIndex >= 0 ? items[openIndex][1] : "Pick a reason to read more."}</p>
      </div>
    );
  }

  return (
    <ul className="reasons">
      {items.map(([title, detail], index) => {
        const open = openIndex === index;

        return (
          <li key={title} className={open ? "open" : ""}>
            <button type="button" className="reason-row" aria-expanded={open} onClick={() => setOpenIndex(open ? -1 : index)}>
              <span>{title}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            {open && <p className="reason-detail">{detail}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export default function GuideLink({ label = "How this works", title, reasons, horizontal = true, children }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  return (
    <div className={`guide${open ? " open" : ""}`}>
      <button
        type="button"
        className="guide-link"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
        <ChevronDown size={14} className="guide-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div id={bodyId} className="guide-body guide-inline" role="region" aria-label={title || label}>
          {children}
          {reasons && <Reasons items={reasons} horizontal={horizontal} />}
        </div>
      )}
    </div>
  );
}
