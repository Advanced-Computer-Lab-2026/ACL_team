import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Moon, Search, Sun } from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import { canAccessPath } from "../navigation.js";
import { NAV_LINKS, canSee } from "./navLinks.js";

// Ctrl+K (or Cmd+K) opens a quick "go to" box for every page the user may open
function CommandPalette({ theme, toggleTheme }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const items = useMemo(() => {
    const pages = NAV_LINKS.filter((link) => canSee(link, user) && canAccessPath(user, link.to)).map((link) => ({
      key: `${link.to}-${link.label}`,
      label: link.label,
      icon: link.icon,
      hint: "Go to page",
      run: () => navigate(link.to),
    }));

    const actions = [
      {
        key: "theme",
        label: theme === "light" ? "Switch to dark mode" : "Switch to light mode",
        icon: theme === "light" ? Moon : Sun,
        hint: "Appearance",
        run: toggleTheme,
      },
    ];

    return [...pages, ...actions];
  }, [user, navigate, theme, toggleTheme]);

  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    return text ? items.filter((item) => item.label.toLowerCase().includes(text)) : items;
  }, [items, query]);

  useEffect(() => {
    function onKey(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        setQuery("");
        setActive(0);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function choose(item) {
    setOpen(false);
    item.run();
  }

  function onInputKey(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => Math.min(value + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) => Math.max(value - 1, 0));
    } else if (event.key === "Enter" && results[active]) {
      choose(results[active]);
    }
  }

  if (!open) return null;

  return (
    <div className="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Quick navigation">
        <div className="palette-search">
          <Search size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKey}
            placeholder="Go to a page…"
            aria-label="Search pages"
          />
          <kbd>Esc</kbd>
        </div>

        <ul className="palette-list">
          {results.map((item, index) => {
            const Icon = item.icon;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  className={index === active ? "active" : ""}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(item)}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                  <small>{item.hint}</small>
                  {index === active && <CornerDownLeft size={14} />}
                </button>
              </li>
            );
          })}

          {!results.length && <li className="palette-empty">No page matches “{query}”.</li>}
        </ul>
      </div>
    </div>
  );
}

export default CommandPalette;
