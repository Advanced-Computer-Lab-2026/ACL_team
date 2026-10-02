import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getAdvisorStudents } from "../services/advisingService";

function AdvisorStudents() {
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState({
    advisorId: "",
    major: "",
    advisingReason: "",
    scheduleStatus: "",
    pendingRequestType: "",
  });

  async function loadStudents() {
    try {
      setLoading(true);
      setError("");
      const data = await getAdvisorStudents(searchQuery, filters);
      setStudents(data.students);
    } catch (err) {
      setError(err.message || "Failed to load advising students.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStudents();
  }, [searchQuery, filters]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters(prev => ({ ...prev, [name]: value }));
  };

  if (loading) return <div className="page-container"><p>Loading students...</p></div>;
  if (error) return <div className="page-container"><p className="error-message">{error}</p></div>;

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>Advising Students</h1>
      </div>

      <div className="filters-section">
        <div className="search-box">
          <input 
            type="text" 
            placeholder="Search by ID, Name, or Email..." 
            value={searchQuery} 
            onChange={(e) => setSearchQuery(e.target.value)} 
          />
        </div>
        <div className="filter-grid">
          <select name="major" value={filters.major} onChange={handleFilterChange}>
            <option value="">All Majors</option>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </select>
          <select name="advisingReason" value={filters.advisingReason} onChange={handleFilterChange}>
            <option value="">All Reasons</option>
            <option value="probation">Probation</option>
            <option value="unattended">Unattended Courses</option>
            <option value="failed">Failed Courses</option>
          </select>
          <select name="scheduleStatus" value={filters.scheduleStatus} onChange={handleFilterChange}>
            <option value="">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Processed">Processed</option>
          </select>
        </div>
      </div>

      <div className="student-list-table">
        <table>
          <thead>
            <tr>
              <th>Student ID</th>
              <th>Full Name</th>
              <th>Assigned Advisor</th>
              <th>Workflow Status</th>
              <th>Blocking Step</th>
              <th>Last Update</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {students.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: "center" }}>No advising students found.</td></tr>
            ) : (
              students.map(student => (
                <tr key={student._id}>
                  <td>{student.studentId}</td>
                  <td>{student.fullName}</td>
                  <td>{student.assignedAdvisor?.fullName || "Unassigned"}</td>
                  <td>{student.workflowStatus || "—"}</td>
                  <td>{student.blockingStep || "—"}</td>
                  <td>{student.lastUpdateTime ? new Date(student.lastUpdateTime).toLocaleDateString() : "—"}</td>
                  <td>
                    <button 
                      className="secondary-button" 
                      onClick={() => navigate(`/students/${student._id}/advising`)}
                    >
                      View Details
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdvisorStudents;
