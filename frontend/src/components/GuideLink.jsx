import { useState } from "react";
import { createPortal } from "react-dom";

import { RequestDetailDialog } from "./RequestDetailDialog.jsx";

/*
| A short link for the explanation of a check or a rule. The long text stays out of the page: pressing
| the link opens the guide in a small window, and Escape or the close button brings the reader back.
| The window is drawn on the page itself (not inside the paragraph or heading that holds the link),
| so it is valid wherever the link is placed.
|
|   <GuideLink label="What is checked?" title="What is checked">
|     <p>...</p>
|   </GuideLink>
*/
export default function GuideLink({ label = "How this works", title, children }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="guide-link" onClick={() => setOpen(true)}>
        {label}
      </button>

      {open &&
        createPortal(
          <RequestDetailDialog title={title || label} onClose={() => setOpen(false)}>
            <div className="guide-body">{children}</div>
          </RequestDetailDialog>,
          document.body
        )}
    </>
  );
}
