import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  getStudentAcademicHistory,
  getStudentYears,
  getStudentTranscript,
  getMyAcademicHistory,
  getMyYears,
  getMyTranscript,
} from "../services/advisingService";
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
function StudentAdvisingDetails({ mode = "advisor", initialTab = "history" }) {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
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

  const tabs = [
    { id: "history", label: "Academic History" },
    { id: "transcript", label: "Transcript" },
    ...(isSelf ? [] : [{ id: "mandatory", label: "Mandatory Candidates" }]),
  ];

  if (loading) {
    return (
      <div className="page-container">
        <p>Loading academic information...</p>
      </div>
    );
  }

  if (pageError) {
    return (
      <div className="page-container">
        <button className="secondary-button" onClick={() => navigate(backTarget)}>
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
      <div className="page-header">
        <button className="secondary-button" onClick={() => navigate(backTarget)}>
          {backLabel}
        </button>
        <div className="header-content">
          <h1>{isSelf ? "My Academic Record" : student.fullName}</h1>
          <p>
            {student.studentId} | {student.fullName}
          </p>
          <p>
            Advisor: {student.assignedAdvisor?.fullName || "Not assigned"} |{" "}
            Major: {student.major || "—"} |{" "}
            GPA: {formatGpa(student.gpa)} |{" "}
            Completed Hours: {history?.completedHours ?? 0} |{" "}
            Current Semester: {student.currentSemester ?? "—"}
          </p>
        </div>
      </div>

      <div className="tabs-container">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`tab-button ${activeTab === tab.id ? "active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="tab-content">
        {activeTab === "history" && (
          <div className="history-view">
            <section>
              <h2>Completed Courses</h2>
              {history.completed.length === 0 ? (
                <p>No completed courses yet.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Course</th>
                      <th>Grade</th>
                      <th>Hours</th>
                      <th>Season</th>
                      <th>Year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.completed.map((c) => (
                      <tr key={c.code}>
                        <td>{c.code}</td>
                        <td>{c.name}</td>
                        <td>{c.grade}</td>
                        <td>{c.creditHours}</td>
                        <td>{c.season}</td>
                        <td>{c.year}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section>
              <h2>Current Courses</h2>
              {history.current.length === 0 ? (
                <p>No courses in progress.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Course</th>
                      <th>Hours</th>
                      <th>Season</th>
                      <th>Year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.current.map((c) => (
                      <tr key={c.code}>
                        <td>{c.code}</td>
                        <td>{c.name}</td>
                        <td>{c.creditHours}</td>
                        <td>{c.season}</td>
                        <td>{c.year}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section>
              <h2>Remaining Courses</h2>
              {history.remaining.length === 0 ? (
                <p>No remaining courses.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Course</th>
                      <th>Hours</th>
                      <th>Prerequisites</th>
                      <th>Offering Season</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.remaining.map((c) => (
                      <tr key={c.code}>
                        <td>{c.code}</td>
                        <td>{c.name}</td>
                        <td>{c.creditHours}</td>
                        <td>{joinList(c.prerequisites, "None")}</td>
                        <td>{joinList(c.offeringSeason)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}

        {activeTab === "transcript" && (
          <div className="transcript-view">
            {years.length === 0 ? (
              <p>No transcript records yet.</p>
            ) : (
              <>
                <div className="transcript-controls">
                  <label htmlFor="transcript-year">Academic Year: </label>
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
                    className="success-button"
                    onClick={downloadPDF}
                    disabled={!transcript || transcriptLoading}
                  >
                    Download PDF
                  </button>
                </div>

                {transcriptLoading && <p>Loading transcript...</p>}
                {transcriptError && <p className="error-message">{transcriptError}</p>}

                {transcript && !transcriptLoading && (
                  <div className="transcript-paper">
                    <h3>Transcript – {transcript.year}</h3>
                    {transcript.sessions.map((session) => (
                      <div key={session.season} className="transcript-season">
                        <h4>
                          {session.season}
                          {session.gpa !== null && ` (Session GPA: ${formatGpa(session.gpa)})`}
                        </h4>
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
                            {session.courses.map((c, i) => (
                              <tr key={`${c.code}-${i}`}>
                                <td>{c.code}</td>
                                <td>{c.name}</td>
                                <td>{c.creditHours}</td>
                                <td>{c.grade}</td>
                                <td>{c.gradePoints ?? "-"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "mandatory" && !isSelf && (
          <div className="mandatory-view">
            <h2>Mandatory Course Candidates</h2>
            <p>
              Failed and unattended courses are mandatory unless an approved removal applies.
              Total: {mandatory.length} course(s), {mandatoryHours} credit hours.
            </p>
            {mandatory.length === 0 ? (
              <p>No mandatory candidates found.</p>
            ) : (
              <table>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default StudentAdvisingDetails;