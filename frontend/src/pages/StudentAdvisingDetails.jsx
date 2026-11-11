import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  getStudentAcademicHistory,
  getStudentYears,
  getStudentTranscript,
  getMyAcademicHistory,
  getMyYears,
  getMyTranscript,
  requestMandatoryCourseRemoval,
} from "../services/advisingService";
import { useToast } from "../components/feedbackContext.js";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

function errorMessage(err, fallback) {
  return (
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    fallback
  );
}

function formatGpa(value) {
  return typeof value === "number" ? value.toFixed(2) : "N/A";
}

function joinList(value, empty = "—") {
  if (Array.isArray(value)) return value.length ? value.join(", ") : empty;
  return value || empty;
}

/*
 * Requirements 53, 54, 55, 56, 61
 * mode = "advisor"     -> /students/:studentId/advising            (all tabs)
 * mode = "coordinator" -> /coordinator/students/:studentId/academic (all tabs)
 * mode = "self"        -> /my/academic-history, /my/transcript      (no mandatory tab)
 */
// A, A+ and A- share one colour, and so on down to F
function gradeClass(grade) {
  const letter = String(grade ?? "").trim()[0]?.toLowerCase();

  return "abcdf".includes(letter || "-") ? letter : "other";
}

const HISTORY_TABS = [
  { id: "completed", label: "Completed" },
  { id: "current", label: "Current" },
  { id: "remaining", label: "Remaining" },
];

const REMOVAL_REASON_TYPES = [
  { value: "incorrect_first_makeup", label: "Incorrect designation: first makeup" },
  { value: "incorrect_second_makeup", label: "Incorrect designation: second makeup" },
  { value: "deferral_over_157_hours", label: "Deferral: over 157 completed hours" },
  { value: "deferral_restricted_pair", label: "Deferral: restricted CS / Math / Physics pair" },
];

// The three course lists, one at a time, with their counts on the switch
function HistoryView({ history }) {
  const [view, setView] = useState("completed");
  const counts = {
    completed: history.completed.length,
    current: history.current.length,
    remaining: history.remaining.length,
  };

  const empty = {
    completed: "No completed courses yet.",
    current: "No courses in progress.",
    remaining: "No remaining courses.",
  };

  const rows = history[view];

  return (
    <div className="history-view">
      <div className="acad-switch" role="tablist">
        {HISTORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            className={view === tab.id ? "active" : ""}
            onClick={() => setView(tab.id)}
          >
            {tab.label} <span>{counts[tab.id]}</span>
          </button>
        ))}
      </div>

      <section className="acad-card">
        {rows.length === 0 ? (
          <p className="acad-empty">{empty[view]}</p>
        ) : (
          <div className="acad-table">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Course</th>
                  {view === "completed" && <th>Grade</th>}
                  <th>Hours</th>
                  {view === "remaining" ? (
                    <>
                      <th>Prerequisites</th>
                      <th>Offered</th>
                    </>
                  ) : (
                    <>
                      <th>Season</th>
                      <th>Year</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.code}>
                    <td><strong>{c.code}</strong></td>
                    <td>{c.name}</td>
                    {view === "completed" && (
                      <td>
                        <span className={`grade-badge grade-${gradeClass(c.grade)}`}>{c.grade}</span>
                      </td>
                    )}
                    <td>{c.creditHours}</td>
                    {view === "remaining" ? (
                      <>
                        <td>{joinList(c.prerequisites, "None")}</td>
                        <td>{joinList(c.offeringSeason)}</td>
                      </>
                    ) : (
                      <>
                        <td>{c.season}</td>
                        <td>{c.year}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// One term of the chosen year at a time
function TranscriptPaper({ transcript }) {
  const [season, setSeason] = useState("");
  const sessions = transcript.sessions;
  const shown = sessions.find((session) => session.season === season) ?? sessions[0];

  if (!shown) {
    return <p className="acad-empty acad-card">No sessions in this year.</p>;
  }

  return (
    <div className="transcript-paper">
      <div className="transcript-paper-head">
        <h3>Transcript – {transcript.year}</h3>

        {sessions.length > 1 && (
          <div className="acad-switch" role="tablist">
            {sessions.map((session) => (
              <button
                key={session.season}
                type="button"
                role="tab"
                aria-selected={shown.season === session.season}
                className={shown.season === session.season ? "active" : ""}
                onClick={() => setSeason(session.season)}
              >
                {session.season}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="transcript-season">
        <h4>
          {shown.season}
          {shown.gpa !== null && <span className="acad-count">GPA {formatGpa(shown.gpa)}</span>}
        </h4>

        <div className="acad-table">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Course</th>
                <th>Hours</th>
                <th>Grade</th>
                <th>Grade Points</th>
              </tr>
            </thead>
            <tbody>
              {shown.courses.map((c, i) => (
                <tr key={`${c.code}-${i}`}>
                  <td><strong>{c.code}</strong></td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>
                    <span className={`grade-badge grade-${gradeClass(c.grade)}`}>{c.grade}</span>
                  </td>
                  <td>{c.gradePoints ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StudentAdvisingDetails({ mode = "advisor", initialTab = "history" }) {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const isSelf = mode === "self";

  const [activeTab, setActiveTab] = useState(initialTab);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");

  const [years, setYears] = useState([]);
  const [selectedYear, setSelectedYear] = useState("");
  const [transcript, setTranscript] = useState(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState("");
  const [requestingCourse, setRequestingCourse] = useState(null);
  const [removalReasonType, setRemovalReasonType] = useState("");
  const [removalReason, setRemovalReason] = useState("");
  const [relatedCourseCode, setRelatedCourseCode] = useState("");
  const [submittingRemoval, setSubmittingRemoval] = useState(false);

  const backTarget =
    mode === "advisor"
      ? location.state?.backTo || "/advisor/students"
      : mode === "coordinator"
      ? location.state?.backTo || `/students/${studentId}`
      : "/";
  const backLabel =
    mode === "advisor"
      ? "← Back to students"
      : mode === "coordinator"
      ? "← Back to student details"
      : "← Back to home";

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Academic history + attended years
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setPageError("");
        const [historyData, yearsData] = await Promise.all([
          isSelf ? getMyAcademicHistory() : getStudentAcademicHistory(studentId),
          isSelf ? getMyYears() : getStudentYears(studentId),
        ]);
        if (cancelled) return;
        setHistory(historyData);
        const attended = yearsData?.years || [];
        setYears(attended);
        setSelectedYear(attended[0] || "");
      } catch (err) {
        if (!cancelled) {
          setPageError(errorMessage(err, "Failed to load the student's academic information."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [studentId, isSelf]);

  // Transcript for the selected year
  useEffect(() => {
    if (activeTab !== "transcript" || !selectedYear) return;
    let cancelled = false;

    async function loadTranscript() {
      try {
        setTranscriptLoading(true);
        setTranscriptError("");
        const data = isSelf
          ? await getMyTranscript(selectedYear)
          : await getStudentTranscript(studentId, selectedYear);
        if (!cancelled) setTranscript(data);
      } catch (err) {
        if (!cancelled) {
          setTranscript(null);
          setTranscriptError(errorMessage(err, "Failed to load the transcript."));
        }
      } finally {
        if (!cancelled) setTranscriptLoading(false);
      }
    }

    loadTranscript();
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedYear, studentId, isSelf]);

  // Requirement 56: download the displayed transcript as a PDF file
  function downloadPDF() {
    if (!transcript) return;
    const student = transcript.student || history?.student || {};
    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.text("Academic Transcript", 105, 18, { align: "center" });

    doc.setFontSize(11);
    const lines = [
      `Name: ${student.fullName || "-"}`,
      `Student ID: ${student.studentId || "-"}`,
      `Major: ${student.major || "-"}`,
      `Academic Year: ${transcript.year}`,
      `Cumulative GPA: ${formatGpa(student.gpa)}`,
    ];
    lines.forEach((line, i) => doc.text(line, 14, 30 + i * 7));

    let y = 30 + lines.length * 7 + 6;
    transcript.sessions.forEach((session) => {
      if (y > 260) {
        doc.addPage();
        y = 20;
      }
      doc.setFontSize(13);
      doc.text(
        `${session.season}${session.gpa !== null ? `  (Session GPA: ${formatGpa(session.gpa)})` : ""}`,
        14,
        y
      );
      autoTable(doc, {
        startY: y + 3,
        head: [["Code", "Course", "Hours", "Grade", "Grade Points"]],
        body: session.courses.map((c) => [
          c.code,
          c.name,
          c.creditHours,
          c.grade,
          c.gradePoints ?? "-",
        ]),
        theme: "striped",
        headStyles: { fillColor: [41, 128, 185] },
      });
      y = (doc.lastAutoTable?.finalY ?? y + 30) + 10;
    });

    const fileYear = String(transcript.year).replace("/", "-");
    doc.save(`Transcript_${student.studentId || "student"}_${fileYear}.pdf`);
  }

  function startRemovalRequest(course) {
    setRequestingCourse(course);
    setRemovalReasonType("");
    setRemovalReason("");
    setRelatedCourseCode("");
  }

  async function submitRemovalRequest(event) {
    event.preventDefault();
    if (!requestingCourse) return;

    try {
      setSubmittingRemoval(true);
      const request = {
        reasonType: removalReasonType,
        reason: removalReason,
        ...(removalReasonType === "deferral_restricted_pair" ? { relatedCourseCode } : {}),
      };
      const result = await requestMandatoryCourseRemoval(studentId, requestingCourse.code, request);
      setHistory((current) => ({
        ...current,
        mandatoryCandidates: current.mandatoryCandidates.map((course) =>
          course.code === requestingCourse.code ? { ...course, removalPending: true } : course
        ),
      }));
      setRequestingCourse(null);
      toast.success(result.message || "Removal request submitted.", "Request sent");
    } catch (err) {
      toast.error(errorMessage(err, "The removal request could not be submitted."), "Could not send request");
    } finally {
      setSubmittingRemoval(false);
    }
  }

  const tabs = [
    { id: "history", label: "Academic History" },
    { id: "transcript", label: "Transcript" },
    ...(isSelf ? [] : [{ id: "mandatory", label: "Mandatory Candidates" }]),
  ];

  if (loading) {
    return (
      <div className="page-container">
        <p className="acad-empty acad-card">Loading academic information...</p>
      </div>
    );
  }

  if (pageError) {
    return (
      <div className="page-container">
        <button className="button secondary" onClick={() => navigate(backTarget)}>
          {backLabel}
        </button>
        <p className="error-message">{pageError}</p>
      </div>
    );
  }

  const student = history?.student || {};
  const mandatory = history?.mandatoryCandidates || [];
  const mandatoryHours = mandatory.reduce((sum, c) => sum + (c.creditHours || 0), 0);

  return (
    <div className="page-container">
      <div className="page-header acad-hero">
        <button className="button secondary" onClick={() => navigate(backTarget)}>
          {backLabel}
        </button>

        <div className="acad-hero-main">
          <span className="profile-avatar acad-avatar">
            {(student.fullName || "?").slice(0, 1)}
          </span>

          <div className="header-content">
            <h1>{isSelf ? "My Academic Record" : student.fullName}</h1>
            <p>
              {student.studentId}
              {isSelf ? ` · ${student.fullName}` : ""}
            </p>
          </div>
        </div>

        <div className="acad-facts">
          <div>
            <small>Advisor</small>
            <strong>{student.assignedAdvisor?.fullName || "Not assigned"}</strong>
          </div>
          <div>
            <small>Major</small>
            <strong>{student.major || "—"}</strong>
          </div>
          <div>
            <small>GPA</small>
            <strong>{formatGpa(student.gpa)}</strong>
          </div>
          <div>
            <small>Completed hours</small>
            <strong>{history?.completedHours ?? 0}</strong>
          </div>
          <div>
            <small>Semester</small>
            <strong>{student.currentSemester ?? "—"}</strong>
          </div>
        </div>
      </div>

      <div className="template-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? "active" : ""}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="tab-content">
        {activeTab === "history" && (
          <HistoryView history={history} />
        )}

        {activeTab === "transcript" && (
          <div className="transcript-view">
            {years.length === 0 ? (
              <p className="acad-empty">No transcript records yet.</p>
            ) : (
              <>
                <div className="transcript-controls">
                  <label htmlFor="transcript-year">Academic year</label>
                  <select
                    id="transcript-year"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                  >
                    {years.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                  <button
                    className="button primary"
                    onClick={downloadPDF}
                    disabled={!transcript || transcriptLoading}
                  >
                    Download PDF
                  </button>
                </div>

                {transcriptLoading && <p>Loading transcript...</p>}
                {transcriptError && <p className="error-message">{transcriptError}</p>}

                {transcript && !transcriptLoading && (
                  <TranscriptPaper transcript={transcript} />
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "mandatory" && !isSelf && (
          <div className="mandatory-view acad-card">
            <h2>Mandatory Course Candidates</h2>
            <p>
              Failed and unattended courses are mandatory unless an approved removal applies.
              Total: {mandatory.length} course(s), {mandatoryHours} credit hours.
            </p>
            {mandatory.length === 0 ? (
              <p className="acad-empty">No mandatory candidates found.</p>
            ) : (
              <>
                {requestingCourse && (
                  <form className="removal-request-form" onSubmit={submitRemovalRequest}>
                    <h3>Request removal: {requestingCourse.code} · {requestingCourse.name}</h3>
                    <label htmlFor="removal-reason-type">Reason category</label>
                    <select
                      id="removal-reason-type"
                      value={removalReasonType}
                      onChange={(event) => {
                        setRemovalReasonType(event.target.value);
                        setRelatedCourseCode("");
                      }}
                      required
                    >
                      <option value="">Select a reason</option>
                      {REMOVAL_REASON_TYPES.map((reason) => (
                        <option key={reason.value} value={reason.value}>{reason.label}</option>
                      ))}
                    </select>
                    {removalReasonType === "deferral_restricted_pair" && (
                      <>
                        <label htmlFor="related-course-code">Other course in the same term</label>
                        <select
                          id="related-course-code"
                          value={relatedCourseCode}
                          onChange={(event) => setRelatedCourseCode(event.target.value)}
                          required
                        >
                          <option value="">Select another remaining course</option>
                          {(history?.remaining || [])
                            .filter((course) => course.code !== requestingCourse.code)
                            .map((course) => (
                              <option key={course.code} value={course.code}>
                                {course.code} · {course.name}
                              </option>
                            ))}
                        </select>
                      </>
                    )}
                    <label htmlFor="removal-reason">Reason</label>
                    <textarea
                      id="removal-reason"
                      value={removalReason}
                      onChange={(event) => setRemovalReason(event.target.value)}
                      maxLength={1000}
                      rows={4}
                      required
                    />
                    <div className="removal-request-actions">
                      <button
                        className="button secondary"
                        type="button"
                        onClick={() => setRequestingCourse(null)}
                        disabled={submittingRemoval}
                      >
                        Cancel
                      </button>
                      <button className="button primary" type="submit" disabled={submittingRemoval}>
                        {submittingRemoval ? "Sending..." : "Submit request"}
                      </button>
                    </div>
                  </form>
                )}
                <div className="acad-table"><table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Course</th>
                    <th>Hours</th>
                    <th>Reason</th>
                    <th>Last Result</th>
                    <th>Recommended Semester</th>
                    <th>Offering Season</th>
                    <th>Prerequisites</th>
                    {mode === "advisor" && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {mandatory.map((c) => (
                    <tr key={c.code}>
                      <td>{c.code}</td>
                      <td>{c.name}</td>
                      <td>{c.creditHours}</td>
                      <td>{c.reason}</td>
                      <td>{c.lastGrade ? `${c.lastGrade} (${c.lastSession})` : "Never attended"}</td>
                      <td>{c.recommendedSemester ?? "—"}</td>
                      <td>{joinList(c.offeringSeason)}</td>
                      <td>{joinList(c.prerequisites, "None")}</td>
                      {mode === "advisor" && (
                        <td>
                          {c.removalPending ? (
                            <span>Request pending</span>
                          ) : (
                            <button
                              className="button secondary"
                              type="button"
                              onClick={() => startRemovalRequest(c)}
                            >
                              Request removal
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                </table></div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default StudentAdvisingDetails;