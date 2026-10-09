import { useEffect, useMemo, useState } from "react";

import {
  getScheduleTemplates,
  createScheduleTemplate,
  updateScheduleTemplate,
} from "../services/scheduleTemplateService.js";

import { academicTermLabel, getAcademicTerms } from "../services/academicTermService.js";
import {
  getCourseOfferingsByTerm,
  addCourseOfferingSlot,
} from "../services/courseOfferingService.js";

const SLOT_TYPES = ["Lecture", "Tutorial", "Lab"];

// Must match backend/models/Slot.js's DEFAULT_CAPACITY
const DEFAULT_CAPACITY = { Lecture: 120, Tutorial: 25, Lab: 25 };

export default function ScheduleTemplate() {
  const [terms, setTerms] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [templates, setTemplates] = useState([]);

  const [loading, setLoading] = useState(false);
  const [loadingOfferings, setLoadingOfferings] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selectedTerm, setSelectedTerm] = useState("");
  const [selectedMajor, setSelectedMajor] = useState("");
  const [selectedSemester, setSelectedSemester] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("");

  // One dropdown per weekly slot a course needs: "offeringId|Type" -> [slotId or ""]
  const [picks, setPicks] = useState({});
  const [pendingSlotIds, setPendingSlotIds] = useState(null); // preselect when editing
  const selectedSlots = useMemo(() => Object.values(picks).flat().filter(Boolean), [picks]);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [published, setPublished] = useState(false);

  // "offeringId|Type:index" of the dropdown currently creating an overflow group
  const [creatingKey, setCreatingKey] = useState("");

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
        o.eligibleGroups?.some((g) => g.major === selectedMajor && Number(g.semester) === semester)
      )
      .map((offering) => {
        const course = offering.course || {};
        const required = {
          Lecture: Math.ceil(Number(course.lectureHours || 0) / 2),
          Tutorial: Math.ceil(Number(course.tutorialHours || 0) / 2),
          Lab: Math.ceil(Number(course.labHours || 0) / 2),
        };
        const slots = Object.fromEntries(
          SLOT_TYPES.map((t) => [t, (offering.slots || []).filter((s) => s.type === t)])
        );
        return { offering, course, required, slots };
      })
      .filter((r) => SLOT_TYPES.some((t) => r.required[t] > 0))
      .sort((a, b) => String(a.course.code).localeCompare(String(b.course.code)));
  }, [offerings, selectedMajor, selectedSemester]);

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

  // A real slot was chosen in one of the per-course dropdowns.
  // The special "__create__" value means: this type is completely full for
  // this offering, so create a brand-new group instead of picking one.
  function handleSelectChange(key, index, rawValue, offering, type) {
    if (rawValue === "__create__") {
      handleCreateGroup(offering, type, key, index);
      return;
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

      const nextGroupNumber =
        Math.max(0, ...existingOfType.map((s) => Number(s.groupNumber) || 0)) + 1;
      const baseRoom = String(base.room || "").split(" (group")[0];

      const payload = {
        type,
        groupNumber: nextGroupNumber,
        day: base.day,
        startTime: base.startTime,
        endTime: base.endTime,
        room: `${baseRoom} (group ${nextGroupNumber})`,
        maxCapacity: DEFAULT_CAPACITY[type],
      };

      const result = await addCourseOfferingSlot(offering._id, payload);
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
    setEditingTemplate(template);

    setSelectedTerm(
      template.term?._id || template.term || ""
    );

    setSelectedMajor(template.major);
    setSelectedSemester(String(template.semester));
    setSelectedGroup(String(template.groupNumber));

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

      {/* =================================================
          FORM
      ================================================= */}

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

              {terms.map((term) => (
                <option
                  key={term._id}
                  value={term._id}
                >
                  {academicTermLabel(term)}
                </option>
              ))}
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

          {/* STUDY GROUP */}

          <div className="template-field">
            <label>Study Group</label>

            <input
              type="number"
              min="1"
              value={selectedGroup}
              onChange={(e) =>
                setSelectedGroup(e.target.value)
              }
              placeholder="e.g. 1"
            />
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
                          {`Group ${s.groupNumber} · ${s.day.slice(0, 3)} ${s.startTime}-${s.endTime} · ${s.room} · ${full ? "FULL" : `${s.remainingCapacity}/${s.maxCapacity} seats left`}`}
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
                    Only {open} {type.toLowerCase()} group(s) have free seats; {need} needed.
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

      {/* =================================================
          EXISTING TEMPLATES
      ================================================= */}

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

                {templates.map((template) => {

                  const term =
                    template.term || {};

                  return (
                    <tr key={template._id}>

                      <td>
                        {term.name ||
                          term.termName ||
                          `${term.academicYear || ""} ${
                            term.term || ""
                          }`}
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
                        Group{" "}
                        {template.groupNumber}
                      </td>

                      <td>
                        {template.slots?.length || 0}{" "}
                        groups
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
                        <button
                          type="button"
                          className="edit-button"
                          onClick={() =>
                            startEditing(template)
                          }
                        >
                          Edit
                        </button>
                      </td>

                    </tr>
                  );
                })}

              </tbody>

            </table>

          </div>
        )}

      </div>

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
.template-warn { font-size: 12px; color: #b45309; }
@media (max-width: 650px) { .template-pick-grid { grid-template-columns: 1fr; } }
        .schedule-template-header p {
          margin: 0;
          color: var(--text-muted, #64748b);
        }

        .schedule-template-card {
          background: var(--surface, #ffffff);
          border: 1px solid var(--border, #e2e8f0);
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
          color: var(--text-muted, #64748b);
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
          border: 1px solid var(--border, #dbe3ef);
          border-radius: 10px;
          background: var(--input-bg, #ffffff);
          color: var(--text, #0f172a);
          font-size: 14px;
          outline: none;
        }

        .template-field select:focus,
        .template-field input:focus {
          border-color: var(--primary, #2563eb);
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
        }

        .template-publish-option {
          margin-top: 24px;
          padding: 16px;
          border-radius: 12px;
          background: var(--surface-muted, #f8fafc);
          border: 1px solid var(--border, #e2e8f0);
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
          color: var(--text-muted, #64748b);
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
          color: var(--text-muted, #64748b);
          font-size: 13px;
        }

        .slot-count {
          padding: 7px 12px;
          border-radius: 999px;
          background: var(--primary-soft, #eff6ff);
          color: var(--primary, #2563eb);
          font-size: 13px;
          font-weight: 700;
        }

        .template-empty {
          padding: 35px 20px;
          text-align: center;
          border: 1px dashed var(--border, #cbd5e1);
          border-radius: 12px;
          color: var(--text-muted, #64748b);
          background: var(--surface-muted, #f8fafc);
        }

        .template-course {
          border: 1px solid var(--border, #e2e8f0);
          border-radius: 14px;
          margin-bottom: 16px;
          overflow: hidden;
        }

        .template-course-header {
          padding: 14px 16px;
          background: var(--surface-muted, #f8fafc);
          border-bottom: 1px solid var(--border, #e2e8f0);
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
          color: var(--text-muted, #64748b);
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
          border: 1px solid var(--border, #dbe3ef);
          background: var(--surface, #ffffff);
          border-radius: 12px;
          padding: 14px;
          cursor: pointer;
          transition: 0.18s ease;
        }

        .template-slot:hover {
          transform: translateY(-1px);
          border-color: var(--primary, #2563eb);
        }

        .template-slot.selected {
          border-color: var(--primary, #2563eb);
          background: var(--primary-soft, #eff6ff);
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
          color: var(--text-muted, #64748b);
        }

        .slot-details {
          display: flex;
          flex-direction: column;
          gap: 5px;
          color: var(--text-muted, #64748b);
          font-size: 12px;
        }

        .slot-selected {
          margin-top: 10px;
          font-size: 12px;
          font-weight: 700;
          color: var(--primary, #2563eb);
        }

        .template-actions {
          display: flex;
          gap: 12px;
          margin-top: 26px;
          padding-top: 20px;
          border-top: 1px solid var(--border, #e2e8f0);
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
          background: var(--primary, #2563eb);
          color: white;
        }

        .primary-button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .secondary-button {
          background: var(--surface-muted, #f1f5f9);
          color: var(--text, #0f172a);
          border: 1px solid var(--border, #e2e8f0);
        }

        .edit-button {
          background: var(--primary-soft, #eff6ff);
          color: var(--primary, #2563eb);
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
          border-bottom: 1px solid var(--border, #e2e8f0);
          font-size: 14px;
        }

        .template-table th {
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted, #64748b);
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
          background: var(--primary-soft, #eff6ff);
          color: var(--primary, #2563eb);
        }

        .status-badge.published {
          background: #dcfce7;
          color: #166534;
        }

        .status-badge.unpublished {
          background: #f1f5f9;
          color: #64748b;
        }

        .schedule-template-alert {
          padding: 13px 16px;
          border-radius: 10px;
          margin-bottom: 18px;
          font-size: 14px;
          font-weight: 600;
        }

        .schedule-template-alert.error {
          background: #fef2f2;
          color: #b91c1c;
          border: 1px solid #fecaca;
        }

        .schedule-template-alert.success {
          background: #f0fdf4;
          color: #166534;
          border: 1px solid #bbf7d0;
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
