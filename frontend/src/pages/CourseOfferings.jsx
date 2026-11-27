import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  Clock,
  Copy,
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

import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api.js";

import {
  getCourseOfferingsByTerm,
  getTermConflicts,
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

// Must match backend/models/Slot.js's DEFAULT_CAPACITY
const DEFAULT_CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 25 };

// Winter runs the odd semesters, Spring the even ones (Summer is open)
const SEASON_PARITY = { Winter: 1, Spring: 0 };

const termHasStarted = (term) =>
  Boolean(term?.termStart) && new Date(term.termStart) <= new Date();

const groupFitsSeason = (group, season) =>
  SEASON_PARITY[season] === undefined ||
  Number(group.semester) % 2 === SEASON_PARITY[season];

// 2 hours = 1 lecture / tutorial / lab per week (see the curriculum sheet)
const HOUR_FIELD = { Lecture: "lectureHours", Tutorial: "tutorialHours", Lab: "labHours" };

/** Weekly meetings each group of a course may have, from its credit hours. */
function allowanceFor(course) {
  const out = {};

  for (const type of ["Lecture", "Tutorial", "Lab"]) {
    const hours = Number(course?.[HOUR_FIELD[type]] || 0);
    out[type] = { hours, meetings: Math.ceil(hours / 2) };
  }

  return out;
}

// When no hours are stored for a course, every type stays allowed
const hoursKnown = (allowance) =>
  Object.values(allowance).some((a) => a.meetings > 0);

function allowedTypesFor(course) {
  const allowance = allowanceFor(course);
  if (!hoursKnown(allowance)) return ["Lecture", "Tutorial", "Lab"];
  return ["Lecture", "Tutorial", "Lab"].filter((t) => allowance[t].meetings > 0);
}

/** Returns an error message when a list of slots breaks the course's hours. */
function validateAllowance(course, slots) {
  const allowance = allowanceFor(course);
  if (!hoursKnown(allowance)) return "";

  const counts = {};

  for (const slot of slots) {
    const a = allowance[slot.type];

    if (!a || a.meetings === 0) {
      return `${course.code} has no ${slot.type.toLowerCase()} hours, so it cannot have a ${slot.type.toLowerCase()} slot.`;
    }

    const key = `${slot.type}-${lectureGroupKey(slot)}-${Number(slot.groupNumber)}`;
    counts[key] = (counts[key] || 0) + 1;

    if (counts[key] > a.meetings) {
      return `${slot.type === "Lecture" ? `${slot.type} group ${slot.groupNumber}` : `${slot.type} ${slot.groupNumber}`}${lectureGroupKey(slot) ? ` of lecture group ${lectureGroupKey(slot)}` : ""} can only meet ${a.meetings} time(s) a week (${a.hours} ${slot.type.toLowerCase()} hours).`;
    }
  }

  return "";
}

const courseFitsSeason = (course, season) =>
  !Array.isArray(course?.offeringSeason) ||
  course.offeringSeason.length === 0 ||
  course.offeringSeason.includes(season);

const WIZARD_STEPS = ["Course", "People", "Slots"];

/* ------------------------------------------------------------------ *
 * HELPERS
 * ------------------------------------------------------------------ */

// Tutorials and labs are numbered inside their lecture group (every lecture group has its own
// tutorials 1, 2, 3, ...), so two slots are the same section only when the lecture group matches too.
const lectureGroupKey = (slot) =>
  slot.type === "Lecture" || slot.lectureGroup === undefined || slot.lectureGroup === null || slot.lectureGroup === ""
    ? ""
    : String(Number(slot.lectureGroup));
const sameSection = (a, b) =>
  a.type === b.type && Number(a.groupNumber) === Number(b.groupNumber) && lectureGroupKey(a) === lectureGroupKey(b);

const emptySlot = () => ({
  type: "Lecture",
  groupNumber: 1,
  // Tutorials and labs: the lecture group they belong to
  lectureGroup: 1,
  day: "Saturday",
  timeSlotId: "",
  room: "",
  maxCapacity: DEFAULT_CAPACITY.Lecture,
});

// A blank slot of the first type the course has hours for
const emptySlotFor = (course) => {
  const type = allowedTypesFor(course)[0];
  return { ...emptySlot(), type, maxCapacity: DEFAULT_CAPACITY[type] };
};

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

    // A message with details stays longer, so there is time to open them
    setTimeout(() => {
      dismiss(id);
    }, Array.isArray(details) && details.length > 0 ? 20000 : 5000);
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
            <details className="co-toast-details">
              <summary>
                Show {toast.details.length} {toast.details.length === 1 ? "detail" : "details"}
              </summary>

              <ul>
                {toast.details.map((detail, index) => (
                  <li key={index}>{detail}</li>
                ))}
              </ul>
            </details>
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
            className="button secondary"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>

          <button
            type="button"
            className={`button ${danger ? "reject" : "primary"}`}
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

const isSpecialCourse = (course) => {
  const code = getCourseCode(course);
  const specialPrefixes = ["DE", "AS", "SM", "CPS", "RPW"];
  return specialPrefixes.some((prefix) => code.startsWith(prefix));
};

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
function validateSlot(slot, course) {
  if (!Number.isInteger(Number(slot.groupNumber)) || Number(slot.groupNumber) < 1)
    return "group number must be a whole number of at least 1.";
  // English and German courses are open to everyone: their tutorials have no lecture group
  if (
    slot.type !== "Lecture" &&
    !isSpecialCourse(course) &&
    (!Number.isInteger(Number(slot.lectureGroup)) || Number(slot.lectureGroup) < 1)
  )
    return "enter the lecture group this slot belongs to.";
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
    ...(slot.type === "Lecture" || !(Number(slot.lectureGroup) >= 1)
      ? {}
      : { lectureGroup: Number(slot.lectureGroup) }),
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
    lectureGroup: slot.lectureGroup ?? "",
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
      .sort((a, b) => Number(lectureGroupKey(a)) - Number(lectureGroupKey(b)) || Number(a.groupNumber) - Number(b.groupNumber)),
  })).filter((g) => g.slots.length > 0);
}

/* ------------------------------------------------------------------ *
 * SMALL COMPONENTS
 * ------------------------------------------------------------------ */

function AllowanceBanner({ course }) {
  if (!course) return null;

  const allowance = allowanceFor(course);

  if (!hoursKnown(allowance)) {
    return <p className="co-hint">No weekly hours are stored for this course, so any slot type is accepted.</p>;
  }

  return (
    <div className="co-hint" style={{ margin: "0 0 12px" }}>
      <b>Allowed slots per group (2 hours = 1 slot):</b>{" "}
      {["Lecture", "Tutorial", "Lab"].map((type, i) => {
        const a = allowance[type];

        return (
          <span key={type}>
            {i > 0 ? " · " : ""}
            {type}: {a.meetings > 0 ? `${a.meetings} (${a.hours} h)` : "none"}
          </span>
        );
      })}
    </div>
  );
}

function SlotFields({ value, onChange, allowedTypes = SLOT_TYPES, lockedCapacity, noLectureGroup = false }) {
  const set = (name, v) => onChange({ ...value, [name]: v });

  return (
    <div className="co-form-grid">
      <div className="co-field">
        <label>Type</label>
        <select
          className="co-select"
          value={value.type}
          onChange={(e) => {
            const type = e.target.value;
            // Reset capacity to the standard default for the newly chosen
            // type (Lecture 120, Tutorial 25, Lab 25); still editable below.
            onChange({ ...value, type, maxCapacity: DEFAULT_CAPACITY[type] });
          }}
        >
          {allowedTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="co-field">
        <label>
          {value.type === "Lecture" ? "Lecture group number" : `${value.type} number`}
        </label>
        <input
          className="co-input"
          type="number"
          min="1"
          value={value.groupNumber}
          onChange={(e) => set("groupNumber", e.target.value)}
        />
      </div>

      {value.type !== "Lecture" && !noLectureGroup && (
        <div className="co-field">
          <label>Belongs to lecture group</label>
          <input
            className="co-input"
            type="number"
            min="1"
            value={value.lectureGroup ?? ""}
            onChange={(e) => set("lectureGroup", e.target.value)}
          />
          <p className="co-hint">
            Group {value.lectureGroup || "…"}'s template will list this {value.type.toLowerCase()}.
            Total {value.type.toLowerCase()} seats of a lecture group cannot exceed its lecture capacity.
            Create numbers in order (tutorial 2 only after tutorial 1). Lab N goes with tutorial N.
            A course with no lectures needs no lecture first: this is simply the group it is assigned to,
            and its seats are limited by the same lecture group in the other subjects of the semester.
          </p>
        </div>
      )}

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
          value={lockedCapacity ?? value.maxCapacity}
          readOnly={lockedCapacity != null}
          onChange={(e) => set("maxCapacity", e.target.value)}
        />
        {lockedCapacity != null && (
          <p className="co-hint">
            {value.type === "Lab" ? "Lab" : "Tutorial"} {value.groupNumber} takes the capacity of{" "}
            {value.type === "Lab" ? "tutorial" : "lab"} {value.groupNumber}. A tutorial and its lab share one
            capacity.
          </p>
        )}
      </div>
    </div>
  );
}

const PARTNER = { Tutorial: "Lab", Lab: "Tutorial" };

/**
 * Tutorial N and lab N hold the same seats. `others` are the other slots of the
 * offering (or of the form). Switching a slot to Tutorial/Lab takes the number
 * and capacity of a partner still waiting for its match; typing a number that
 * already has a partner adopts that partner's capacity and lecture group.
 */
function withPartnerDefaults(prev, next, others) {
  if (!PARTNER[next.type]) return next;

  const partnerType = PARTNER[next.type];

  if (next.type !== prev.type) {
    const keyOf = (o) => `${lectureGroupKey(o)}|${Number(o.groupNumber)}`;
    const mine = others.filter((o) => o.type === next.type).map(keyOf);
    const waiting = others
      .filter((o) => o.type === partnerType && !mine.includes(keyOf(o)))
      .sort((a, b) => Number(lectureGroupKey(a)) - Number(lectureGroupKey(b)) || Number(a.groupNumber) - Number(b.groupNumber))[0];

    return waiting
      ? {
          ...next,
          groupNumber: waiting.groupNumber,
          lectureGroup: waiting.lectureGroup ?? next.lectureGroup,
          maxCapacity: waiting.maxCapacity,
        }
      : next;
  }

  if (Number(next.groupNumber) !== Number(prev.groupNumber) || lectureGroupKey(next) !== lectureGroupKey(prev)) {
    const partner = others.find((o) => sameSection({ ...o, type: next.type }, next) && o.type === partnerType);

    if (partner) {
      return {
        ...next,
        maxCapacity: partner.maxCapacity,
        lectureGroup: partner.lectureGroup ?? next.lectureGroup,
      };
    }
  }

  return next;
}

/** Capacity a new tutorial/lab must take because its partner already exists, or undefined. */
function partnerCapacityFor(slot, others) {
  const partnerType = PARTNER[slot.type];
  if (!partnerType) return undefined;

  const partner = others.find((o) => o.type === partnerType && sameSection({ ...o, type: slot.type }, slot));
  return partner ? Number(partner.maxCapacity) : undefined;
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
  const navigate = useNavigate();
  const location = useLocation();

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

  const formTerm = useMemo(
    () => terms.find((t) => String(t._id) === String(form.term)),
    [terms, form.term]
  );

  // Only courses taught in the chosen term's season can be offered
  const offerableCourses = useMemo(
    () =>
      courses.filter((c) => {
        if (!formTerm) return true;
        if (!courseFitsSeason(c, formTerm.season)) return false;

        // Winter lists courses of odd semesters, Spring those of even semesters
        const groups = normalizeCurriculum(c);
        return groups.length === 0 || groups.some((g) => groupFitsSeason(g, formTerm.season));
      }),
    [courses, formTerm]
  );

  // Only the semesters that run in the chosen term's season (odd/even)
  const curriculumGroups = useMemo(
    () =>
      normalizeCurriculum(selectedCourse).filter(
        (g) => !formTerm || groupFitsSeason(g, formTerm.season)
      ),
    [selectedCourse, formTerm]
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

  // The offerings grouped by the semester their course has in the curriculum sheet (the Excel), earliest first.
  // A course listed for two majors in different semesters sits under the earliest one.
  const semesterGroups = useMemo(() => {
    const semesterOf = (offering) => {
      const course = offering.course || {};
      const listed = (course.curriculum || []).map((entry) => Number(entry.semester)).filter((n) => n >= 1);
      const fromGroups = (offering.eligibleGroups || []).map((group) => Number(group.semester)).filter((n) => n >= 1);

      return Number(course.recommendedSemester) >= 1
        ? Number(course.recommendedSemester)
        : listed.length
          ? Math.min(...listed)
          : fromGroups.length
            ? Math.min(...fromGroups)
            : 0;
    };

    const groups = new Map();

    for (const offering of visibleOfferings) {
      const semester = semesterOf(offering);
      groups.set(semester, [...(groups.get(semester) || []), offering]);
    }

    // "No semester listed" (0) goes last
    return [...groups.entries()].sort(([a], [b]) => (a || 99) - (b || 99));
  }, [visibleOfferings]);

  const publishedCount = offerings.filter((o) => o.published).length;

  /* ---------------------------- LOADING ---------------------------- */

  // Existing clashes in the selected term (see GET /course-offerings/conflicts)
  const [conflicts, setConflicts] = useState([]);

  async function loadOfferings(termId) {
    if (!termId) {
      setOfferings([]);
      setConflicts([]);
      return;
    }

    try {
      setLoadingOfferings(true);

      const result = await getCourseOfferingsByTerm(termId);
      setOfferings(Array.isArray(result) ? result : result?.offerings || []);

      // Clashes that were saved before the conflict rules (or by another route)
      getTermConflicts(termId)
        .then((data) => setConflicts(data?.conflicts || []))
        .catch(() => setConflicts([]));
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

        // Coming back from "Copy from term" opens the term that was just filled
        const wanted = location.state?.termId;
        // Otherwise open the term in progress, not whichever term the list happens to start with
        const now = Date.now();
        const inProgress = loaded.find((t) => new Date(t.termStart).getTime() <= now && now <= new Date(t.termEnd).getTime());
        const firstId = loaded.some((t) => t._id === wanted) ? wanted : (inProgress ?? loaded[0])?._id || "";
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
    // A term that has already started cannot get new offerings
    const current = terms.find((t) => String(t._id) === String(selectedTermId));
    setForm(emptyForm(termHasStarted(current) ? "" : selectedTermId));
    setWizardStep(0);
  }

  const updateSlotAt = (index, value) =>
    setForm((c) => {
      const prev = c.slots[index];
      const others = c.slots.filter((_, i) => i !== index);
      const next = withPartnerDefaults(prev, value, others);

      return {
        ...c,
        slots: c.slots.map((s, i) => {
          if (i === index) return next;

          // Changing one capacity of a tutorial/lab pair changes the other
          const isPartner =
            PARTNER[next.type] === s.type && sameSection({ ...s, type: next.type }, next);

          return isPartner && String(next.maxCapacity) !== String(prev.maxCapacity)
            ? { ...s, maxCapacity: next.maxCapacity }
            : s;
        }),
      };
    });

  function wizardNext() {
    if (wizardStep === 0) {
      if (!form.course) return push("error", "Select a course.");
      if (!form.term) return push("error", "Select an academic term.");
      if (termHasStarted(formTerm)) {
        return push("error", "That term has already started, so offerings can no longer be created for it.");
      }
    }

    if (
      wizardStep === 1 &&
      !isSpecialCourse(selectedCourse) &&
      form.eligibleGroups.length === 0
    ) {
      return push("error", "Select at least one eligible major and semester.");
    }

    setWizardStep((s) => s + 1);
  }

  async function submitWizard() {
    const keys = new Set();

    for (let i = 0; i < form.slots.length; i++) {
      const slot = form.slots[i];
      const problem = validateSlot(slot, selectedCourse);

      if (problem) return push("error", `Slot ${i + 1}: ${problem}`);

      const key = `${slot.type}-${lectureGroupKey(slot)}-${Number(slot.groupNumber)}-${slot.day}-${slot.timeSlotId}`;

      if (keys.has(key)) {
        return push("error", `Duplicate ${slot.type === "Lecture" ? `${slot.type} group ${slot.groupNumber}` : `${slot.type} ${slot.groupNumber}`} at the same day and time.`);
      }

      keys.add(key);
    }

    const hoursProblem = validateAllowance(selectedCourse, form.slots);
    if (hoursProblem) return push("error", hoursProblem);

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
    if (!isSpecialCourse(offering.course) && draft.eligibleGroups.length === 0) {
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
    const problem = validateSlot(slotDraft, managed?.course);
    if (problem) return push("error", `Slot: ${problem}`);

    const ok = await run(
      "edit-slot",
      () => updateCourseOfferingSlot(offering._id, slot._id, slotPayload(slotDraft)),
      "Failed to update slot."
    );

    if (ok) setEditingSlotId(null);
  }

  function startAddSlot(offering) {
    const base = emptySlotFor(offering.course);
    const allowance = allowanceFor(offering.course)[base.type];
    // Numbers continue across lecture groups (group 1: 1-4, group 2: 5-8 ...); a group that still has
    // room is filled first, and a new number is the next one after every group's
    const allOfType = (offering.slots || []).filter((s) => s.type === base.type);
    const ofType = allOfType.filter((s) => lectureGroupKey(s) === lectureGroupKey(base));

    // Fill a group that still has room for another weekly meeting first
    const open = [...new Set(ofType.map((s) => Number(s.groupNumber)))]
      .sort((a, b) => a - b)
      .find((g) => ofType.filter((s) => Number(s.groupNumber) === g).length < allowance.meetings);
    const next = Math.max(0, ...allOfType.map((s) => Number(s.groupNumber))) + 1;

    setNewSlot({ ...base, groupNumber: open ?? next });
    setAddingSlot(true);
    setEditingSlotId(null);
  }

  async function saveNewSlot(offering) {
    const problem = validateSlot(newSlot, managed?.course);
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

        <div className="co-header-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => navigate("/offerings/copy", { state: { termId: selectedTermId } })}
            disabled={loadingTerms || terms.length < 2}
            title="Copy the offerings of an earlier term into an upcoming term"
          >
            <Copy size={16} />
            Copy from term
          </button>

          <button
            type="button"
            className="button primary"
            onClick={openWizard}
            disabled={!selectedTermId}
          >
            <Plus size={16} />
            New offering
          </button>
        </div>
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
            className="button secondary"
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
        <div className="co-stat">
          <small>Offerings</small>
          <strong>{offerings.length}</strong>
          <i style={{ width: "100%" }} />
        </div>

        <div className="co-stat co-stat-green">
          <small>Published</small>
          <strong>{publishedCount}</strong>
          <i style={{ width: `${offerings.length ? (publishedCount / offerings.length) * 100 : 0}%` }} />
        </div>

        <div className="co-stat co-stat-orange">
          <small>Not published</small>
          <strong>{offerings.length - publishedCount}</strong>
          <i style={{ width: `${offerings.length ? ((offerings.length - publishedCount) / offerings.length) * 100 : 0}%` }} />
        </div>
      </div>

      {conflicts.length > 0 && (
        <details className="co-conflicts">
          <summary>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              {conflicts.length} {conflicts.length === 1 ? "conflict needs" : "conflicts need"} fixing. Offerings with a
              conflict can't be published until the slots are changed.
            </span>
            <ChevronDown size={16} className="co-conflicts-chevron" aria-hidden="true" />
          </summary>

          <ul>
            {conflicts.map((c, i) => (
              <li key={`${c.a.slotId}-${c.b.slotId}-${c.kind}-${i}`}>
                <span className="co-conflict-kind">{c.kind}</span>
                <span>
                  <strong>
                    {c.a.course} {c.a.type} {c.a.groupNumber}
                  </strong>{" "}
                  and{" "}
                  <strong>
                    {c.b.course} {c.b.type} {c.b.groupNumber}
                  </strong>
                  <small>
                    {c.a.day} {c.a.startTime} · {c.a.room} / {c.b.room} · {c.detail}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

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
        <div className="co-list co-semesters">
          {semesterGroups.map(([semester, items]) => (
            <details key={semester} className="dupx-group co-semester" open={Boolean(search.trim())}>
              <summary>
                <strong>{semester ? `Semester ${semester}` : "No semester listed"}</strong>
                <span>
                  {items.length} course{items.length === 1 ? "" : "s"}
                </span>
                <ChevronDown size={18} aria-hidden="true" />
              </summary>

              <div className="co-semester-rows">
          {items.map((offering) => (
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
                  className="button secondary sm"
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
                  className="button secondary sm"
                  onClick={() => openManage(offering)}
                >
                  Manage
                </button>
              </div>
            </div>
          ))}
              </div>
            </details>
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
              className="button secondary"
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
                className="button primary"
                disabled={busy === "create"}
                onClick={submitWizard}
              >
                {busy === "create" ? "Creating..." : "Create offering"}
              </button>
            ) : (
              <button type="button" className="button primary" onClick={wizardNext}>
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
                    slots: [
                      emptySlotFor(courses.find((x) => String(x._id) === e.target.value)),
                    ],
                  }))
                }
              >
                <option value="">Select a course</option>
                {offerableCourses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {getCourseCode(course)}
                    {getCourseName(course) ? ` — ${getCourseName(course)}` : ""}
                  </option>
                ))}
              </select>
              <AllowanceBanner course={selectedCourse} />
            </div>

            <div className="co-field full">
              <label>Academic term</label>
              <select
                className="co-select"
                value={form.term}
                onChange={(e) =>
                  setForm((c) => ({
                    ...c,
                    term: e.target.value,
                    course: "",
                    eligibleGroups: [],
                    instructors: [],
                  }))
                }
              >
                <option value="">Select an academic term</option>
                {terms.map((term) => (
                  <option key={term._id} value={term._id} disabled={termHasStarted(term)}>
                    {getTermLabel(term)}
                    {termHasStarted(term) ? " (already started)" : ""}
                  </option>
                ))}
              </select>
              <p className="co-hint">
                New offerings start unpublished, so you can finish setting them
                up before students can see them. Terms that have already started
                cannot get new offerings, and only courses taught in the term's
                season are listed.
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
                <AllowanceBanner course={selectedCourse} />
              </div>

              <button
                type="button"
                className="button secondary sm"
                onClick={() =>
                  setForm((c) => ({ ...c, slots: [...c.slots, emptySlotFor(selectedCourse)] }))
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

                <SlotFields
                  value={slot}
                  onChange={(v) => updateSlotAt(index, v)}
                  allowedTypes={allowedTypesFor(selectedCourse)}
                  noLectureGroup={isSpecialCourse(selectedCourse)}
                />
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
                className="button primary"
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
                    <button type="button" className="button secondary sm" onClick={() => setDraft(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button primary sm"
                      disabled={busy === "edit-offering"}
                      onClick={() => saveDetails(managed)}
                    >
                      {busy === "edit-offering" ? "Saving..." : "Save"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="button secondary sm"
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
                  className="button reject"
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
                className="button secondary sm"
                onClick={() => (addingSlot ? setAddingSlot(false) : startAddSlot(managed))}
              >
                <Plus size={14} /> {addingSlot ? "Cancel" : "Add slot"}
              </button>
            </div>

            {addingSlot && (
              <div className="co-slotcard" style={{ marginBottom: "18px" }}>
                <div className="co-slotcard-head">New slot</div>
                <AllowanceBanner course={managed.course} />
                <SlotFields
                  value={newSlot}
                  onChange={(next) => setNewSlot((prev) => withPartnerDefaults(prev, next, managed.slots || []))}
                  allowedTypes={allowedTypesFor(managed.course)}
                  lockedCapacity={partnerCapacityFor(newSlot, managed.slots || [])}
                  noLectureGroup={isSpecialCourse(managed.course)}
                />
                <div className="co-slot-edit" style={{ padding: "14px 0 0", background: "none" }}>
                  <div className="actions">
                    <button
                      type="button"
                      className="button primary sm"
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
                  <h4>
                    {group.type}s
                    {hoursKnown(allowanceFor(managed.course)) && (
                      <span className="co-hint" style={{ fontWeight: 400 }}>
                        {" "}— each group meets {allowanceFor(managed.course)[group.type].meetings} time(s) a week
                      </span>
                    )}
                  </h4>

                  {group.slots.map((slot) => {
                    const assigned = Number(slot.assignedCount || 0);
                    const editing = editingSlotId === slot._id;

                    return (
                      <div key={slot._id} className="co-slot">
                        <div className="co-slot-main">
                          <div>
                            <div className="co-slot-title">
                              {slot.type} {slot.groupNumber}
                              {slot.type !== "Lecture" && slot.lectureGroup
                                ? ` · lecture group ${slot.lectureGroup}`
                                : ""}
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

                            <SlotFields
                              value={slotDraft}
                              onChange={setSlotDraft}
                              allowedTypes={allowedTypesFor(managed.course)}
                              noLectureGroup={isSpecialCourse(managed.course)}
                            />
                            {partnerCapacityFor(slotDraft, (managed.slots || []).filter((s) => s._id !== slot._id)) !=
                              null && (
                              <p className="co-hint">
                                Changing this capacity also changes the matching{" "}
                                {slotDraft.type === "Lab" ? "tutorial" : "lab"} {slotDraft.groupNumber}.
                              </p>
                            )}

                            <div className="actions">
                              <button
                                type="button"
                                className="button primary sm"
                                disabled={busy === "edit-slot"}
                                onClick={() => saveSlot(managed, slot)}
                              >
                                {busy === "edit-slot" ? "Saving..." : "Save slot"}
                              </button>

                              <button
                                type="button"
                                className="button secondary sm"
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
