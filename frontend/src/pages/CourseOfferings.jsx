import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Eye,
  EyeOff,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";

import api from "../services/api.js";

import {
  getCourseOfferingsByTerm,
  createCourseOffering,
  updateCourseOffering,
  addCourseOfferingSlot,
  updateCourseOfferingSlot,
  deleteCourseOfferingSlot,
  updateCourseOfferingPublication,
  updateTermPublication,
  deleteCourseOffering,
} from "../services/courseOfferingService.js";

import { getTerms } from "../services/termsService.js";

import "../styles/course-offerings.css";





/* ------------------------------------------------------------------ *
 * CONSTANTS (must match the backend and models/Slot.js)
 * ------------------------------------------------------------------ */

const DAYS = [
  "Saturday",
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
];

const TIME_SLOTS = [
  { id: 1, label: "Slot 1 — 08:15 - 09:45", startTime: "08:15", endTime: "09:45" },
  { id: 2, label: "Slot 2 — 10:00 - 11:30", startTime: "10:00", endTime: "11:30" },
  { id: 3, label: "Slot 3 — 11:45 - 13:15", startTime: "11:45", endTime: "13:15" },
  { id: 4, label: "Slot 4 — 13:45 - 15:15", startTime: "13:45", endTime: "15:15" },
  { id: 5, label: "Slot 5 — 15:45 - 17:15", startTime: "15:45", endTime: "17:15" },
];

const SLOT_TYPES = ["Lecture", "Tutorial", "Lab"];

const WIZARD_STEPS = ["Course", "People", "Slots"];

/* ------------------------------------------------------------------ *
 * HELPERS
 * ------------------------------------------------------------------ */

const DEFAULT_CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 25 };

const requiredMeetings = (hours) => Math.ceil(Number(hours || 0) / 2);
const requiredComponents = (course) => ({
  Lecture: requiredMeetings(course?.lectureHours),
  Tutorial: requiredMeetings(course?.tutorialHours),
  Lab: requiredMeetings(course?.labHours),
});
function allowedTypes(course) {
  const need = requiredComponents(course);
  const types = SLOT_TYPES.filter((t) => need[t] > 0);
  return types.length ? types : SLOT_TYPES;
}

const emptySlot = (type = "Lecture", groupNumber = 1) => ({
  type,
  groupNumber,
  day: "Saturday",
  timeSlotId: "",
  room: "",
  maxCapacity: DEFAULT_CAPACITY[type],
});

const emptyForm = (term = "") => ({
  course: "",
  term,
  instructors: [],
  eligibleGroups: [],
  slots: [emptySlot()],
});

function getErrorMessage(error, fallback) {
  return (
    error?.response?.data?.message ||
    error?.response?.data?.error ||
    error?.message ||
    fallback
  );
}
// ------------------------------------------------------------------
// LOCAL UI COMPONENTS
// Replaces the missing CoUI.jsx without changing the page logic.
// ------------------------------------------------------------------

function useToasts() {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback((type, message, details = []) => {
    const id = Date.now() + Math.random();

    setToasts((current) => [
      ...current,
      {
        id,
        type,
        message,
        details: Array.isArray(details) ? details : [],
      },
    ]);

    setTimeout(() => {
      dismiss(id);
    }, 5000);
  }, [dismiss]);

  return {
    toasts,
    push,
    dismiss,
  };
}


function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="co-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`co-toast ${toast.type}`}>
          <div className="co-toast-head">
            <strong>
              {toast.type === "error"
                ? "Error"
                : toast.type === "warn"
                ? "Warning"
                : "Success"}
            </strong>

            <button
              type="button"
              className="co-icon"
              aria-label="Dismiss"
              onClick={() => onDismiss(toast.id)}
            >
              <X size={14} />
            </button>
          </div>

          <p>{toast.message}</p>

          {toast.details?.length > 0 && (
            <ul>
              {toast.details.map((detail, index) => (
                <li key={index}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}


function StatusPill({ published }) {
  return (
    <span className={`co-pill${published ? " published" : ""}`}>
      {published ? "Published" : "Unpublished"}
    </span>
  );
}


function Drawer({
  open,
  title,
  subtitle,
  onClose,
  header,
  footer,
  children,
  wide = false,
}) {
  if (!open) return null;

  return (
    <div
      className="co-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <aside
        className={`co-drawer${wide ? " wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="co-drawer-head">
          <div className="co-drawer-title">
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="co-icon"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>

          {header}
        </div>

        <div className="co-drawer-body">{children}</div>

        {footer && <div className="co-drawer-foot">{footer}</div>}
      </aside>
    </div>
  );
}


function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  return (
    <div className="co-dialog-overlay">
      <div className="co-dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p>{body}</p>

        <div className="co-dialog-actions">
          <button
            type="button"
            className="co-btn"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>

          <button
            type="button"
            className={`co-btn ${danger ? "danger" : "primary"}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Saving..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
const getCourseCode = (c) =>
  c ? c.code || c.courseCode || c.courseId || "Unknown course" : "Unknown course";

const getCourseName = (c) => (c ? c.name || c.title || c.courseName || "" : "");

const getTermLabel = (t) =>
  t ? `${t.season || ""} ${t.academicYear || ""}`.trim() : "Unknown term";

const instructorNames = (offering) =>
  (offering.instructors || []).map((i) => i.name || i._id).join(", ");

function normalizeCurriculum(course) {
  if (!Array.isArray(course?.curriculum)) return [];

  return course.curriculum
    .map((g) => ({
      major: String(g?.major || "").trim(),
      semester: Number(g?.semester),
    }))
    .filter((g) => g.major && Number.isInteger(g.semester) && g.semester >= 1);
}

const sameGroup = (a, b) =>
  a.major === b.major && Number(a.semester) === Number(b.semester);

function toggleGroup(list, group) {
  return list.some((g) => sameGroup(g, group))
    ? list.filter((g) => !sameGroup(g, group))
    : [...list, { major: group.major, semester: Number(group.semester) }];
}

/** Returns an error message, or "" when the slot form is valid. */
function validateSlot(slot) {
  if (!Number.isInteger(Number(slot.groupNumber)) || Number(slot.groupNumber) < 1)
    return "group number must be a whole number of at least 1.";
  if (!TIME_SLOTS.some((t) => String(t.id) === String(slot.timeSlotId)))
    return "choose an official time slot.";
  if (!slot.room?.trim()) return "room is required.";
  if (!Number.isInteger(Number(slot.maxCapacity)) || Number(slot.maxCapacity) < 1)
    return "capacity must be at least 1.";
  return "";
}

function slotPayload(slot) {
  const t = TIME_SLOTS.find((x) => String(x.id) === String(slot.timeSlotId));

  return {
    type: slot.type,
    groupNumber: Number(slot.groupNumber),
    day: slot.day,
    startTime: t?.startTime,
    endTime: t?.endTime,
    room: slot.room.trim(),
    maxCapacity: Number(slot.maxCapacity),
  };
}

function slotToForm(slot) {
  const t = TIME_SLOTS.find(
    (x) => x.startTime === slot.startTime && x.endTime === slot.endTime
  );

  return {
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    timeSlotId: t?.id || "",
    room: slot.room || "",
    maxCapacity: slot.maxCapacity,
  };
}

function groupSlots(slots) {
  return SLOT_TYPES.map((type) => ({
    type,
    slots: slots
      .filter((s) => s.type === type)
      .sort((a, b) => Number(a.groupNumber) - Number(b.groupNumber)),
  })).filter((g) => g.slots.length > 0);
}

/* ------------------------------------------------------------------ *
 * SMALL COMPONENTS
 * ------------------------------------------------------------------ */

function SlotFields({ value, onChange, allowedTypes = SLOT_TYPES }) {
  const set = (name, v) => onChange({ ...value, [name]: v });

  return (
    <div className="co-form-grid">
      <div className="co-field">
        <label>Type</label>
        <select
          className="co-select"
          value={value.type}
          onChange={(e) =>
            onChange({
              ...value,
              type: e.target.value,
              maxCapacity: DEFAULT_CAPACITY[e.target.value],
            })
          }
        >
          {allowedTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="co-field">
        <label>Group number</label>
        <input
          className="co-input"
          type="number"
          min="1"
          value={value.groupNumber}
          onChange={(e) => set("groupNumber", e.target.value)}
        />
      </div>

      <div className="co-field">
        <label>Day</label>
        <select
          className="co-select"
          value={value.day}
          onChange={(e) => set("day", e.target.value)}
        >
          {DAYS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      <div className="co-field">
        <label>Time slot</label>
        <select
          className="co-select"
          value={value.timeSlotId}
          onChange={(e) => set("timeSlotId", e.target.value)}
        >
          <option value="">Choose a time slot</option>
          {TIME_SLOTS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className="co-field">
        <label>Room</label>
        <input
          className="co-input"
          value={value.room}
          onChange={(e) => set("room", e.target.value)}
          placeholder="e.g. C3.201"
        />
      </div>

      <div className="co-field">
        <label>Maximum capacity</label>
        <input
          className="co-input"
          type="number"
          min="1"
          value={value.maxCapacity}
          onChange={(e) => set("maxCapacity", e.target.value)}
        />
      </div>
    </div>
  );
}

function GroupPicker({ groups, selected, onToggle, emptyText }) {
  if (groups.length === 0) {
    return <p className="co-hint">{emptyText}</p>;
  }

  return (
    <div className="co-checks">
      {groups.map((group) => {
        const checked = selected.some((g) => sameGroup(g, group));

        return (
          <label
            key={`${group.major}-${group.semester}`}
            className={`co-check${checked ? " on" : ""}`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => onToggle(group)}
            />
            {group.major} · Semester {group.semester}
          </label>
        );
      })}
    </div>
  );
}

function InstructorPicker({ options, value, onChange }) {
  const [query, setQuery] = useState("");

  const byId = useMemo(
    () => new Map(options.map((o) => [o._id, o])),
    [options]
  );

  const matches = options
    .filter(
      (o) =>
        !value.includes(o._id) &&
        `${o.name} ${o.instructorId}`.toLowerCase().includes(query.trim().toLowerCase())
    )
    .slice(0, 8);

  return (
    <div className="co-picker">
      {value.length > 0 && (
        <div className="co-chips">
          {value.map((id) => (
            <span key={id} className="co-chip">
              {byId.get(id)?.name || id}
              <button
                type="button"
                aria-label="Remove instructor"
                onClick={() => onChange(value.filter((v) => v !== id))}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}

      <input
        className="co-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search instructors by name"
      />

      {query && matches.length > 0 && (
        <ul className="co-options">
          {matches.map((o) => (
            <li key={o._id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...value, o._id]);
                  setQuery("");
                }}
              >
                {o.name}
                <span>{o.instructorId}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {query && matches.length === 0 && (
        <p className="co-hint">No instructor matches “{query}”.</p>
      )}

      {options.length === 0 && (
        <p className="co-hint">
          No instructors are listed for this course in the catalogue yet.
        </p>
      )}
    </div>
  );
}

function CapacityBar({ assigned, max }) {
  const pct = max > 0 ? Math.min(100, (assigned / max) * 100) : 0;

  return (
    <div className="co-bar" aria-hidden="true">
      <i className={pct >= 100 ? "full" : ""} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * PAGE
 * ------------------------------------------------------------------ */

function CourseOfferings() {
  const { toasts, push, dismiss } = useToasts();

  const [terms, setTerms] = useState([]);
  const [courses, setCourses] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [selectedTermId, setSelectedTermId] = useState("");

  const [loadingTerms, setLoadingTerms] = useState(true);
  const [loadingOfferings, setLoadingOfferings] = useState(false);

  // Key of the action currently running, e.g. "create" or "publish:<id>"
  const [busy, setBusy] = useState(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [bulkOpen, setBulkOpen] = useState(false);

  // Create wizard
  const [wizardStep, setWizardStep] = useState(null); // null = closed, 0..2
  const [form, setForm] = useState(emptyForm(""));

  // Manage drawer
  const [manageId, setManageId] = useState(null);
  const [tab, setTab] = useState("overview");
  const [draft, setDraft] = useState(null); // offering details being edited
  const [editingSlotId, setEditingSlotId] = useState(null);
  const [slotDraft, setSlotDraft] = useState(emptySlot());
  const [addingSlot, setAddingSlot] = useState(false);
  const [newSlot, setNewSlot] = useState(emptySlot());

  const [confirm, setConfirm] = useState(null);

  const managed = offerings.find((o) => o._id === manageId) || null;

  const selectedCourse = useMemo(
    () => courses.find((c) => String(c._id) === String(form.course)),
    [courses, form.course]
  );

  const curriculumGroups = useMemo(
    () => normalizeCurriculum(selectedCourse),
    [selectedCourse]
  );

  // Dropdown options for the wizard's instructor picker: only the
  // instructors tied to the selected course (Course.possibleInstructors,
  // seeded from seed.js's INSTRUCTORS_BY_COURSE), not a global list.
  const courseInstructorOptions = useMemo(
    () =>
      (selectedCourse?.possibleInstructors || []).map((name) => ({
        _id: name,
        name,
        instructorId: "",
        email: "",
      })),
    [selectedCourse]
  );

  const visibleOfferings = useMemo(() => {
    const q = search.trim().toLowerCase();

    return offerings
      .filter((o) => {
        if (statusFilter === "published" && !o.published) return false;
        if (statusFilter === "unpublished" && o.published) return false;
        if (!q) return true;

        return `${getCourseCode(o.course)} ${getCourseName(o.course)} ${instructorNames(o)}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => getCourseCode(a.course).localeCompare(getCourseCode(b.course)));
  }, [offerings, search, statusFilter]);

  const publishedCount = offerings.filter((o) => o.published).length;

  /* ---------------------------- LOADING ---------------------------- */

  async function loadOfferings(termId) {
    if (!termId) {
      setOfferings([]);
      return;
    }

    try {
      setLoadingOfferings(true);

      const result = await getCourseOfferingsByTerm(termId);
      setOfferings(Array.isArray(result) ? result : result?.offerings || []);
    } catch (err) {
      push("error", getErrorMessage(err, "Failed to load course offerings."));
      setOfferings([]);
    } finally {
      setLoadingOfferings(false);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const result = await getTerms();
        const loaded = Array.isArray(result)
          ? result
          : result?.terms || result?.academicTerms || [];

        setTerms(loaded);

        const firstId = loaded[0]?._id || "";
        setSelectedTermId(firstId);
        setForm((c) => ({ ...c, term: firstId }));
      } catch (err) {
        push("error", getErrorMessage(err, "Failed to load academic terms."));
      } finally {
        setLoadingTerms(false);
      }
    })();

    (async () => {
      try {
        const response = await api.get("/courses");
        const data = response.data;
        setCourses(Array.isArray(data) ? data : data?.courses || []);
      } catch (err) {
        push("error", getErrorMessage(err, "Failed to load courses."));
      }
    })();
  }, [push]);

  useEffect(() => {
    if (selectedTermId) loadOfferings(selectedTermId);
  }, [selectedTermId]);

  /**
   * Runs an API action, shows the server's message in a toast,
   * then reloads the list. Returns true on success.
   */
  async function run(key, action, fallback) {
    setBusy(key);

    try {
      const result = await action();
      const skipped = (result?.skipped || []).map((s) => `${s.course}: ${s.reason}`);

      push(skipped.length ? "warn" : "success", result?.message || "Saved.", skipped);

      await loadOfferings(selectedTermId);
      return true;
    } catch (err) {
      push("error", getErrorMessage(err, fallback));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /* ---------------------------- TERM ---------------------------- */

  function handleTermChange(event) {
    const termId = event.target.value;

    setSelectedTermId(termId);
    setForm((c) => ({ ...c, term: termId }));
    closeManage();
  }

  function askTermPublication(published) {
    setBulkOpen(false);

    const label = getTermLabel(terms.find((t) => t._id === selectedTermId));

    setConfirm({
      title: `${published ? "Publish" : "Unpublish"} all offerings?`,
      body: published
        ? `Every complete offering in ${label} becomes visible for scheduling. Incomplete ones are skipped and listed.`
        : `Every offering in ${label} is hidden from scheduling. Offerings used by active schedules are skipped and listed.`,
      confirmLabel: published ? "Publish all" : "Unpublish all",
      danger: !published,
      onConfirm: async () => {
        await run(
          "term-publish",
          () => updateTermPublication(selectedTermId, published),
          "Failed to update term publication."
        );
        setConfirm(null);
      },
    });
  }

  /* ---------------------------- CREATE WIZARD ---------------------------- */

  function openWizard() {
    setForm(emptyForm(selectedTermId));
    setWizardStep(0);
  }

  const updateSlotAt = (index, value) =>
    setForm((c) => ({
      ...c,
      slots: c.slots.map((s, i) => (i === index ? value : s)),
    }));

  function wizardNext() {
    if (wizardStep === 0) {
      if (!form.course) return push("error", "Select a course.");
      if (!form.term) return push("error", "Select an academic term.");
    }

    if (wizardStep === 1 && form.eligibleGroups.length === 0) {
      return push("error", "Select at least one eligible major and semester.");
    }
        if (wizardStep === 1 && form.slots.every((s) => !s.room && !s.timeSlotId)) {
      const need = requiredComponents(selectedCourse);
      const rows = SLOT_TYPES.flatMap((type) =>
        Array.from({ length: need[type] }, (_, i) => emptySlot(type, i + 1))
      );
      setForm((c) => ({
        ...c,
        slots: rows.length ? rows : [emptySlot(allowedTypes(selectedCourse)[0])],
      }));
    }
    setWizardStep((s) => s + 1);
  }

  async function submitWizard() {
        const need = requiredComponents(selectedCourse);
    for (const type of SLOT_TYPES) {
      const have = form.slots.filter((s) => s.type === type).length;
      if (have < need[type]) {
        return push("error", `Add at least ${need[type]} ${type.toLowerCase()} slot(s); you have ${have}.`);
      }
    }
    const keys = new Set();

    for (let i = 0; i < form.slots.length; i++) {
      const slot = form.slots[i];
      const problem = validateSlot(slot);

      if (problem) return push("error", `Slot ${i + 1}: ${problem}`);

      const key = `${slot.type}-${Number(slot.groupNumber)}`;

      if (keys.has(key)) {
        return push("error", `Duplicate ${slot.type} group ${slot.groupNumber}.`);
      }

      keys.add(key);
    }

    const ok = await run(
      "create",
      () =>
        createCourseOffering({
          course: form.course,
          term: form.term,
          instructors: form.instructors,
          eligibleGroups: form.eligibleGroups,
          slots: form.slots.map(slotPayload),
        }),
      "Failed to create course offering."
    );

    if (ok) setWizardStep(null);
  }

  /* ---------------------------- MANAGE DRAWER ---------------------------- */

  function openManage(offering) {
    setManageId(offering._id);
    setTab("overview");
    setDraft(null);
    setEditingSlotId(null);
    setAddingSlot(false);
  }

  function closeManage() {
    setManageId(null);
    setDraft(null);
    setEditingSlotId(null);
    setAddingSlot(false);
  }

  function startEditDetails(offering) {
    setDraft({
      instructors: (offering.instructors || []).map((i) => i._id),
      eligibleGroups: Array.isArray(offering.eligibleGroups)
        ? offering.eligibleGroups
        : [],
    });
  }

  async function saveDetails(offering) {
    if (draft.eligibleGroups.length === 0) {
      return push("error", "Select at least one eligible major and semester.");
    }

    const ok = await run(
      "edit-offering",
      () =>
        updateCourseOffering(offering._id, {
          instructors: draft.instructors,
          eligibleGroups: draft.eligibleGroups,
        }),
      "Failed to update course offering."
    );

    if (ok) setDraft(null);
  }

  function handlePublication(offering) {
    return run(
      `publish:${offering._id}`,
      () => updateCourseOfferingPublication(offering._id, !offering.published),
      "Failed to update publication."
    );
  }

  function askDeleteOffering(offering) {
    if ((offering.slots || []).some((s) => Number(s.assignedCount || 0) > 0)) {
      return push(
        "error",
        "This offering cannot be deleted because students are assigned to one or more slots."
      );
    }

    setConfirm({
      title: `Delete ${getCourseCode(offering.course)}?`,
      body: `This removes the offering and its ${(offering.slots || []).length} slot(s) for ${getTermLabel(offering.term)}. This cannot be undone.`,
      confirmLabel: "Delete offering",
      danger: true,
      onConfirm: async () => {
        const ok = await run(
          `offering:${offering._id}`,
          () => deleteCourseOffering(offering._id),
          "Failed to delete course offering."
        );

        setConfirm(null);
        if (ok) closeManage();
      },
    });
  }

  /* ---------------------------- SLOTS ---------------------------- */

  function startEditSlot(slot) {
    setEditingSlotId(slot._id);
    setSlotDraft(slotToForm(slot));
    setAddingSlot(false);
  }

  async function saveSlot(offering, slot) {
    const problem = validateSlot(slotDraft);
    if (problem) return push("error", `Slot: ${problem}`);

    const ok = await run(
      "edit-slot",
      () => updateCourseOfferingSlot(offering._id, slot._id, slotPayload(slotDraft)),
      "Failed to update slot."
    );

    if (ok) setEditingSlotId(null);
  }

  function startAddSlot(offering) {
        const type = allowedTypes(offering.course)[0];
    const used = (offering.slots || [])
      .filter((s) => s.type === type)
      .map((s) => Number(s.groupNumber));
    setNewSlot(emptySlot(type, Math.max(0, ...used) + 1));
    setAddingSlot(true);
    setEditingSlotId(null);
  }

  async function saveNewSlot(offering) {
    const problem = validateSlot(newSlot);
    if (problem) return push("error", `New slot: ${problem}`);

    const ok = await run(
      "add-slot",
      () => addCourseOfferingSlot(offering._id, slotPayload(newSlot)),
      "Failed to add slot."
    );

    if (ok) setAddingSlot(false);
  }

  function askDeleteSlot(offering, slot) {
    if (Number(slot.assignedCount || 0) > 0) {
      return push("error", "This slot has assigned students and cannot be deleted.");
    }

    if ((offering.slots || []).length <= 1) {
      return push("error", "This is the last slot. Delete the whole offering instead.");
    }

    setConfirm({
      title: `Delete ${slot.type} ${slot.groupNumber}?`,
      body: "The group is removed from this offering. This cannot be undone.",
      confirmLabel: "Delete slot",
      danger: true,
      onConfirm: async () => {
        await run(
          `slot:${slot._id}`,
          () => deleteCourseOfferingSlot(offering._id, slot._id),
          "Failed to delete slot."
        );
        setConfirm(null);
      },
    });
  }

  /* ---------------------------- RENDER ---------------------------- */

  const managedCurriculum = managed ? normalizeCurriculum(managed.course) : [];

  // Dropdown options for the Manage drawer's "Edit instructors": the
  // managed offering's course's possibleInstructors, plus any instructor
  // already assigned to the offering (kept visible/removable even if it's
  // since fallen off the course's catalogue list).
  const draftInstructorOptions = useMemo(() => {
    const courseOptions = (managed?.course?.possibleInstructors || []).map((name) => ({
      _id: name,
      name,
      instructorId: "",
      email: "",
    }));

    const merged = new Map(courseOptions.map((o) => [o._id, o]));
    (managed?.instructors || []).forEach((i) => merged.set(i._id, i));
    return [...merged.values()];
  }, [managed]);

  return (
    <div>
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>Course Offerings</h1>
          <p className="page-description">
            Decide which catalogue courses run in a term, who teaches them, and
            which lecture, tutorial and lab groups students can be placed in.
          </p>
        </div>

        <button
          type="button"
          className="co-btn primary"
          onClick={openWizard}
          disabled={!selectedTermId}
        >
          <Plus size={16} />
          New offering
        </button>
      </div>

      <div className="co-toolbar">
        <select
          className="co-select"
          value={selectedTermId}
          onChange={handleTermChange}
          disabled={loadingTerms}
          aria-label="Academic term"
        >
          <option value="">Select an academic term</option>
          {terms.map((term) => (
            <option key={term._id} value={term._id}>
              {getTermLabel(term)}
            </option>
          ))}
        </select>

        <div className="co-search">
          <Search size={16} />
          <input
            className="co-input"
            placeholder="Search course or instructor"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="co-seg" role="group" aria-label="Filter by status">
          {[
            ["all", "All"],
            ["published", "Published"],
            ["unpublished", "Unpublished"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={statusFilter === key ? "on" : ""}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="co-menu">
          <button
            type="button"
            className="co-btn"
            disabled={!selectedTermId || offerings.length === 0}
            onClick={() => setBulkOpen((o) => !o)}
          >
            Term actions
          </button>

          {bulkOpen && (
            <div className="co-menu-panel">
              <button type="button" onClick={() => askTermPublication(true)}>
                Publish all offerings
              </button>
              <button type="button" onClick={() => askTermPublication(false)}>
                Unpublish all offerings
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="co-stats">
        <span>
          <b>{offerings.length}</b> offerings
        </span>
        <span>·</span>
        <span>
          <b>{publishedCount}</b> published
        </span>
        <span>·</span>
        <span>
          <b>{offerings.length - publishedCount}</b> unpublished
        </span>
      </div>

      {loadingOfferings ? (
        <div className="co-empty">Loading course offerings...</div>
      ) : visibleOfferings.length === 0 ? (
        <div className="co-empty">
          <BookOpen size={30} />
          <h3>{offerings.length === 0 ? "No offerings yet" : "Nothing matches"}</h3>
          <p>
            {offerings.length === 0
              ? "Create the first offering for this term to start building the timetable."
              : "Try a different search or status filter."}
          </p>
        </div>
      ) : (
        <div className="co-list">
          {visibleOfferings.map((offering) => (
            <div
              key={offering._id}
              className={`co-row${offering.published ? " published" : ""}`}
            >
              <div>
                <div className="co-code">{getCourseCode(offering.course)}</div>
                <div className="co-name">{getCourseName(offering.course)}</div>
              </div>

              <div className="co-cell">
                <span className="co-cell-label">Instructors</span>
                <span className="clip">{instructorNames(offering) || "None assigned"}</span>
              </div>

              <div className="co-cell">
                <span className="co-cell-label">Groups</span>
                {(offering.eligibleGroups || []).length}
              </div>

              <div className="co-cell">
                <span className="co-cell-label">Slots</span>
                {(offering.slots || []).length}
              </div>

              <div className="co-row-actions">
                <StatusPill published={offering.published} />

                <button
                  type="button"
                  className="co-btn sm"
                  disabled={busy === `publish:${offering._id}`}
                  onClick={() => handlePublication(offering)}
                >
                  {offering.published ? <EyeOff size={14} /> : <Eye size={14} />}
                  {busy === `publish:${offering._id}`
                    ? "Saving..."
                    : offering.published
                    ? "Unpublish"
                    : "Publish"}
                </button>

                <button
                  type="button"
                  className="co-btn sm"
                  onClick={() => openManage(offering)}
                >
                  Manage
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ------------------------------------------------------------ *
       * CREATE WIZARD
       * ------------------------------------------------------------ */}
      <Drawer
        open={wizardStep !== null}
        wide
        title="New course offering"
        subtitle="One catalogue course, delivered in one academic term."
        onClose={() => setWizardStep(null)}
        header={
          <div className="co-steps">
            {WIZARD_STEPS.map((label, i) => (
              <div
                key={label}
                className={`co-step${wizardStep === i ? " on" : ""}${
                  wizardStep > i ? " done" : ""
                }`}
              >
                <b>{i + 1}</b>
                {label}
              </div>
            ))}
          </div>
        }
        footer={
          <>
            <button
              type="button"
              className="co-btn"
              onClick={() =>
                wizardStep === 0 ? setWizardStep(null) : setWizardStep((s) => s - 1)
              }
            >
              {wizardStep === 0 ? (
                "Cancel"
              ) : (
                <>
                  <ArrowLeft size={15} /> Back
                </>
              )}
            </button>

            {wizardStep === 2 ? (
              <button
                type="button"
                className="co-btn primary"
                disabled={busy === "create"}
                onClick={submitWizard}
              >
                {busy === "create" ? "Creating..." : "Create offering"}
              </button>
            ) : (
              <button type="button" className="co-btn primary" onClick={wizardNext}>
                Next <ArrowRight size={15} />
              </button>
            )}
          </>
        }
      >
        {wizardStep === 0 && (
          <div className="co-form-grid">
            <div className="co-field full">
              <label>Course</label>
              <select
                className="co-select"
                value={form.course}
                onChange={(e) =>
                  setForm((c) => ({
                    ...c,
                    course: e.target.value,
                    eligibleGroups: [],
                    instructors: [],
                  }))
                }
              >
                <option value="">Select a course</option>
                {courses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {getCourseCode(course)}
                    {getCourseName(course) ? ` — ${getCourseName(course)}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="co-field full">
              <label>Academic term</label>
              <select
                className="co-select"
                value={form.term}
                onChange={(e) => setForm((c) => ({ ...c, term: e.target.value }))}
              >
                <option value="">Select an academic term</option>
                {terms.map((term) => (
                  <option key={term._id} value={term._id}>
                    {getTermLabel(term)}
                  </option>
                ))}
              </select>
              <p className="co-hint">
                New offerings start unpublished, so you can finish setting them
                up before students can see them.
              </p>
            </div>
          </div>
        )}

        {wizardStep === 1 && (
          <>
            <div className="co-section">
              <div className="co-section-head">
                <div>
                  <h3>Instructors</h3>
                  <p>Search by name. An offering needs at least one to be published.</p>
                </div>
              </div>

              <InstructorPicker
                options={courseInstructorOptions}
                value={form.instructors}
                onChange={(ids) => setForm((c) => ({ ...c, instructors: ids }))}
              />
            </div>

            <div className="co-section">
              <div className="co-section-head">
                <div>
                  <h3>Eligible majors and semesters</h3>
                  <p>Taken from the course's curriculum.</p>
                </div>
              </div>

              <GroupPicker
                groups={curriculumGroups}
                selected={form.eligibleGroups}
                onToggle={(group) =>
                  setForm((c) => ({
                    ...c,
                    eligibleGroups: toggleGroup(c.eligibleGroups, group),
                  }))
                }
                emptyText="No curriculum groups are stored for this course."
              />
            </div>
          </>
        )}

        {wizardStep === 2 && (
          <div className="co-section">
            <div className="co-section-head">
              <div>
                <h3>Teaching slots</h3>
                <p>Add every lecture, tutorial and lab group for this offering.</p>
              </div>

              <button
                type="button"
                className="co-btn sm"
                onClick={() =>
                  setForm((c) => ({ ...c, slots: [...c.slots, emptySlot()] }))
                }
              >
                <Plus size={14} /> Add slot
              </button>
            </div>

            {form.slots.map((slot, index) => (
              <div key={index} className="co-slotcard">
                <div className="co-slotcard-head">
                  Slot {index + 1}

                  {form.slots.length > 1 && (
                    <button
                      type="button"
                      className="co-icon"
                      aria-label="Remove slot"
                      onClick={() =>
                        setForm((c) => ({
                          ...c,
                          slots: c.slots.filter((_, i) => i !== index),
                        }))
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>

                <SlotFields value={slot} onChange={(v) => updateSlotAt(index, v)} />
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* ------------------------------------------------------------ *
       * MANAGE DRAWER
       * ------------------------------------------------------------ */}
      <Drawer
        open={Boolean(managed)}
        title={managed ? getCourseCode(managed.course) : ""}
        subtitle={
          managed
            ? `${getCourseName(managed.course)} · ${getTermLabel(managed.term)}`
            : ""
        }
        onClose={closeManage}
        header={
          managed && (
            <div className="co-tabs">
              <button
                type="button"
                className={`co-tab${tab === "overview" ? " on" : ""}`}
                onClick={() => setTab("overview")}
              >
                Overview
              </button>
              <button
                type="button"
                className={`co-tab${tab === "slots" ? " on" : ""}`}
                onClick={() => setTab("slots")}
              >
                Slots ({(managed.slots || []).length})
              </button>
            </div>
          )
        }
        footer={
          managed && (
            <>
              <StatusPill published={managed.published} />

              <button
                type="button"
                className="co-btn primary"
                disabled={busy === `publish:${managed._id}`}
                onClick={() => handlePublication(managed)}
              >
                {managed.published ? <EyeOff size={15} /> : <Eye size={15} />}
                {busy === `publish:${managed._id}`
                  ? "Saving..."
                  : managed.published
                  ? "Unpublish offering"
                  : "Publish offering"}
              </button>
            </>
          )
        }
      >
        {managed && tab === "overview" && (
          <>
            <div className="co-section">
              <div className="co-section-head">
                <h3>Details</h3>

                {draft ? (
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button type="button" className="co-btn sm" onClick={() => setDraft(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="co-btn sm primary"
                      disabled={busy === "edit-offering"}
                      onClick={() => saveDetails(managed)}
                    >
                      {busy === "edit-offering" ? "Saving..." : "Save"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="co-btn sm"
                    onClick={() => startEditDetails(managed)}
                  >
                    <Pencil size={13} /> Edit
                  </button>
                )}
              </div>

              {draft ? (
                <div style={{ display: "grid", gap: "20px" }}>
                  <div className="co-field">
                    <label>Instructors</label>
                    <InstructorPicker
                      options={draftInstructorOptions}
                      value={draft.instructors}
                      onChange={(ids) => setDraft((d) => ({ ...d, instructors: ids }))}
                    />
                  </div>

                  <div className="co-field">
                    <label>Eligible majors and semesters</label>
                    <GroupPicker
                      groups={managedCurriculum}
                      selected={draft.eligibleGroups}
                      onToggle={(group) =>
                        setDraft((d) => ({
                          ...d,
                          eligibleGroups: toggleGroup(d.eligibleGroups, group),
                        }))
                      }
                      emptyText="No curriculum groups are stored for this course."
                    />
                  </div>
                </div>
              ) : (
                <div style={{ display: "grid", gap: "18px" }}>
                  <div className="co-kv">
                    <span>Instructors</span>
                    {(managed.instructors || []).length > 0 ? (
                      <div className="co-chips">
                        {managed.instructors.map((i) => (
                          <span key={i._id} className="co-chip plain">
                            {i.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      "None assigned"
                    )}
                  </div>

                  <div className="co-kv">
                    <span>Eligible groups</span>
                    {(managed.eligibleGroups || []).length > 0 ? (
                      <div className="co-chips">
                        {managed.eligibleGroups.map((g) => (
                          <span key={`${g.major}-${g.semester}`} className="co-chip plain">
                            {g.major} · Sem {g.semester}
                          </span>
                        ))}
                      </div>
                    ) : (
                      "None"
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="co-section">
              <div className="co-section-head">
                <div>
                  <h3>Delete offering</h3>
                  <p>
                    Removes the offering and all of its slots. Not possible while
                    students are assigned or a template uses it.
                  </p>
                </div>

                <button
                  type="button"
                  className="co-btn danger"
                  disabled={busy === `offering:${managed._id}`}
                  onClick={() => askDeleteOffering(managed)}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            </div>
          </>
        )}

        {managed && tab === "slots" && (
          <>
            <div className="co-section-head" style={{ marginBottom: "16px" }}>
              <div>
                <h3>Teaching slots</h3>
                <p>Lecture, tutorial and lab groups for this offering.</p>
              </div>

              <button
                type="button"
                className="co-btn sm"
                onClick={() => (addingSlot ? setAddingSlot(false) : startAddSlot(managed))}
              >
                <Plus size={14} /> {addingSlot ? "Cancel" : "Add slot"}
              </button>
            </div>

            {addingSlot && (
              <div className="co-slotcard" style={{ marginBottom: "18px" }}>
                <div className="co-slotcard-head">New slot</div>
                <SlotFields value={newSlot} onChange={setNewSlot} />
                <div className="co-slot-edit" style={{ padding: "14px 0 0", background: "none" }}>
                  <div className="actions">
                    <button
                      type="button"
                      className="co-btn sm primary"
                      disabled={busy === "add-slot"}
                      onClick={() => saveNewSlot(managed)}
                    >
                      {busy === "add-slot" ? "Saving..." : "Save slot"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {(managed.slots || []).length === 0 ? (
              <p className="co-hint">No slots yet.</p>
            ) : (
              groupSlots(managed.slots).map((group) => (
                <div key={group.type} className="co-slotgroup">
                  <h4>{group.type}s</h4>

                  {group.slots.map((slot) => {
                    const assigned = Number(slot.assignedCount || 0);
                    const editing = editingSlotId === slot._id;

                    return (
                      <div key={slot._id} className="co-slot">
                        <div className="co-slot-main">
                          <div>
                            <div className="co-slot-title">
                              {slot.type} {slot.groupNumber}
                            </div>

                            <div className="co-slot-meta">
                              <span>
                                <Clock size={13} />
                                {slot.day.slice(0, 3)} {slot.startTime}–{slot.endTime}
                              </span>
                              <span>
                                <MapPin size={13} />
                                {slot.room}
                              </span>
                              <span>
                                <Users size={13} />
                                {assigned} / {slot.maxCapacity} · {slot.remainingCapacity} left
                              </span>
                            </div>

                            <CapacityBar assigned={assigned} max={Number(slot.maxCapacity)} />
                          </div>

                          <div style={{ display: "flex", gap: "2px" }}>
                            <button
                              type="button"
                              className="co-icon"
                              aria-label="Edit slot"
                              onClick={() =>
                                editing ? setEditingSlotId(null) : startEditSlot(slot)
                              }
                            >
                              <Pencil size={15} />
                            </button>

                            <button
                              type="button"
                              className="co-icon"
                              aria-label="Delete slot"
                              disabled={busy === `slot:${slot._id}`}
                              onClick={() => askDeleteSlot(managed, slot)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>

                        {editing && (
                          <div className="co-slot-edit">
                            {assigned > 0 && (
                              <p className="co-hint" style={{ marginTop: 0, marginBottom: "12px" }}>
                                {assigned} student(s) are assigned, so only room and
                                capacity can change.
                              </p>
                            )}

                            <SlotFields value={slotDraft} onChange={setSlotDraft} />

                            <div className="actions">
                              <button
                                type="button"
                                className="co-btn sm primary"
                                disabled={busy === "edit-slot"}
                                onClick={() => saveSlot(managed, slot)}
                              >
                                {busy === "edit-slot" ? "Saving..." : "Save slot"}
                              </button>

                              <button
                                type="button"
                                className="co-btn sm"
                                onClick={() => setEditingSlotId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        body={confirm?.body}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        busy={Boolean(busy)}
        onConfirm={() => confirm?.onConfirm()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

export default CourseOfferings;
