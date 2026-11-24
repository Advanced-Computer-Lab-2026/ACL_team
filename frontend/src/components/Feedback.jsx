import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";

import { FeedbackContext } from "./feedbackContext.js";

const ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  warning: TriangleAlert,
  info: Info,
};

// Errors stay a little longer so they can be read
const DURATION = { success: 4000, info: 4500, warning: 6000, error: 7000 };
const MAX_TOASTS = 4;

function messageOf(value) {
  if (typeof value === "string") return value;

  return (
    value?.response?.data?.message ||
    value?.response?.data?.error?.message ||
    value?.message ||
    "Something went wrong. Please try again."
  );
}

let nextId = 1;

// The name a person sees for a field: its label, else aria-label, placeholder or name
function fieldLabel(field) {
  const own = field.labels?.[0]?.textContent;

  if (own) return own.replace(/\*/g, "").trim();

  let node = field;

  for (let depth = 0; depth < 3 && node; depth += 1, node = node.parentElement) {
    const before = node.previousElementSibling;

    if (before?.tagName === "LABEL") return before.textContent.replace(/\*/g, "").trim();
  }

  return field.getAttribute("aria-label") || field.placeholder || field.name || "this field";
}

// Replaces the browser's own "Please fill out this field" bubble
function describeInvalid(field) {
  const label = fieldLabel(field);
  const { validity } = field;

  if (validity.valueMissing) {
    if (field.tagName === "SELECT") return `Please choose an option for "${label}".`;
    if (field.type === "checkbox") return `Please tick "${label}" to continue.`;
    if (field.type === "file") return `Please choose a file for "${label}".`;
    return `Please fill in "${label}".`;
  }

  if (validity.typeMismatch) {
    return `Please enter a valid ${field.type === "email" ? "email address" : "value"} for "${label}".`;
  }

  if (validity.patternMismatch) {
    return field.title || `"${label}" is not in the expected format.`;
  }

  return `"${label}": ${field.validationMessage}`;
}

function Toast({ toast, onClose }) {
  const Icon = ICONS[toast.type];

  useEffect(() => {
    const timer = setTimeout(() => onClose(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onClose]);

  return (
    <div className={`toast toast-${toast.type}`} role={toast.type === "error" ? "alert" : "status"}>
      <Icon size={20} className="toast-icon" aria-hidden="true" />

      <div className="toast-body">
        {toast.title && <strong>{toast.title}</strong>}
        <span>{toast.message}</span>
      </div>

      <button type="button" className="toast-close" onClick={() => onClose(toast.id)} aria-label="Dismiss">
        <X size={16} />
      </button>

      <span className="toast-timer" style={{ animationDuration: `${toast.duration}ms` }} />
    </div>
  );
}

function ConfirmDialog({ request, onAnswer }) {
  const confirmRef = useRef(null);

  useEffect(() => {
    confirmRef.current?.focus();

    function onKey(event) {
      if (event.key === "Escape") onAnswer(false);
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);

  const tone = request.tone ?? "default";

  return (
    <div className="confirm-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onAnswer(false)}>
      <div className={`confirm-dialog confirm-${tone}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className="confirm-icon">{tone === "danger" ? <AlertTriangle size={24} /> : <Info size={24} />}</div>

        <h2 id="confirm-title">{request.title ?? "Are you sure?"}</h2>
        {request.message && <p>{request.message}</p>}

        <div className="confirm-actions">
          {/* hideCancel turns the dialog into a message with a single OK button */}
          {!request.hideCancel && (
            <button type="button" className="button secondary" onClick={() => onAnswer(false)}>
              {request.cancelLabel ?? "Cancel"}
            </button>
          )}

          <button
            type="button"
            ref={confirmRef}
            className={`button ${tone === "danger" ? "reject" : tone === "approve" ? "approve" : "primary"}`}
            onClick={() => onAnswer(true)}
          >
            {request.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [request, setRequest] = useState(null);
  const resolver = useRef(null);

  const close = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback((type, value, title) => {
    const message = messageOf(value);

    setToasts((list) => {
      // The same message twice in a row is shown once
      if (list.some((t) => t.type === type && t.message === message)) return list;

      return [...list, { id: nextId++, type, title, message, duration: DURATION[type] }].slice(-MAX_TOASTS);
    });
  }, []);

  const toast = useMemo(
    () => ({
      success: (value, title) => show("success", value, title),
      error: (value, title) => show("error", value, title),
      info: (value, title) => show("info", value, title),
      warning: (value, title) => show("warning", value, title),
    }),
    [show]
  );

  const confirm = useCallback(
    (options = {}) =>
      new Promise((resolve) => {
        resolver.current = resolve;
        setRequest(typeof options === "string" ? { message: options } : options);
      }),
    []
  );

  const answer = useCallback((value) => {
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  }, []);

  // Every form on the site reports an empty or wrong field the same way, as a toast
  useEffect(() => {
    let announced = false;

    function onInvalid(event) {
      event.preventDefault();

      const field = event.target;
      field.classList.add("field-invalid");

      if (!announced) {
        announced = true;
        field.focus?.();
        show("error", describeInvalid(field), "Check this field");
        setTimeout(() => {
          announced = false;
        }, 0);
      }
    }

    function onInput(event) {
      event.target.classList?.remove("field-invalid");
    }

    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("change", onInput, true);

    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("change", onInput, true);
    };
  }, [show]);

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}

      <div className="toast-region" aria-live="polite">
        {toasts.map((item) => (
          <Toast key={item.id} toast={item} onClose={close} />
        ))}
      </div>

      {request && <ConfirmDialog request={request} onAnswer={answer} />}
    </FeedbackContext.Provider>
  );
}
