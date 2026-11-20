import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../components/feedbackContext.js";
import { Search } from "lucide-react";
import {
  getCourses,
  createCourse,
  updateCourse,
  deleteCourse,
  importCourses,
} from "../services/courseService";
import Pager, { usePaged } from "../components/Pager.jsx";

const SEASONS = ["Winter", "Spring", "Summer"];
const COURSE_TYPES = ["core", "elective", "huma"];

const emptyForm = {
  code: "",
  name: "",
  courseType: "core",
  creditHours: "",
  lectureHours: "",
  tutorialHours: "",
  labHours: "",
  curriculum: "",
  offeringSeason: [],
  prerequisites: "",
};

// "both:5" -> [{major:'CS',semester:5},{major:'DMET',semester:5}]
// "DMET:5;CS:7" -> [{major:'DMET',semester:5},{major:'CS',semester:7}]
function parseCurriculum(str) {
  return str
    .split(";")
    .map((e) => e.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      const [major, semesterStr] = entry.split(":").map((p) => p.trim());
      const semester = Number(semesterStr);
      return major === "both"
        ? [{ major: "CS", semester }, { major: "DMET", semester }]
        : [{ major, semester }];
    });
}

// Reverse of the above, used to prefill the form when editing a course.
function curriculumToString(curriculum = []) {
  return curriculum.map((e) => `${e.major}:${e.semester}`).join(";");
}

export default function Courses() {
  const confirm = useConfirm();
  // One job at a time: browse the catalogue, add/edit a course, or import a CSV
  const [view, setView] = useState("list");
  const [search, setSearch] = useState("");
  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);

  const [importFile, setImportFile] = useState(null);
  const [rowErrors, setRowErrors] = useState([]);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const formRef = useRef(null);
const feedbackRef = useRef(null);
  async function loadData() {
    try {
      setError("");
      const result = await getCourses();
      setCourses(result.courses);
    } catch (err) {
      setError(
        err.response?.data?.error?.message || "Could not load courses."
      );
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function toggleSeason(season) {
    setForm((f) => ({
      ...f,
      offeringSeason: f.offeringSeason.includes(season)
        ? f.offeringSeason.filter((s) => s !== season)
        : [...f.offeringSeason, season],
    }));
  }

  function startEdit(course) {
    setView("form");
    setEditingId(course._id);
    setForm({
      code: course.code,
      name: course.name,
      courseType: course.courseType,
      creditHours: course.creditHours ?? "",
      lectureHours: course.lectureHours ?? "",
      tutorialHours: course.tutorialHours ?? "",
      labHours: course.labHours ?? "",
      curriculum: curriculumToString(course.curriculum),
      offeringSeason: course.offeringSeason,
      prerequisites: (course.prerequisites || []).join(";"),
    });
    setMessage("");
    setError("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function handleSubmit(e) {
    e.preventDefault();

    try {
      setError("");
      setMessage("");

      const curriculum = parseCurriculum(form.curriculum);

    if (curriculum.length === 0 || curriculum.some((e) => !e.major || !Number.isInteger(e.semester))) {
      setError('Curriculum must be "major:semester" pairs separated by ";", e.g. "both:1" or "DMET:5;CS:7".');
      return;
    }


      const payload = {
        code: form.code,
        name: form.name,
        courseType: form.courseType,
        creditHours: form.creditHours,
        lectureHours: form.lectureHours,
        tutorialHours: form.tutorialHours,
        labHours: form.labHours,
        curriculum: parseCurriculum(form.curriculum),
        offeringSeason: form.offeringSeason,
        prerequisites: form.prerequisites
          .split(";")
          .map((p) => p.trim())
          .filter(Boolean),
      };

      if (editingId) {
        const result = await updateCourse(editingId, payload);
        setMessage(`"${result.course.code}" was updated successfully.`);
        setCourses((prev) =>
        prev.map((c) => (c._id === result.course._id ? result.course : c))
      );
      } else {
        const result = await createCourse(payload);
        setMessage(`"${result.course.code}" was created successfully.`);
        setCourses((prev) => [...prev, result.course]);
      }

      cancelEdit();
      await loadData();
    } catch (err) {
      setError(
        err.response?.data?.error?.message || "Could not save course."
      );
    }
  }

  async function handleDelete(course) {
    const confirmed = await confirm({
      title: "Delete this course?",
      message: `"${course.code} — ${course.name}" will be removed. This cannot be undone.`,
      confirmLabel: "Delete course",
      tone: "danger",
    });
    if (!confirmed) return;

    try {
      setError("");
      setMessage("");

      await deleteCourse(course._id);
      setMessage(`"${course.code}" was deleted.`);
      setCourses((prev) => prev.filter((c) => c._id !== course._id));
      if (editingId === course._id) cancelEdit();
      await loadData();
    } catch (err) {
      setError(
        err.response?.data?.error?.message || "Could not delete course."
      );
    }
  }

  // Requirement 128: a ready-to-edit example of the expected CSV format
  function downloadSampleCsv() {
    const sample = [
      "code,name,creditHours,courseType,curriculum,offeringSeason,prerequisites,lectureHours,tutorialHours,labHours",
      "CSEN 102,Introduction to Computer Science,6,core,both:1,Winter;Spring,,2,2,2",
      "DMET 502,Computer Graphics,6,core,DMET:5;CS:7,Winter;Spring,CSEN 202;CSEN 301,2,2,2",
      "HUMA 1001,Project Management,4,huma,both:10,Winter;Spring,,2,2,0",
    ].join("\n");

    const url = URL.createObjectURL(new Blob([sample], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "courses-sample.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(e) {
  e.preventDefault();

  if (!importFile) {
    setError("Choose a CSV file first.");
    feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  try {
    setError("");
    setMessage("");
    setRowErrors([]);

    const result = await importCourses(importFile);

    setMessage(
      `${result.message} (${result.created} created, ${result.updated} updated, ${result.totalRows} rows)`
    );
    setImportFile(null);
    e.target.reset();
    await loadData();
  } catch (err) {
    setError(err.response?.data?.error?.message || "Could not import the file.");
    setRowErrors(err.response?.data?.rowErrors || []);
  } finally {
    feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

  const needle = search.trim().toLowerCase();
  const visibleCourses = needle
    ? courses.filter((course) =>
        [course.code, course.name, course.courseType, course.major]
          .join(" ")
          .toLowerCase()
          .includes(needle)
      )
    : courses;

  // A page at a time; a new search starts again at page 1
  const paged = usePaged(visibleCourses, 10, needle);

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">GERMAN UNIVERSITY IN CAIRO</p>
          <h1>Course Catalogue</h1>
          <p className="page-description">
            Create, edit, remove and bulk-import courses.
          </p>
        </div>
      </div>

      <div ref={feedbackRef}>
  {message && <div className="assign-feedback success">{message}</div>}
  {error && <div className="assign-feedback error">{error}</div>}
</div>

      {rowErrors.length > 0 && (
        <section className="courses-panel" style={{ marginBottom: "22px" }}>
          <div className="section-heading">
            <h2>Row errors</h2>
            <p>Fix these rows in your CSV and re-upload. Nothing was imported.</p>
          </div>

          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Code</th>
                  <th>Errors</th>
                </tr>
              </thead>
              <tbody>
                {rowErrors.map((re) => (
                  <tr key={re.row}>
                    <td>{re.row}</td>
                    <td>{re.code}</td>
                    <td className="courses-error">{re.errors.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="template-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
          All courses <span>{courses.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={view === "form"} className={view === "form" ? "active" : ""} onClick={() => setView("form")}>
          {editingId ? "Editing course" : "Add course"}
        </button>
        <button type="button" role="tab" aria-selected={view === "import"} className={view === "import" ? "active" : ""} onClick={() => setView("import")}>
          Import CSV
        </button>
      </div>

      {view === "form" && (

      <section className="courses-panel" ref={formRef}>
        <div className="section-heading">
          <h2>{editingId ? "Edit Course" : "Add Course"}</h2>
          <p>
            Curriculum uses major:semester pairs, e.g. "both:5" or "DMET:5;CS:7".
            Prerequisites are course codes separated by ";".
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="lookup-form form-grid">
            <div className="field"><label>Course Code</label>
            <div className="lookup-row">
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="CSEN 102"
                disabled={!!editingId}
                required
              />
            </div></div>

            <div className="field"><label>Name</label><div className="lookup-row">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Introduction to Computer Science"
                required
              />
            </div></div>

            <div className="field"><label>Course Type</label><div className="lookup-row">
              <select
                value={form.courseType}
                onChange={(e) => setForm({ ...form, courseType: e.target.value })}
              >
                {COURSE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div></div>

            <div className="field"><label>Credit Hours</label><div className="lookup-row">
              <input
                type="number"
                min="0"
                value={form.creditHours}
                onChange={(e) => setForm({ ...form, creditHours: e.target.value })}
                required
              />
            </div></div>

            {/* Weekly hours per component from the curriculum sheet; empty means 0 */}
            <div className="field field-wide"><label>
              Lecture / Tutorial / Lab hours (optional)
            </label><div className="lookup-row">
              <input
                type="number"
                min="0"
                step="1"
                placeholder="Lecture"
                aria-label="Lecture hours"
                value={form.lectureHours}
                onChange={(e) => setForm({ ...form, lectureHours: e.target.value })}
              />
              <input
                type="number"
                min="0"
                step="1"
                placeholder="Tutorial"
                aria-label="Tutorial hours"
                value={form.tutorialHours}
                onChange={(e) => setForm({ ...form, tutorialHours: e.target.value })}
              />
              <input
                type="number"
                min="0"
                step="1"
                placeholder="Lab"
                aria-label="Lab hours"
                value={form.labHours}
                onChange={(e) => setForm({ ...form, labHours: e.target.value })}
              />
            </div></div>

            <div className="field field-wide"><label>Curriculum</label><div className="lookup-row">
              <input
                value={form.curriculum}
                onChange={(e) => setForm({ ...form, curriculum: e.target.value })}
                placeholder="both:1 or DMET:5;CS:7"
                required
              />
            </div></div>

            <div className="field field-wide"><label>Offering Season</label><div className="lookup-row">
              {SEASONS.map((season) => (
                <label key={season} style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 400 }}>
                  <input
                    type="checkbox"
                    checked={form.offeringSeason.includes(season)}
                    onChange={() => toggleSeason(season)}
                  />
                  {season}
                </label>
              ))}
            </div></div>

            <div className="field field-wide"><label>Prerequisites</label><div className="lookup-row">
              <input
                value={form.prerequisites}
                onChange={(e) => setForm({ ...form, prerequisites: e.target.value })}
                placeholder="CSEN 102;CSEN 202"
              />
            </div></div>

            <div className="lookup-row form-actions">
              <button type="submit" className="button primary">
                {editingId ? "Update Course" : "Create Course"}
              </button>

              {editingId && (
                <button type="button" className="button secondary" onClick={cancelEdit}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </form>
      </section>
      )}

      {view === "import" && (

      <section className="courses-panel">
        <div className="section-heading">
          <h2>Import from CSV</h2>
          <p>All rows are validated first; nothing is imported if any row has an error.</p>
        </div>

        <div className="csv-format">
          <p>
            <strong>Required columns:</strong>{" "}
            <code>code, name, creditHours, curriculum, offeringSeason</code>
          </p>
          <p>
            <strong>Optional columns:</strong>{" "}
            <code>courseType, prerequisites, lectureHours, tutorialHours, labHours</code>
          </p>
          <p>
            Curriculum is <code>major:semester</code> pairs (e.g. <code>both:5</code> or{" "}
            <code>DMET:5;CS:7</code>). Seasons and prerequisites are separated by{" "}
            <code>;</code>. Existing course codes are updated, new ones are created.
          </p>
          <button type="button" className="button secondary" onClick={downloadSampleCsv}>
            Download sample CSV
          </button>
        </div>

        <form onSubmit={handleImport}>
          <div className="lookup-row">
            <input
              type="file"
              accept=".csv"
              onChange={(e) => setImportFile(e.target.files[0] || null)}
            />
            <button type="submit" className="button primary">
              Import
            </button>
          </div>
        </form>
      </section>
      )}

      {view === "list" && (

      <section className="courses-panel">
        <div className="section-heading">
          <h2>All Courses</h2>
          <p>{visibleCourses.length} of {courses.length} courses</p>
        </div>

        <div className="search-field catalogue-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code, name or type..."
            aria-label="Search courses"
          />
        </div>

        {courses.length === 0 ? (
          <p className="courses-message">No courses found.</p>
        ) : (
          <div className="courses-table-wrap">
            <table className="courses-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Major</th>
                  <th>Credit Hrs</th>
                  <th>Seasons</th>
                  <th>Prerequisites</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((course) => (
                  <tr key={course._id}>
                    <td>{course.code}</td>
                    <td>{course.name}</td>
                    <td>{course.courseType}</td>
                    <td>{course.major}</td>
                    <td>{course.creditHours}</td>
                    <td>{course.offeringSeason.join(", ")}</td>
                    <td>{(course.prerequisites || []).join(", ") || "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => startEdit(course)}
                        style={{ marginRight: "8px" }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => handleDelete(course)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pager paged={paged} noun="courses" />
      </section>
      )}
    </div>
  );
}