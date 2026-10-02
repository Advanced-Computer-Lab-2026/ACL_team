import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getStudentAcademicHistory, getStudentTranscript } from "../services/advisingService";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

function StudentAdvisingDetails() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("history");
  const [history, setHistory] = useState(null);
  const [transcript, setTranscript] = useState(null);
  const [selectedYear, setSelectedYear] = useState("2025/2026");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadData() {
    try {
      setLoading(true);
      setError("");
      const data = await getStudentAcademicHistory(studentId);
      setHistory(data);
    } catch (err) {
      setError(err.message || "Failed to load academic history.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [studentId]);

  async function loadTranscript() {
    try {
      setError("");
      const data = await getStudentTranscript(studentId, selectedYear);
      setTranscript(data);
    } catch (err) {
      setError(err.message || "Failed to load transcript.");
      setTranscript(null);
    }
  }

  useEffect(() => {
    if (activeTab === "transcript") {
      loadTranscript();
    }
  }, [activeTab, selectedYear, studentId]);

  const downloadPDF = () => {
    if (!transcript) return;
    const doc = new jsPDF();

    doc.setFontSize(18);
    doc.text("Official Academic Transcript", 105, 20, { align: "center" });

    doc.setFontSize(12);
    doc.text(`Student ID: ${history?.student?.studentId || "N/A"}`, 14, 30);
    doc.text(`Name: ${history?.student?.fullName}`, 14, 37);
    doc.text(`Major: ${history?.student?.major}`, 14, 44);
    doc.text(`Academic Year: ${selectedYear}`, 14, 51);
    doc.text(`Cumulative GPA: ${history?.student?.gpa || "N/A"}`, 14, 58);

    let currentY = 65;
    const seasons = ["Winter", "Spring", "Summer", "First Makeup", "Second Makeup"];

    seasons.forEach(season => {
      const records = transcript.records[season] || [];
      if (records.length > 0) {
        doc.setFontSize(14);
        doc.text(season, 14, currentY);
        currentY += 7;

        const tableData = records.map(r => [r.code, r.name, r.grade, r.creditHours]);
        autoTable(doc, {
          startY: currentY,
          head: [['Code', 'Course Name', 'Grade', 'Hours']],
          body: tableData,
          theme: 'striped',
          headStyles: { fillColor: [41, 128, 185] }
        });

        currentY = doc.lastAutoTable.finalY + 10;
      }
    });

    doc.save(`Transcript_${history?.student?.studentId || "student"}_${selectedYear}.pdf`);
  };

  if (loading) return <div className="page-container"><p>Loading student data...</p></div>;
  if (error && !history) return <div className="page-container"><p className="error-message">{error}</p></div>;

  return (
    <div className="page-container">
      <div className="page-header">
        <button className="secondary-button" onClick={() => navigate("/advisor/students")}>
          ← Back to List
        </button>
        <div className="header-content">
          <h1>{history?.student?.fullName}</h1>
          <p>
            Advisor: {history?.student?.assignedAdvisor?.fullName || "Not Assigned"} |{" "}
            Major: {history?.student?.major} |{" "}
            GPA: {history?.student?.gpa || "N/A"} |{" "}
            Completed Hours: {history?.completedHours || 0} |{" "}
            Semester: {history?.student?.currentSemester}
          </p>
        </div>
      </div>

      <div className="tabs-container">
        <button
          className={`tab-button ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          Academic History
        </button>
        <button
          className={`tab-button ${activeTab === "transcript" ? "active" : ""}`}
          onClick={() => setActiveTab("transcript")}
        >
          Transcript
        </button>
        <button
          className={`tab-button ${activeTab === "mandatory" ? "active" : ""}`}
          onClick={() => setActiveTab("mandatory")}
        >
          Mandatory Candidates
        </button>
      </div>

      <div className="tab-content">
        {activeTab === "history" && (
          <div className="history-view">
            <section>
              <h2>Completed Courses</h2>
              <table>
                <thead>
                  <tr><th>Code</th><th>Name</th><th>Grade</th><th>Hours</th><th>Season</th><th>Year</th></tr>
                </thead>
                <tbody>
                  {history?.completed.map((c, i) => (
                    <tr key={i}><td>{c.code}</td><td>{c.name}</td><td>{c.grade}</td><td>{c.creditHours}</td><td>{c.season}</td><td>{c.year}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              <h2>Current Courses</h2>
              <table>
                <thead>
                  <tr><th>Code</th><th>Name</th><th>Hours</th><th>Season</th></tr>
                </thead>
                <tbody>
                  {history?.current.map((c, i) => (
                    <tr key={i}><td>{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td><td>{c.season}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              <h2>Remaining Courses</h2>
              <table>
                <thead>
                  <tr><th>Code</th><th>Name</th><th>Hours</th><th>Prerequisites</th><th>Offering Season</th></tr>
                </thead>
                <tbody>
                  {history?.remaining.map((c, i) => (
                    <tr key={i}><td>{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td><td>{c.prerequisites}</td><td>{c.offeringSeason}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}

        {activeTab === "transcript" && (
          <div className="transcript-view">
            <div className="transcript-controls">
              <label>Academic Year: </label>
              <select value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)}>
                <option value="2024/2025">2024/2025</option>
                <option value="2025/2026">2025/2026</option>
              </select>
              <button className="success-button" onClick={downloadPDF}>Download PDF</button>
            </div>
            {error && <p className="error-message">{error}</p>}
            {transcript && (
              <div className="transcript-paper">
                <h3>Official Transcript - {selectedYear}</h3>
                <p>Student: {history?.student?.fullName}</p>
                {Object.entries(transcript.records).map(([season, courses]) => (
                  <div key={season} className="transcript-season">
                    <h4>{season}</h4>
                    <table>
                      <thead>
                        <tr><th>Code</th><th>Name</th><th>Grade</th><th>Hours</th></tr>
                      </thead>
                      <tbody>
                        {courses.length === 0 ? (
                          <tr><td colSpan="4" style={{ textAlign: "center" }}>No records for this season.</td></tr>
                        ) : (
                          courses.map((c, i) => (
                            <tr key={i}><td>{c.code}</td><td>{c.name}</td><td>{c.grade}</td><td>{c.creditHours}</td></tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "mandatory" && (
          <div className="mandatory-view">
            <h2>Mandatory Course Candidates</h2>
            <p>These courses are required because they were failed or are unattended core requirements.</p>
            <table>
              <tbody>
                {history?.mandatoryCandidates.length === 0 ? (
                  <tr><td colSpan="2" style={{ textAlign: "center" }}>No mandatory candidates found.</td></tr>
                ) : (
                  history?.mandatoryCandidates.map((c, i) => (
                    <tr key={i}>
                      <td><strong>{c.code}</strong></td>
                      <td>{c.name} - {c.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default StudentAdvisingDetails;