import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Eye, Search, SearchX, SlidersHorizontal, X } from "lucide-react";

import Pager, { usePaged } from "../components/Pager.jsx";

import { getStudents } from "../services/studentManagementService.js";

function StudentDirectory() {
  const navigate = useNavigate();

  const [students, setStudents] = useState([]);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [filters, setFilters] = useState({
    q: "",
    studentType: "",
    advisorId: "",
    major: "",
    currentSemester: "",
    academicStanding: "",
    workflowStatus: "",
    blockingStep: "",
    accountStatus: "",
  });

  const [advisors, setAdvisors] = useState([]);
  const [showMore, setShowMore] = useState(false);

  async function loadStudents(filtersToUse = filters) {
  try {
    setLoading(true);
    setError("");

    const data = await getStudents(filtersToUse);

    setStudents(data.students || []);
    setTotal(data.total || 0);

    const uniqueAdvisors = (data.students || [])
      .filter((student) => student.assignedAdvisor)
      .map((student) => student.assignedAdvisor)
      .filter(
        (advisor, index, array) =>
          array.findIndex((item) => item.id === advisor.id) === index
      );

    setAdvisors(uniqueAdvisors);
  } catch (err) {
    setError(err.message || "Failed to load students.");
  } finally {
    setLoading(false);
  }
}

  useEffect(() => {
    loadStudents();
  }, []);

  async function handleFilterChange(event) {
  const { name, value } = event.target;

  const updatedFilters = {
    ...filters,
    [name]: value,
  };

  setFilters(updatedFilters);

  await loadStudents(updatedFilters);
}

  function handleSearch(event) {
    event.preventDefault();
    loadStudents();
  }

  async function clearFilters() {
  const emptyFilters = {
    q: "",
    studentType: "",
    advisorId: "",
    major: "",
    currentSemester: "",
    academicStanding: "",
    workflowStatus: "",
    blockingStep: "",
    accountStatus: "",
  };

  setFilters(emptyFilters);

  await loadStudents(emptyFilters);
}

  function getStatusClass(status) {
    if (!status) {
      return "";
    }

    return status
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/_/g, "-");
  }

  // A page at a time, so the page stays short. A new search or filter starts again at page 1.
  const paged = usePaged(students, 10, students);

  return (
    <div className="student-directory-page">
      <div className="student-directory-header">
        <div>
          <p className="eyebrow">COORDINATOR / ADMINISTRATOR</p>
          <h1>Student Management</h1>
          <p>
            View, search, and filter all normal and advising students.
          </p>
        </div>

        <div className="student-directory-count">
          {total} student{total !== 1 ? "s" : ""}
        </div>
      </div>

      <form
        className="student-directory-filters"
        onSubmit={handleSearch}
      >
        <div className="search-row">
          <div className="search-field">
            <Search size={18} />
            <input
              type="text"
              name="q"
              value={filters.q}
              onChange={handleFilterChange}
              placeholder="Search by student ID, name, or GUC email..."
            />
          </div>

          <button type="submit">
            Search
          </button>

          <button
            type="button"
            onClick={() => setShowMore((value) => !value)}
            className="button secondary"
            aria-expanded={showMore}
          >
            <SlidersHorizontal size={16} />
            {showMore ? "Fewer filters" : "More filters"}
            <ChevronDown size={16} className={showMore ? "flip" : ""} />
          </button>

          {Object.values(filters).some(Boolean) && (
            <button
              type="button"
              onClick={clearFilters}
              className="button secondary"
            >
              <X size={16} /> Clear
            </button>
          )}
        </div>

        <div className="filter-grid">
          <select
            name="studentType"
            value={filters.studentType}
            onChange={handleFilterChange}
          >
            <option value="">All Student Types</option>
            <option value="normal">Normal</option>
            <option value="advising">Advising</option>
          </select>

          <select
            name="advisorId"
            value={filters.advisorId}
            onChange={handleFilterChange}
          >
            <option value="">All Advisors</option>
            <option value="unassigned">No Advisor</option>

            {advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.fullName}
              </option>
            ))}
          </select>

          <select
            name="major"
            value={filters.major}
            onChange={handleFilterChange}
          >
            
          <option value="">All Majors</option>

<option value="CS">
  Computer Science
</option>

<option value="DMET">
  DMET
</option>
           
          </select>

          {showMore && (
            <>
          <select
            name="currentSemester"
            value={filters.currentSemester}
            onChange={handleFilterChange}
          >
            <option value="">All Semesters</option>

            {Array.from({ length: 10 }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                Semester {index + 1}
              </option>
            ))}
          </select>

          <select
            name="academicStanding"
            value={filters.academicStanding}
            onChange={handleFilterChange}
          >
          <option value="">All Academic Standing</option>
<option value="Good Academic Standing">
  Good Academic Standing
</option>
<option value="Probation">
  Probation
</option>
            
          </select>

          <select
            name="workflowStatus"
            value={filters.workflowStatus}
            onChange={handleFilterChange}
          >
       <option value="">All Workflow Statuses</option>

<option value="Schedule Assigned">
  Schedule Assigned
</option>

<option value="Swap Request Open">
  Swap Request Open
</option>

<option value="Swap Completed">
  Swap Completed
</option>

<option value="Swap Withdrawn">
  Swap Withdrawn
</option>

<option value="Swap Expired">
  Swap Expired
</option>

<option value="Not Started">
  Not Started
</option>

<option value="Draft">
  Draft
</option>

<option value="Ready for Student Review">
  Ready for Student Review
</option>

<option value="Change Request Pending">
  Change Request Pending
</option>

<option value="Pending Approval">
  Pending Approval
</option>

<option value="Awaiting Payment Choice">
  Awaiting Payment Choice
</option>

<option value="Deferred to Next Installment">
  Deferred to Next Installment
</option>

<option value="Ready to Process">
  Ready to Process
</option>

<option value="Processed">
  Processed
</option>

<option value="Reopened">
  Reopened
</option>
          </select>

          <select
            name="blockingStep"
            value={filters.blockingStep}
            onChange={handleFilterChange}
          >
            <option value="">All Blocking Steps</option>
            <option value="Course Selection">
              Course Selection
            </option>
            <option value="Advisor Assignment">
              Advisor Assignment
            </option>
            <option value="Registration">
              Registration
            </option>
            <option value="Payment">Payment</option>
          </select>

          <select
            name="accountStatus"
            value={filters.accountStatus}
            onChange={handleFilterChange}
          >
            <option value="">All Account Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
            </>
          )}
        </div>
      </form>

      {error && (
        <div className="student-directory-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="student-directory-loading">
          Loading students...
        </div>
      ) : students.length === 0 ? (
        <div className="student-directory-empty" role="status">
          <SearchX size={30} aria-hidden="true" />
          <strong>No students match these filters</strong>
          <p>Try a different search, or clear the filters to see everyone.</p>
        </div>
      ) : (
        <>
        <div className="student-table-container">
          <table className="student-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Type</th>
                <th>Advisor</th>
                <th>Workflow</th>
                <th>
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>

            <tbody>
              {paged.rows.map((student) => (
                <tr key={student.id}>
                  <td>
                    <div className="student-cell">
                      <span className="student-avatar">{(student.fullName || "?").slice(0, 1)}</span>

                      <div>
                        <div className="student-name">
                          {student.fullName}
                          {String(student.accountStatus || "").toLowerCase() !== "active" && (
                            <span className={`status-badge ${getStatusClass(student.accountStatus)} student-flag`}>
                              {student.accountStatus}
                            </span>
                          )}
                        </div>
                        <div className="student-email">{student.email}</div>
                        <small>
                          {student.studentId}
                          {student.major ? ` · ${student.major}` : ""}
                          {student.currentSemester ? ` · Semester ${student.currentSemester}` : ""}
                        </small>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span className={`status-badge ${getStatusClass(student.studentType)}`}>{student.studentType}</span>
                  </td>

                  <td>
                    {student.assignedAdvisor ? (
                      <div>
                        <div>{student.assignedAdvisor.fullName}</div>
                        <small>{student.assignedAdvisor.email}</small>
                      </div>
                    ) : (
                      <span className="student-muted">Unassigned</span>
                    )}
                  </td>

                  <td>
                    <span className={`status-badge ${getStatusClass(student.workflowStatus)}`}>
                      {student.workflowStatus || "—"}
                    </span>
                    {student.blockingStep && <small className="student-step">Next: {student.blockingStep}</small>}
                    {student.lastUpdateTime && (
                      <small className="student-date">
                        Updated{" "}
                        {new Date(student.lastUpdateTime).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </small>
                    )}
                  </td>

                  <td>
                    <button
                      type="button"
                      className="icon-action"
                      title="View details"
                      aria-label={`View details of ${student.fullName}`}
                      onClick={() => navigate(`/students/${student.studentId}`)}
                    >
                      <Eye size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pager paged={paged} noun="students" />
        </>
      )}
    </div>
  );
}

export default StudentDirectory;