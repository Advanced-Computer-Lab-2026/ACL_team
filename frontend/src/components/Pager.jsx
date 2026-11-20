import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/*
| One way to page a long list everywhere in the site, so every list behaves the same:
|
|   const paged = usePaged(items, 10, resetKey);
|   {paged.rows.map(...)}
|   <Pager paged={paged} noun="students" />
|
| `resetKey` sends the list back to its first page whenever it changes (a new search or filter).
| The bar only appears when there is more than one page.
*/
export const PAGE_SIZE = 10;

export function usePaged(items, pageSize = PAGE_SIZE, resetKey = "") {
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [resetKey]);

  const total = items.length;
  const pageCount = Math.max(Math.ceil(total / pageSize), 1);
  // A list that gets shorter never leaves the reader on a page that no longer exists
  const current = Math.min(page, pageCount - 1);
  const rows = items.slice(current * pageSize, current * pageSize + pageSize);

  return { page: current, setPage, rows, pageCount, pageSize, total };
}

export default function Pager({ paged, noun = "items" }) {
  const barRef = useRef(null);

  if (!paged || paged.pageCount <= 1) return null;

  const { page, pageCount, pageSize, total, setPage } = paged;
  const from = page * pageSize + 1;
  const to = Math.min((page + 1) * pageSize, total);

  function go(next) {
    setPage(next);
    // the new page starts at the top of the list, not wherever the reader was scrolled to
    barRef.current?.previousElementSibling?.scrollIntoView({ block: "start" });
  }

  return (
    <nav className="pager" aria-label={`Pages of ${noun}`} ref={barRef}>
      <span>
        {from}-{to} of {total} {noun}
      </span>

      <div>
        <button type="button" className="button secondary" disabled={page === 0} onClick={() => go(page - 1)}>
          <ChevronLeft size={16} aria-hidden="true" /> Previous
        </button>

        <span className="pager-page">
          Page {page + 1} of {pageCount}
        </span>

        <button type="button" className="button primary" disabled={page >= pageCount - 1} onClick={() => go(page + 1)}>
          Next <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
