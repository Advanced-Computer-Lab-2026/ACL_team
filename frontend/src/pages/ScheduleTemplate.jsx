import { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import { useConfirm } from "../components/feedbackContext.js";

import {
  getScheduleTemplates,
  createScheduleTemplate,
  updateScheduleTemplate,
  deleteScheduleTemplate,
} from "../services/scheduleTemplateService.js";

import { academicTermLabel, getAcademicTerms } from "../services/academicTermService.js";
import {
  getCourseOfferingsByTerm,
  createOverflowGroup,
} from "../services/courseOfferingService.js";
import { getTemplateReadiness } from "../services/scheduleTemplateService.js";
import Pager, { usePaged } from "../components/Pager.jsx";

// Helper to identify special courses in the frontend
function isSpecialCourse(course) {
  if (!course || !course.code) return false;
  const specialPrefixes = ["DE", "AS", "SM", "CPS", "RPW"];
  return specialPrefixes.some((prefix) => course.code.startsWith(prefix));
}

const SLOT_TYPES = ["Lecture", "Tutorial", "Lab"];

// Must match backend/models/Slot.js's DEFAULT_CAPACITY
const DEFAULT_CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 25 };

const TYPE_SHORT = { Lecture: "Lecture", Tutorial: "Tutorial", Lab: "Lab" };

/** The template's real contents: each course with its chosen lecture/tutorial/lab groups. */
function summarizeTemplate(template) {
  const byCourse = new Map();

  for (const slot of template.slots || []) {
    const course = slot?.course;
    const key = String(course?._id ?? course ?? slot?._id);

    if (!byCourse.has(key)) {
      byCourse.set(key, { code: course?.code || "Unknown course", name: course?.name || "", slots: [] });
    }

    byCourse.get(key).slots.push(slot);
  }

  return [...byCourse.values()].sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

const OFFICIAL_PERIODS = [
  ["08:15", "09:45"],
  ["10:00", "11:30"],
  ["11:45", "13:15"],
  ["13:45", "15:15"],
  ["15:45", "17:15"],
];

// The lecture group a slot belongs to: a lecture's own group number, or the
// lecture group stored on a tutorial / lab (null for older slots without one)
const lectureGroupOfSlot = (slot) =>
  slot.type === "Lecture" ? Number(slot.groupNumber) : slot.lectureGroup == null ? null : Number(slot.lectureGroup);

/**
 * Why a slot cannot join the template next to the ones already chosen, or "".
 * A template is never a mix of two tutorials (or two labs) of one course, and
 * a course's lecture, tutorial and lab must come from the same lecture group.
 */
function mixReason(candidate, chosen) {
  for (const other of chosen) {
    if (String(other.slot._id) === String(candidate.slot._id)) continue;

    // Every tutorial in a template has the same tutorial number (and every lab
    // the same lab number), across all of its courses
    // Tutorials and labs share one number: tutorial 2 goes with lab 2
    if (
      candidate.type !== "Lecture" &&
      other.type !== "Lecture" &&
      Number(other.slot.groupNumber) !== Number(candidate.slot.groupNumber)
    ) {
      return other.type === candidate.type
        ? `${candidate.type} ${other.slot.groupNumber} is already in this template, so ${candidate.type.toLowerCase()} ${candidate.slot.groupNumber} cannot be added. A template cannot mix two ${candidate.type.toLowerCase()} numbers.`
        : `${other.type} ${other.slot.groupNumber} is already in this template, so ${candidate.type.toLowerCase()} ${candidate.slot.groupNumber} cannot be added. A template uses the same number for its tutorials and labs (tutorial 2 goes with lab 2).`;
    }

    // A course's lecture, tutorial and lab come from one lecture group
    if (String(other.offeringId) !== String(candidate.offeringId)) continue;

    const a = lectureGroupOfSlot(candidate.slot);
    const b = lectureGroupOfSlot(other.slot);

    if (a != null && b != null && a !== b) {
      return `This course already uses lecture group ${b}, so lecture group ${a} cannot be mixed in.`;
    }
  }

  return "";
}

const PERIOD_NAMES =["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"];
const TYPE_LABEL = { Lecture: "Lecture", Tutorial: "Tut", Lab: "Lab" };
const TYPE_CODE = { Lecture: "L", Tutorial: "T", Lab: "P" };

/**
 * A saved template shown like the GUC student timetable: one row per day, one
 * column per period, every slot of the group in its cell, free periods marked
 * "Free" and days without any slot shown as a day off.
 */
function TemplateTimetable({ template }) {
  const slots = template.slots || [];

  const periods = new Map(OFFICIAL_PERIODS.map(([a, b]) => [`${a}-${b}`, [a, b]]));
  for (const s of slots) periods.set(`${s.startTime}-${s.endTime}`, [s.startTime, s.endTime]);
  const columns = [...periods.values()].sort((x, y) => x[0].localeCompare(y[0]));

  const at = (day, start, end) =>
    slots.filter((s) => s.day === day && s.startTime === start && s.endTime === end);

  const code = (s) =>
    `${template.semester}${template.major} ${TYPE_CODE[s.type] || "?"}${String(s.groupNumber).padStart(3, "0")}`;

  return (
    <div className="tt-wrap">
      <div className="tt-title">
        SCHEDULING: {template.major} SEMESTER {template.semester} · GROUP {template.groupNumber}
      </div>
      <div className="wk-scroll">
        <table className="tt-table">
          <thead>
            <tr>
              <th />
              {columns.map(([start, end], i) => (
                <th key={start + end}>
                  {PERIOD_NAMES[i] || `Period ${i + 1}`} Period
                  <br />
                  <span className="template-muted">{start}–{end}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day) => {
              const dayOff = !slots.some((s) => s.day === day);

              return (
                <tr key={day}>
                  <th>{day}</th>
                  {dayOff ? (
                    <td colSpan={columns.length} className="tt-off">Free</td>
                  ) : (
                    columns.map(([start, end]) => {
                      const here = at(day, start, end);

                      return (
                        <td key={start + end}>
                          {here.length === 0 ? (
                            <div className="tt-free">Free</div>
                          ) : (
                            here.map((s) => (
                              <div key={s._id} className="tt-entry">
                                <span>{code(s)}</span>
                                <span>{s.room}</span>
                                <span>
                                  {s.course?.code || ""}
                                  <br />
                                  {TYPE_LABEL[s.type] || s.type}
                                </span>
                              </div>
                            ))
                          )}
                        </td>
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The template builder as a weekly timetable: days across, periods down.
 * Every cell lists all slots of the published offerings that meet at that day
 * and time (for example both tutorials of one lecture group). Click one to add
 * it to the template, click it again to remove it.
 */
function WeeklyGrid({ requirements, picks, onPick }) {
  const infoById = new Map();

  for (const r of requirements) {
    for (const type of SLOT_TYPES) {
      for (const slot of r.slots[type]) {
        infoById.set(String(slot._id), { slot, type, course: r.course, offeringId: r.offering._id });
      }
    }
  }

  const chosen = new Set(Object.values(picks).flat().filter(Boolean).map(String));
  const chosenInfos = [...infoById.values()].filter((i) => chosen.has(String(i.slot._id)));

  // The five official periods, plus any other time a slot actually uses
  const periods = new Map(OFFICIAL_PERIODS.map(([a, b]) => [`${a}-${b}`, [a, b]]));
  for (const { slot } of infoById.values()) {
    periods.set(`${slot.startTime}-${slot.endTime}`, [slot.startTime, slot.endTime]);
  }
  const rows = [...periods.values()].sort((x, y) => x[0].localeCompare(y[0]));

  const optionsFor = (day, start, end) =>
    [...infoById.values()].filter(
      (i) => i.slot.day === day && i.slot.startTime === start && i.slot.endTime === end
    );

  return (
    <div>
      <div className="wk-checklist">
        {requirements.map((r) =>
          SLOT_TYPES.filter((t) => r.required[t] > 0).map((t) => {
            const have = (picks[`${r.offering._id}|${t}`] || []).filter(Boolean).length;
            const done = have >= r.required[t];

            return (
              <span key={`${r.offering._id}-${t}`} className={`wk-chip${done ? " done" : ""}`}>
                {r.course.code} {t.toLowerCase()} {have}/{r.required[t]}
              </span>
            );
          })
        )}
      </div>

      <div className="wk-scroll">
        <table className="wk-table">
          <thead>
            <tr>
              <th>Time</th>
              {DAYS.map((d) => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([start, end]) => (
              <tr key={start + end}>
                <th>
                  {start}
                  <br />
                  {end}
                </th>
                {DAYS.map((day) => {
                  const options = optionsFor(day, start, end);
                  const current = options.find((o) => chosen.has(String(o.slot._id)));

                  return (
                    <td key={day} className={current ? "wk-filled" : ""}>
                      {options.length === 0 ? (
                        <span className="template-muted">—</span>
                      ) : (
                        <div className="wk-options">
                          {options.map((info) => {
                            const { slot, type, course } = info;
                            const id = String(slot._id);
                            const full = Number(slot.remainingCapacity) <= 0;
                            const isChosen = chosen.has(id);
                            const blocked = isChosen ? "" : mixReason(info, chosenInfos);

                            return (
                              <button
                                key={id}
                                type="button"
                                className={`wk-option${isChosen ? " chosen" : ""}`}
                                disabled={(full || Boolean(blocked)) && !isChosen}
                                title={
                                  blocked ||
                                  (isChosen ? "Click to remove from the template" : "Click to add to the template")
                                }
                                onClick={() => (isChosen ? onPick(id, "") : onPick("", id))}
                              >
                                <b>{course.code}</b> · {type} {slot.groupNumber}
                                <br />
                                {slot.room} · {full ? "FULL" : `${slot.remainingCapacity} of ${slot.maxCapacity} seats free`}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ScheduleTemplate() {
  const confirm = useConfirm();
  const [terms, setTerms] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [templates, setTemplates] = useState([]);
  // A page at a time. The page is kept when a template is edited or the list is refreshed.
  const paged = usePaged(templates, 10, "");

  const [loading, setLoading] = useState(false);
  const [loadingOfferings, setLoadingOfferings] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selectedTerm, setSelectedTerm] = useState("");
  const [selectedMajor, setSelectedMajor] = useState("");
  const [selectedSemester, setSelectedSemester] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("");

  // The lecture group whose slots are offered. Blank means "same as the study
  // group"; type another number to build a second template for the same lecture group.
  const [lectureGroupFilter, setLectureGroupFilter] = useState("");
  const activeLectureGroup = String(lectureGroupFilter || selectedGroup || "").trim();

  // One dropdown per weekly slot a course needs: "offeringId|Type" -> [slotId or ""]
  const [picks, setPicks] = useState({});
  const [pendingSlotIds, setPendingSlotIds] = useState(null); // preselect when editing
  const selectedSlots = useMemo(() => Object.values(picks).flat().filter(Boolean), [picks]);
  const [editingTemplate, setEditingTemplate] = useState(null);
  // The page shows one job at a time: building a template or browsing the saved ones
  const [view, setView] = useState("existing");
  const [published, setPublished] = useState(false);

  // "offeringId|Type:index" of the dropdown currently creating an overflow group
  const [creatingKey, setCreatingKey] = useState("");

  // "grid" = weekly timetable with a dropdown per cell, "course" = one dropdown per required slot
  const [viewMode, setViewMode] = useState("grid");

  // Template whose weekly timetable is open under the "Existing Templates" table
  const [viewingTemplateId, setViewingTemplateId] = useState("");

  // Template currently being deleted (disables its Delete button)
  const [deletingId, setDeletingId] = useState("");

  // Which courses of this major and semester still lack an offering or slots
  const [readiness, setReadiness] = useState(null);

  const slotKey = selectedSlots.join(",");

  useEffect(() => {
    if (!selectedTerm || !selectedMajor || !selectedSemester) {
      setReadiness(null);
      return undefined;
    }

    let cancelled = false;

    getTemplateReadiness({
      term: selectedTerm,
      major: selectedMajor,
      semester: selectedSemester,
      slots: slotKey ? slotKey.split(",") : [],
    })
      .then((data) => {
        if (!cancelled) setReadiness(data);
      })
      .catch(() => {
        if (!cancelled) setReadiness(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedTerm, selectedMajor, selectedSemester, slotKey]);

  // =====================================================
  // Load academic terms
  // =====================================================

  useEffect(() => {
    loadTerms();
    loadTemplates();
  }, []);

  async function loadTerms() {
    try {
      const data = await getAcademicTerms();

      setTerms(Array.isArray(data) ? data : data.terms || []);
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.message ||
          "Failed to load academic terms"
      );
    }
  }

  // =====================================================
  // Load existing templates
  // =====================================================

  async function loadTemplates() {
    try {
      const data = await getScheduleTemplates();

      setTemplates(data.templates || []);
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          "Failed to load schedule templates"
      );
    }
  }

  // =====================================================
  // Load course offerings when term changes
  // =====================================================

  useEffect(() => {
    if (!selectedTerm) {
      setOfferings([]);
      return;
    }

    loadOfferings(selectedTerm);
  }, [selectedTerm]);

  async function loadOfferings(termId) {
    try {
      setLoadingOfferings(true);
      setError("");

      const data = await getCourseOfferingsByTerm(termId);

      const list = Array.isArray(data)
        ? data
        : data.offerings || data.courseOfferings || [];

      // Only published offerings can be used
      setOfferings(
        list.filter((offering) => offering.published === true)
      );
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          "Failed to load course offerings"
      );

      setOfferings([]);
    } finally {
      setLoadingOfferings(false);
    }
  }

  // =====================================================
  // Get slots from eligible offerings
  // =====================================================

   const requirements = useMemo(() => {
    if (!selectedMajor || !selectedSemester) return [];
    const semester = Number(selectedSemester);

    return offerings
      .filter((o) =>
        o.eligibleGroups?.some((g) => {
          const majorMatch = g.major === selectedMajor || selectedMajor === "Both";
          const semesterMatch = Number(g.semester) === semester;
          return majorMatch && semesterMatch;
        })
      )
      .map((offering) => {
        const course = offering.course || {};

        // Calculate requirements based on actual hours
        const required = {
          Lecture: Math.ceil(Number(course.lectureHours || 0) / 2),
          Tutorial: Math.ceil(Number(course.tutorialHours || 0) / 2),
          Lab: Math.ceil(Number(course.labHours || 0) / 2),
        };

        // Special courses (DE, AS, SM, CPS, RPW) only have tutorials
        if (isSpecialCourse(course)) {
          required.Lecture = 0;
          required.Lab = 0;
        }

        const slots = Object.fromEntries(
          SLOT_TYPES.map((t) => [
            t,
            (offering.slots || []).filter(
              (s) =>
                s.type === t &&
                // Only the chosen study group's slots are offered: its
                // lectures, and the tutorials and labs that belong to it
                // (older slots without a lecture group stay visible). With no
                // group typed yet nothing is filtered out.
                (!activeLectureGroup ||
                  (t === "Lecture"
                    ? String(s.groupNumber) === activeLectureGroup
                    : s.lectureGroup == null || String(s.lectureGroup) === activeLectureGroup))
            ),
          ])
        );
        return { offering, course, required, slots };
      })
      .filter((r) => SLOT_TYPES.some((t) => r.required[t] > 0))
      .sort((a, b) => String(a.course.code).localeCompare(String(b.course.code)));
  }, [offerings, selectedMajor, selectedSemester, activeLectureGroup]);

  // The only lecture group a NEW template can be built for: the next available one. A group is "done"
  // once it has a template for every tutorial its offerings provide, so a group that still lacks some
  // tutorial templates stays the next available group until they are all built.
  const groupOptions = useMemo(() => {
    if (!selectedTerm || !selectedMajor || !selectedSemester) return { ready: false, done: [], next: null };

    const semester = Number(selectedSemester);
    const built = new Map(); // lecture group -> tutorial numbers that already have a template

    for (const t of templates) {
      if (
        String(t.term?._id || t.term || "") !== String(selectedTerm) ||
        t.major !== selectedMajor ||
        Number(t.semester) !== semester
      ) {
        continue;
      }

      const group = Number(t.groupNumber);
      if (!built.has(group)) built.set(group, new Set());
      if (t.tutorialNumber != null) built.get(group).add(Number(t.tutorialNumber));
    }

    const offered = new Map(); // lecture group -> tutorial numbers its offerings provide

    for (const o of offerings) {
      if (!o.eligibleGroups?.some((g) => g.major === selectedMajor && Number(g.semester) === semester)) continue;

      for (const slot of o.slots || []) {
        const group = Number(slot.type === "Lecture" ? slot.groupNumber : slot.lectureGroup);
        if (!Number.isFinite(group)) continue;
        if (!offered.has(group)) offered.set(group, new Set());
        if (slot.type !== "Lecture") offered.get(group).add(Number(slot.groupNumber));
      }
    }

    const isDone = (group) =>
      built.has(group) && [...(offered.get(group) ?? [])].every((n) => built.get(group).has(n));
    const everyGroup = [...new Set([...built.keys(), ...offered.keys()])].sort((a, b) => a - b);
    const next = everyGroup.find((g) => !isDone(g)) ?? Math.max(0, ...everyGroup) + 1;

    return { ready: true, done: everyGroup.filter(isDone), next };
  }, [templates, offerings, selectedTerm, selectedMajor, selectedSemester]);

  // Building a new template is locked to the next available group; editing keeps the template's own group
  useEffect(() => {
    if (view !== "create" || editingTemplate || !groupOptions.ready) return;

    if (String(selectedGroup) !== String(groupOptions.next)) setSelectedGroup(String(groupOptions.next));
  }, [view, editingTemplate, groupOptions, selectedGroup]);

  const totalRequired = requirements.reduce(
    (n, r) => n + SLOT_TYPES.reduce((m, t) => m + r.required[t], 0),
    0
  );

  // Rebuild the dropdowns whenever the course list changes
  useEffect(() => {
    const chosen = new Set((pendingSlotIds || []).map(String));
    const next = {};

    for (const r of requirements) {
      for (const type of SLOT_TYPES) {
        const need = r.required[type];
        if (!need) continue;
        const preset = r.slots[type].filter((s) => chosen.has(String(s._id))).map((s) => s._id);
        next[`${r.offering._id}|${type}`] = Array.from({ length: need }, (_, i) => preset[i] || "");
      }
    }

    setPicks(next);
    if (requirements.length > 0) setPendingSlotIds(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requirements]);

  function setPick(key, index, slotId) {
    setPicks((cur) => ({ ...cur, [key]: cur[key].map((v, i) => (i === index ? slotId : v)) }));
  }

  // A cell of the weekly grid changed: clear the slot it held, then place the new one
  // in the first empty dropdown of the same course and type.
  function handleGridPick(currentId, newId) {
    const infoOf = (id) => {
      for (const r of requirements) {
        for (const type of SLOT_TYPES) {
          const slot = r.slots[type].find((s) => String(s._id) === String(id));
          if (slot) {
            return { key: `${r.offering._id}|${type}`, type, course: r.course, need: r.required[type], slot, offeringId: r.offering._id };
          }
        }
      }
      return null;
    };

    const next = { ...picks };

    if (currentId) {
      const info = infoOf(currentId);
      if (info) {
        next[info.key] = (next[info.key] || []).map((v) => (String(v) === String(currentId) ? "" : v));
      }
    }

    if (newId) {
      const info = infoOf(newId);

      // A template is never a mix of two tutorials (or labs, or lecture groups)
      const stillChosen = Object.values(next)
        .flat()
        .filter(Boolean)
        .map(infoOf)
        .filter(Boolean);
      const mixed = info ? mixReason(info, stillChosen) : "";

      if (mixed) {
        setError(mixed);
        return;
      }

      const list = [...(info ? next[info.key] || [] : [])];
      const free = list.findIndex((v) => !v);

      if (!info || free === -1) {
        setError(
          `${info?.course?.code || "This course"} already has all ${info?.need ?? ""} ${info?.type?.toLowerCase() ?? ""} slot(s) chosen. Set one of its cells to "free" first.`
        );
        return;
      }

      list[free] = newId;
      next[info.key] = list;
    }

    setError("");
    setPicks(next);
  }

  // A real slot was chosen in one of the per-course dropdowns.
  // The special "__create__" value means: this type is completely full for
  // this offering, so create a brand-new group instead of picking one.
  function handleSelectChange(key, index, rawValue, offering, type) {
    if (rawValue === "__create__") {
      handleCreateGroup(offering, type, key, index);
      return;
    }

    // Same rule as the weekly grid: no mixing two tutorials / labs / lecture groups
    if (rawValue) {
      const r = requirements.find((x) => `${x.offering._id}` === String(offering._id));
      const slot = r?.slots[type].find((s) => String(s._id) === String(rawValue));
      const others = Object.entries(picks)
        .flatMap(([k, ids]) => ids.map((id) => ({ k, id })))
        .filter((x) => x.id && !(x.k === key && picks[key].indexOf(x.id) === index))
        .map((x) => {
          const [offId, t] = x.k.split("|");
          const rr = requirements.find((q) => `${q.offering._id}` === offId);
          const s = rr?.slots[t].find((z) => String(z._id) === String(x.id));
          return s ? { slot: s, type: t, offeringId: offId } : null;
        })
        .filter(Boolean);
      const mixed = slot ? mixReason({ slot, type, offeringId: offering._id }, others) : "";

      if (mixed) {
        setError(mixed);
        return;
      }
    }

    setPick(key, index, rawValue);
  }

  // Creates a new Lecture/Tutorial/Lab group for this offering once every
  // existing group of that type has 0 remaining seats, then selects it.
  // The new group copies day/time/room from an existing group of the same
  // type (giving the room a "(group N)" suffix so it never clashes) and
  // uses the standard default capacity (Lecture 120, Tutorial/Lab 25).
  async function handleCreateGroup(offering, type, key, index) {
    const creatingId = `${key}:${index}`;

    try {
      setError("");
      setCreatingKey(creatingId);

      const existingOfType = (offering.slots || []).filter((s) => s.type === type);
      const base = existingOfType[0];

      if (!base) {
        setError(
          `No existing ${type.toLowerCase()} group exists yet for ${
            offering.course?.code || "this course"
          } to copy the day, time and room from. Add one first in Course Offerings.`
        );
        return;
      }

      // The server copies a full slot into the next group number (day, time,
      // capacity, lecture group, room with a "(group N)" suffix). Coordinators
      // are allowed to do this; the add-slot route is administrator-only.
      const fullSlot = existingOfType.find((s) => Number(s.remainingCapacity) <= 0) ?? base;

      // Tutorials and labs are numbered inside their lecture group
      const sameGroup = (s) =>
        type === "Lecture" || String(s.lectureGroup ?? "") === String(fullSlot.lectureGroup ?? "");
      const nextGroupNumber =
        Math.max(0, ...existingOfType.filter(sameGroup).map((s) => Number(s.groupNumber) || 0)) + 1;
      const result = await createOverflowGroup(offering._id, fullSlot._id);
      const newSlotId = result?.slot?._id;

      // Keep every slot already chosen elsewhere selected, and add the new one
      setPendingSlotIds([...selectedSlots, newSlotId].filter(Boolean));

      await loadOfferings(selectedTerm);

      setSuccess(`New ${type.toLowerCase()} group ${nextGroupNumber} created and selected.`);
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          `Failed to create a new ${type.toLowerCase()} group.`
      );
    } finally {
      setCreatingKey("");
    }
  }

  // Returns a message, or "" when the selection can be saved
  function validateSelection() {
    if (requirements.length === 0) return "No published course groups are available for this selection.";
    if (selectedSlots.length !== totalRequired) {
      return `Select all ${totalRequired} weekly slots (${selectedSlots.length} chosen).`;
    }

    const byId = new Map(
      requirements.flatMap((r) => SLOT_TYPES.flatMap((t) => r.slots[t])).map((s) => [String(s._id), s])
    );
    const chosen = selectedSlots.map((id) => byId.get(String(id))).filter(Boolean);

    const full = chosen.find((s) => Number(s.remainingCapacity) <= 0);
    if (full) return `${full.type} group ${full.groupNumber} has reached its maximum capacity. Choose another group.`;

    for (let i = 0; i < chosen.length; i++) {
      for (let j = i + 1; j < chosen.length; j++) {
        const a = chosen[i];
        const b = chosen[j];
        if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) {
          return `Time clash on ${a.day}: ${a.startTime}-${a.endTime} overlaps ${b.startTime}-${b.endTime}.`;
        }
      }
    }
    return "";
  }

  // =====================================================
  // Reset form
  // =====================================================

  function resetForm() {
    setLectureGroupFilter("");
    setSelectedTerm("");
    setSelectedMajor("");
    setSelectedSemester("");
    setSelectedGroup("");
    setPicks({});
    setPublished(false);
    setEditingTemplate(null);
    setPendingSlotIds(null);
  }

  // =====================================================
  // Create template
  // =====================================================

  async function handleCreate() {
    try {
      setError("");
      setSuccess("");

      if (!selectedTerm) {
        setError("Please select an academic term.");
        return;
      }

      if (!selectedMajor) {
        setError("Please select a major.");
        return;
      }

      if (!selectedSemester) {
        setError("Please select a semester.");
        return;
      }

      if (!selectedGroup) {
        setError("Please select a study group.");
        return;
      }

            const selectionProblem = validateSelection();
      if (selectionProblem) {
        setError(selectionProblem);
        return;
      }

      setLoading(true);

      await createScheduleTemplate({
        term: selectedTerm,
        major: selectedMajor,
        semester: Number(selectedSemester),
        groupNumber: Number(selectedGroup),
        slots: selectedSlots,
        published,
      });

      setSuccess(
        "Standard schedule template created successfully."
      );

      resetForm();

      await loadTemplates();
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          "Failed to create schedule template"
      );
    } finally {
      setLoading(false);
    }
  }

  // =====================================================
  // Start editing
  // =====================================================

  function startEditing(template) {
    setView("create");
    setEditingTemplate(template);

    setSelectedTerm(
      template.term?._id || template.term || ""
    );

    setSelectedMajor(template.major);
    setSelectedSemester(String(template.semester));
    setSelectedGroup(String(template.groupNumber));

    // A template built for another lecture group than its own number keeps its slots visible
    const lectureSlot = (template.slots || []).find((slot) => slot.type === "Lecture");
    setLectureGroupFilter(
      lectureSlot && Number(lectureSlot.groupNumber) !== Number(template.groupNumber)
        ? String(lectureSlot.groupNumber)
        : ""
    );

    setPendingSlotIds((template.slots || []).map((slot) => slot._id));

    setPublished(Boolean(template.published));

    setError("");
    setSuccess("");

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // =====================================================
  // Update template
  // =====================================================

  async function handleUpdate() {
    try {
      setError("");
      setSuccess("");

      if (!editingTemplate) {
        return;
      }

      const selectionProblem = validateSelection();
      if (selectionProblem) {
        setError(selectionProblem);
        return;
      }

      setLoading(true);

      await updateScheduleTemplate({
        term: selectedTerm,
        major: selectedMajor,
        semester: Number(selectedSemester),
        groupNumber: Number(selectedGroup),
        // A lecture group can have one template per tutorial number: say which one this is
        tutorialNumber: editingTemplate?.tutorialNumber ?? null,
        slots: selectedSlots,
        published,
      });

      setSuccess(
        "Standard schedule template updated successfully."
      );

      resetForm();

      await loadTemplates();
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          "Failed to update schedule template"
      );
    } finally {
      setLoading(false);
    }
  }

  // =====================================================
  // Delete template
  // =====================================================

  async function handleDelete(template) {
    const label = `${template.major} semester ${template.semester}, group ${template.groupNumber}`;

    const confirmed = await confirm({
      title: "Delete this template?",
      message: `The schedule template for ${label} will be removed. This cannot be undone.`,
      confirmLabel: "Delete template",
      tone: "danger",
    });

    if (!confirmed) {
      return;
    }

    try {
      setError("");
      setSuccess("");
      setDeletingId(template._id);

      await deleteScheduleTemplate(template._id);

      // If this template was open in the form or the timetable view, close it
      if (editingTemplate?._id === template._id) resetForm();
      if (viewingTemplateId === template._id) setViewingTemplateId("");

      setSuccess(`Schedule template for ${label} deleted successfully.`);

      await loadTemplates();
    } catch (err) {
      console.error(err);

      setError(
        err.response?.data?.message ||
          "Failed to delete schedule template"
      );
    } finally {
      setDeletingId("");

      // The success / error message is at the top of the page
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // =====================================================
  // Group slots by course
  // =====================================================



  return (
    <div className="schedule-template-page">

      {/* =================================================
          HEADER
      ================================================= */}

      <div className="schedule-template-header">
        <div>
          <h1>Schedule Templates</h1>

          <p>
            Create and update standard schedules for
            normal students by major, semester and
            study group.
          </p>
        </div>
      </div>

      {/* =================================================
          MESSAGES
      ================================================= */}

      {error && (
        <div className="schedule-template-alert error">
          {error}
        </div>
      )}

      {success && (
        <div className="schedule-template-alert success">
          {success}
        </div>
      )}

      <div className="template-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={view === "existing"}
          className={view === "existing" ? "active" : ""}
          onClick={() => setView("existing")}
        >
          Existing templates <span>{templates.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={view === "create"}
          className={view === "create" ? "active" : ""}
          onClick={() => setView("create")}
        >
          {editingTemplate ? "Editing template" : "Create template"}
        </button>
      </div>

      {/* =================================================
          FORM
      ================================================= */}

      {view === "create" && (
      <div className="schedule-template-card">

        <div className="schedule-template-card-header">
          <div>
            <h2>
              {editingTemplate
                ? "Update Schedule Template"
                : "Create Schedule Template"}
            </h2>

            <p>
              Choose the target student group and
              select the course groups that belong
              to the standard timetable.
            </p>
          </div>

          {editingTemplate && (
            <button
              type="button"
              className="secondary-button"
              onClick={resetForm}
            >
              Cancel Edit
            </button>
          )}
        </div>

        {/* =================================================
            BASIC INFORMATION
        ================================================= */}

        <div className="template-form-grid">

          {/* TERM */}

          <div className="template-field">
            <label>Academic Term</label>

            <select
  value={selectedTerm}
  onChange={(e) => {
    setSelectedTerm(e.target.value);
    setPicks({});
  }}
>
  <option value="">
    Select academic term
  </option>

  {terms.map((term) => {
    // A term whose teaching period is already over can never be
    // used: assignStandardGroupService only ever assigns
    // students to the current term, so a new template for an
    // ended term would be dead data. Existing templates for an
    // ended term (opened via "Edit") still display and can
    // still be updated or unpublished; this only blocks picking
    // one from the dropdown going forward.
    const ended = term.termEnd && new Date(term.termEnd) < new Date();

    return (
      <option
        key={term._id}
        value={term._id}
        disabled={ended}
      >
        {academicTermLabel(term)}{ended ? " (ended)" : ""}
      </option>
    );
  })}
</select>
          </div>

          {/* MAJOR */}

          <div className="template-field">
            <label>Major</label>

            <select
              value={selectedMajor}
              onChange={(e) => {
                setSelectedMajor(e.target.value);
                setPicks({});
              }}
            >
              <option value="">
                Select major
              </option>

              <option value="CS">
                Computer Science (CS)
              </option>

              <option value="DMET">
                Digital Media Engineering &
                Technology (DMET)
              </option>

              <option value="Both">
                Both (CS & DMET)
              </option>
            </select>
          </div>

          {/* SEMESTER */}

          <div className="template-field">
            <label>Semester</label>

            <select
              value={selectedSemester}
              onChange={(e) => {
                setSelectedSemester(e.target.value);
                setPicks({});
              }}
            >
              <option value="">
                Select semester
              </option>

              {Array.from(
                { length: 10 },
                (_, index) => index + 1
              ).map((semester) => (
                <option
                  key={semester}
                  value={semester}
                >
                  Semester {semester}
                </option>
              ))}
            </select>
          </div>

          {/* LECTURE GROUP = STUDY GROUP (one field) */}

          <div className="template-field">
            <label>Lecture group (study group)</label>

            <select
              value={selectedGroup}
              disabled={!groupOptions.ready}
              onChange={(e) => setSelectedGroup(e.target.value)}
            >
              {!groupOptions.ready && <option value="">Choose term, major and semester first</option>}
              {groupOptions.ready && editingTemplate && (
                <option value={selectedGroup}>Group {selectedGroup} (this template's group)</option>
              )}
              {groupOptions.ready && !editingTemplate && (
                <option value={groupOptions.next}>Group {groupOptions.next} (next available)</option>
              )}
            </select>
            <span className="template-muted">
              A new template can only be built for the next available group. Groups that already have their
              templates are not offered; a group stays available until a template exists for each of its tutorials.
            </span>
          </div>

        </div>

        {/* =================================================
            PUBLISHED
        ================================================= */}

        <div className="template-publish-option">

          <label className="checkbox-label">

            <input
              type="checkbox"
              checked={published}
              onChange={(e) =>
                setPublished(e.target.checked)
              }
            />

            <span>
              Publish this standard schedule template
            </span>

          </label>

          <p>
            Published templates can be used as standard
            schedules for the selected student group.
          </p>

        </div>

        {/* =================================================
            AVAILABLE SLOTS
        ================================================= */}

        <div className="template-slots-section">

          <div className="template-section-header">
            <div>
              <h3>Course Groups</h3>

              <p>
                Select the lecture, tutorial and lab
                groups that should belong to this
                standard schedule.
              </p>
            </div>

            <span className="slot-count">
              {selectedSlots.length} / {totalRequired} selected
            </span>
          </div>

          {!selectedTerm ||
          !selectedMajor ||
          !selectedSemester ? (
            <div className="template-empty">
              Select a term, major and semester to
              see available course groups.
            </div>
          ) : loadingOfferings ? (
            <div className="template-empty">
              Loading course groups...
            </div>
          ) : requirements.length === 0 ? (
            <div className="template-empty">
              No published eligible course groups
              are available for this selection.
            </div>
          ) : (
            <>
            {readiness && (
              <div className={`rd-panel${readiness.complete ? " ok" : ""}`}>
                <div className="rd-title">
                  {readiness.complete
                    ? `Every ${selectedMajor} semester ${selectedSemester} course is covered. This template can be published.`
                    : `Not complete yet: ${readiness.courses.filter((c) => !c.complete).length} of ${readiness.courses.length} course(s) still need something. You can save a draft, but publishing needs all of them.`}
                </div>
                <ul className="rd-list">
                  {readiness.courses.map((c) => (
                    <li key={c.courseId} className={c.complete ? "done" : ""}>
                      <b>{c.code}</b> {c.name}
                      {" — "}
                      {c.complete
                        ? "complete"
                        : c.hasOffering
                        ? `missing ${c.missing.join(", ")}`
                        : `${c.missing.join(", ")}. Ask the administrator to fix it in Course Offerings.`}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="wk-toggle">
              <button
                type="button"
                className={viewMode === "grid" ? "primary-button" : "secondary-button"}
                onClick={() => setViewMode("grid")}
              >
                Weekly timetable
              </button>
              <button
                type="button"
                className={viewMode === "course" ? "primary-button" : "secondary-button"}
                onClick={() => setViewMode("course")}
              >
                By course
              </button>
            </div>

            {viewMode === "grid" && (
              <WeeklyGrid requirements={requirements} picks={picks} onPick={handleGridPick} />
            )}

            {viewMode === "course" && (
            <div className="template-slot-list">
  {requirements.map(({ offering, course, required, slots }) => (
    <div key={offering._id} className="template-course">
      <div className="template-course-header">
        <div>
          <strong>{course.code || "Course"}</strong>
          <span>{course.name || ""}</span>
        </div>
      </div>

      <div className="template-pick-grid">
        {SLOT_TYPES.map((type) => {
          const need = required[type];
          if (!need) return null;
          const key = `${offering._id}|${type}`;
          const values = picks[key] || [];
          const open = slots[type].filter((s) => Number(s.remainingCapacity) > 0).length;
          const hasOpenSlot = open > 0;

          return values.map((value, i) => {
            const others = values.filter((_, n) => n !== i);
            const creatingThis = creatingKey === `${key}:${i}`;

            return (
              <div key={`${key}-${i}`} className="template-field">
                <label>{type} {i + 1} of {need}</label>
                <select
                  value={value}
                  disabled={creatingThis}
                  onChange={(e) => handleSelectChange(key, i, e.target.value, offering, type)}
                >
                  <option value="">Choose a {type.toLowerCase()}…</option>
                  {slots[type]
                    .filter((s) => !others.includes(s._id))
                    .map((s) => {
                      const full = Number(s.remainingCapacity) <= 0;
                      return (
                        <option key={s._id} value={s._id} disabled={full && s._id !== value}>
                          {`${type === "Lecture" ? "Group" : type} ${s.groupNumber} · ${s.day.slice(0, 3)} ${s.startTime}-${s.endTime} · ${s.room} · ${full ? "FULL" : `${s.remainingCapacity}/${s.maxCapacity} seats left`}`}
                        </option>
                      );
                    })}
                  {!hasOpenSlot && (
                    <option value="__create__">
                      {creatingThis
                        ? "Creating new group..."
                        : `+ Create new ${type.toLowerCase()} group (all full)`}
                    </option>
                  )}
                </select>
                {open < need && i === 0 && (
                  <span className="template-warn">
                    {slots[type].length === 0
                      ? `No ${type.toLowerCase()} exists for this course yet. Add one in Course Offerings.`
                      : `Only ${open} ${type.toLowerCase()} group(s) have free seats; ${need} needed.`}
                  </span>
                )}
              </div>
            );
          });
        })}
      </div>
    </div>
  ))}
</div>
            )}
            </>
          )}

        </div>

        {/* =================================================
            ACTIONS
        ================================================= */}

        <div className="template-actions">

          <button
            type="button"
            className="primary-button"
            disabled={loading}
            onClick={
              editingTemplate
                ? handleUpdate
                : handleCreate
            }
          >
            {loading
              ? "Saving..."
              : editingTemplate
              ? "Update Template"
              : "Create Template"}
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={resetForm}
          >
            Clear
          </button>

        </div>

      </div>

      )}

      {/* =================================================
          EXISTING TEMPLATES
      ================================================= */}

      {view === "existing" && (
      <div className="schedule-template-card">

        <div className="schedule-template-card-header">
          <div>
            <h2>Existing Templates</h2>

            <p>
              View and update existing standard
              schedules.
            </p>
          </div>

          <button
            type="button"
            className="secondary-button"
            onClick={loadTemplates}
          >
            Refresh
          </button>
        </div>

        {templates.length === 0 ? (
          <div className="template-empty">
            No schedule templates have been created yet.
          </div>
        ) : (
          <div className="template-table-wrapper">

            <table className="template-table">

              <thead>
                <tr>
                  <th>Term</th>
                  <th>Major</th>
                  <th>Semester</th>
                  <th>Group</th>
                  <th>Courses / Groups</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>

                {paged.rows.map((template) => {

                  const term =
                    template.term || {};

                  return (
                    <tr key={template._id}>

                      <td>
                        {term.name ||
                          term.termName ||
                          `${term.season || term.term || ""} ${
                            term.academicYear || ""
                          }`.trim()}
                      </td>

                      <td>
                        <span className="major-badge">
                          {template.major}
                        </span>
                      </td>

                      <td>
                        Semester{" "}
                        {template.semester}
                      </td>

                      <td>
                        Lecture group {template.groupNumber}
                        {template.tutorialNumber ? ` · Tutorial ${template.tutorialNumber}` : ""}
                      </td>

                      <td>
                        {(() => {
                          const courses = summarizeTemplate(template);

                          if (courses.length === 0) {
                            return <span className="template-muted">No slots yet</span>;
                          }

                          return (
                            <details className="template-details">
                              <summary>
                                {courses.length} course(s) · {template.slots.length} slot(s)
                                <span className="template-codes">
                                  {courses.map((c) => c.code).join(" · ")}
                                </span>
                              </summary>

                              {courses.map((c) => (
                                <div key={c.code} className="template-course-line">
                                  <strong>{c.code}</strong>{" "}
                                  {c.slots
                                    .map(
                                      (s) =>
                                        `${TYPE_SHORT[s.type] || s.type} ${s.groupNumber} (${String(s.day).slice(0, 3)} ${s.startTime})`
                                    )
                                    .join(", ")}
                                </div>
                              ))}
                            </details>
                          );
                        })()}
                      </td>

                      <td>
                        <span
                          className={`status-badge ${
                            template.published
                              ? "published"
                              : "unpublished"
                          }`}
                        >
                          {template.published
                            ? "Published"
                            : "Unpublished"}
                        </span>
                      </td>

                      <td>
                        <div className="icon-actions">
                          <button
                            type="button"
                            className="icon-action"
                            title="Edit"
                            aria-label={`Edit template ${template.major} semester ${template.semester} group ${template.groupNumber}`}
                            onClick={() => startEditing(template)}
                          >
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-action"
                            title={viewingTemplateId === template._id ? "Hide" : "View"}
                            aria-label={`${viewingTemplateId === template._id ? "Hide" : "View"} template ${template.major} semester ${template.semester} group ${template.groupNumber}`}
                            aria-pressed={viewingTemplateId === template._id}
                            onClick={() =>
                              setViewingTemplateId((cur) => (cur === template._id ? "" : template._id))
                            }
                          >
                            {viewingTemplateId === template._id ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                          </button>
                          <button
                            type="button"
                            className="icon-action danger"
                            title={deletingId === template._id ? "Deleting..." : "Delete"}
                            aria-label={`Delete template ${template.major} semester ${template.semester} group ${template.groupNumber}`}
                            disabled={deletingId === template._id}
                            onClick={() => handleDelete(template)}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </td>

                    </tr>
                  );
                })}

              </tbody>

            </table>

            <Pager paged={paged} noun="templates" />

            {templates
              .filter((t) => t._id === viewingTemplateId)
              .map((t) => (
                <TemplateTimetable key={t._id} template={t} />
              ))}

          </div>
        )}

      </div>
      )}

      {/* =================================================
          INLINE STYLING
      ================================================= */}

      <style>{`

        .schedule-template-page {
          padding: 32px;
          max-width: 1450px;
          margin: 0 auto;
        }

        .schedule-template-header {
          margin-bottom: 28px;
        }

        .schedule-template-header h1 {
          margin: 0 0 8px;
          font-size: 30px;
          font-weight: 800;
        }
        .template-pick-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; padding: 14px; }
.template-warn { font-size: 12px; color: var(--orange); }
@media (max-width: 650px) { .template-pick-grid { grid-template-columns: 1fr; } }
        .schedule-template-header p {
          margin: 0;
          color: var(--text-muted, var(--muted));
        }

        .schedule-template-card {
          background: var(--surface, var(--surface));
          border: 1px solid var(--border, var(--border));
          border-radius: 18px;
          padding: 26px;
          margin-bottom: 24px;
          box-shadow: 0 8px 30px rgba(15, 23, 42, 0.06);
        }

        .schedule-template-card-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 20px;
          margin-bottom: 24px;
        }

        .schedule-template-card-header h2 {
          margin: 0 0 6px;
          font-size: 21px;
          font-weight: 750;
        }

        .schedule-template-card-header p {
          margin: 0;
          color: var(--text-muted, var(--muted));
        }

        .template-form-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 18px;
        }

        .template-field {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .template-field label {
          font-size: 13px;
          font-weight: 700;
        }

        .template-field select,
        .template-field input {
          width: 100%;
          box-sizing: border-box;
          padding: 11px 13px;
          border: 1px solid var(--border, var(--border));
          border-radius: 10px;
          background: var(--input-bg, var(--surface));
          color: var(--text, var(--text));
          font-size: 14px;
          outline: none;
        }

        .template-field select:focus,
        .template-field input:focus {
          border-color: var(--primary, var(--blue));
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
        }

        .template-publish-option {
          margin-top: 24px;
          padding: 16px;
          border-radius: 12px;
          background: var(--surface-muted, var(--surface-soft));
          border: 1px solid var(--border, var(--border));
        }

        .checkbox-label {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 700;
          cursor: pointer;
        }

        .checkbox-label input {
          width: 17px;
          height: 17px;
        }

        .template-publish-option p {
          margin: 7px 0 0 27px;
          font-size: 13px;
          color: var(--text-muted, var(--muted));
        }

        .template-slots-section {
          margin-top: 30px;
        }

        .template-section-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 16px;
        }

        .template-section-header h3 {
          margin: 0 0 5px;
          font-size: 18px;
        }

        .template-section-header p {
          margin: 0;
          color: var(--text-muted, var(--muted));
          font-size: 13px;
        }

        .slot-count {
          padding: 7px 12px;
          border-radius: 999px;
          background: var(--primary-soft, var(--blue-soft));
          color: var(--primary, var(--blue));
          font-size: 13px;
          font-weight: 700;
        }

        .template-empty {
          padding: 35px 20px;
          text-align: center;
          border: 1px dashed var(--border, var(--border));
          border-radius: 12px;
          color: var(--text-muted, var(--muted));
          background: var(--surface-muted, var(--surface-soft));
        }

        .template-course {
          border: 1px solid var(--border, var(--border));
          border-radius: 14px;
          margin-bottom: 16px;
          overflow: hidden;
        }

        .template-course-header {
          padding: 14px 16px;
          background: var(--surface-muted, var(--surface-soft));
          border-bottom: 1px solid var(--border, var(--border));
        }

        .template-course-header div {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .template-course-header strong {
          font-size: 15px;
        }

        .template-course-header span {
          color: var(--text-muted, var(--muted));
          font-size: 14px;
        }

        .template-slot-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          padding: 14px;
        }

        .template-slot {
          text-align: left;
          border: 1px solid var(--border, var(--border));
          background: var(--surface, var(--surface));
          border-radius: 12px;
          padding: 14px;
          cursor: pointer;
          transition: 0.18s ease;
        }

        .template-slot:hover {
          transform: translateY(-1px);
          border-color: var(--primary, var(--blue));
        }

        .template-slot.selected {
          border-color: var(--primary, var(--blue));
          background: var(--primary-soft, var(--blue-soft));
          box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.1);
        }

        .slot-top {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 12px;
        }

        .slot-top strong {
          font-size: 14px;
        }

        .slot-top span {
          font-size: 12px;
          color: var(--text-muted, var(--muted));
        }

        .slot-details {
          display: flex;
          flex-direction: column;
          gap: 5px;
          color: var(--text-muted, var(--muted));
          font-size: 12px;
        }

        .slot-selected {
          margin-top: 10px;
          font-size: 12px;
          font-weight: 700;
          color: var(--primary, var(--blue));
        }

        .template-actions {
          display: flex;
          gap: 12px;
          margin-top: 26px;
          padding-top: 20px;
          border-top: 1px solid var(--border, var(--border));
        }

        .primary-button,
        .secondary-button,
        .edit-button {
          border: none;
          border-radius: 10px;
          padding: 10px 16px;
          font-weight: 700;
          cursor: pointer;
        }

        .primary-button {
          background: var(--primary, var(--blue));
          color: white;
        }

        .primary-button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .secondary-button {
          background: var(--surface-muted, var(--surface-soft));
          color: var(--text, var(--text));
          border: 1px solid var(--border, var(--border));
        }

        .edit-button {
          background: var(--primary-soft, var(--blue-soft));
          color: var(--primary, var(--blue));
        }

        .delete-button {
          border: none;
          border-radius: 10px;
          padding: 10px 16px;
          font-weight: 700;
          cursor: pointer;
          background: var(--red-soft);
          color: var(--red);
        }

        .delete-button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .rd-panel { border: 1px solid var(--orange); background: var(--orange-soft); border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; }
        .rd-panel.ok { border-color: var(--green); background: var(--green-soft); }
        .rd-title { font-weight: 600; font-size: 13px; color: var(--orange); margin-bottom: 6px; }
        .rd-panel.ok .rd-title { color: var(--green); }
        .rd-list { margin: 0; padding-left: 18px; font-size: 12px; color: var(--orange); }
        .rd-list li.done { color: var(--green); }
        .wk-toggle { display: flex; gap: 8px; margin-bottom: 14px; }
        .wk-checklist { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
        .wk-chip {
          font-size: 12px; padding: 3px 10px; border-radius: 999px;
          background: var(--orange-soft); color: var(--orange);
        }
        .wk-chip.done { background: var(--green-soft); color: var(--green); }
        .wk-scroll { overflow-x: auto; }
        .wk-table { width: 100%; border-collapse: collapse; min-width: 900px; }
        .wk-table th, .wk-table td {
          border: 1px solid var(--border); padding: 6px; font-size: 12px;
          text-align: center; vertical-align: middle;
        }
        .wk-table thead th { background: var(--surface-soft); }
        .wk-table tbody th { background: var(--surface-soft); white-space: nowrap; width: 70px; }
        .wk-table td.wk-filled { background: var(--blue-soft); }
        .wk-options { display: flex; flex-direction: column; gap: 4px; }
        .wk-option {
          width: 100%; text-align: left; font-size: 12px; line-height: 1.35;
          padding: 5px 7px; border: 1px solid var(--border); border-radius: 6px;
          background: var(--surface); color: inherit; cursor: pointer;
        }
        .wk-option:hover:not(:disabled) { border-color: var(--blue); }
        .wk-option.chosen { background: var(--blue); border-color: var(--blue); color: var(--on-primary); }
        .wk-option:disabled { opacity: .5; cursor: not-allowed; }

        .tt-wrap { margin-top: 18px; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; background: var(--surface); }
        .tt-title { padding: 12px 16px; font-weight: 600; font-size: 14px; color: var(--muted); border-bottom: 1px solid var(--border); }
        .tt-table { width: 100%; border-collapse: collapse; min-width: 900px; }
        .tt-table th, .tt-table td { border: 1px solid var(--border); padding: 6px; font-size: 12px; text-align: center; vertical-align: middle; }
        .tt-table thead th { font-weight: 400; color: var(--muted); }
        .tt-table tbody th { width: 90px; font-weight: 600; }
        .tt-off { background: var(--accent-soft); font-weight: 600; font-size: 14px !important; }
        .tt-free { border: 1px solid var(--border); border-radius: 4px; padding: 10px 4px; font-weight: 600; color: var(--muted); }
        .tt-entry { display: grid; grid-template-columns: 1fr 1fr 1fr; border: 1px solid var(--border); border-radius: 4px; margin-bottom: 4px; }
        .tt-entry span { padding: 6px 4px; border-right: 1px solid var(--border); font-size: 11px; }
        .tt-entry span:last-child { border-right: 0; }

        .template-muted {
          color: var(--text-secondary, var(--muted));
          font-size: 12px;
        }

        .template-table-wrapper {
          overflow-x: auto;
        }

        .template-table {
          width: 100%;
          border-collapse: collapse;
        }

        .template-table th,
        .template-table td {
          padding: 14px 12px;
          text-align: left;
          border-bottom: 1px solid var(--border, var(--border));
          font-size: 14px;
        }

        .template-table th {
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted, var(--muted));
        }

        .major-badge,
        .status-badge {
          display: inline-flex;
          padding: 5px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 750;
        }

        .major-badge {
          background: var(--primary-soft, var(--blue-soft));
          color: var(--primary, var(--blue));
        }

        .status-badge.published {
          background: var(--green-soft);
          color: var(--green);
        }

        .status-badge.unpublished {
          background: var(--surface-soft);
          color: var(--muted);
        }

        .schedule-template-alert {
          padding: 13px 16px;
          border-radius: 10px;
          margin-bottom: 18px;
          font-size: 14px;
          font-weight: 600;
        }

        .schedule-template-alert.error {
          background: var(--red-soft);
          color: var(--red);
          border: 1px solid var(--red-soft);
        }

        .schedule-template-alert.success {
          background: var(--green-soft);
          color: var(--green);
          border: 1px solid var(--green-soft);
        }

        @media (max-width: 1000px) {
          .template-form-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .template-slot-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }

        @media (max-width: 650px) {
          .schedule-template-page {
            padding: 18px;
          }

          .template-form-grid,
          .template-slot-grid {
            grid-template-columns: 1fr;
          }

          .schedule-template-card-header {
            flex-direction: column;
          }
        }

      `}</style>

    </div>
  );
}
