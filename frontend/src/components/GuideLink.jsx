import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";

/*
| A short link for the explanation of a check or a rule. Pressing it opens the explanation right under
| the link, on the page itself; pressing it again closes it. Nothing covers the page.
| It is a block (the explanation needs room), so place it outside paragraphs and headings.
|
|   <GuideLink label="What is checked?" title="What is checked">
|     <p>...</p>
|   </GuideLink>
*/
export default function GuideLink({ label = "How this works", title, children }) {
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
        <div id={bodyId} className="guide-body guide-expand" role="region" aria-label={title || label}>
          {children}
        </div>
      )}
    </div>
  );
}
