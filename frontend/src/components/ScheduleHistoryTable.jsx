import { useEffect, useState } from 'react'

import {
  exportScheduleHistory,
  fetchScheduleHistory,
} from '../services/scheduleHistory.js'

function formatDate(value) {
  return new Date(value).toLocaleString()
}

function errorMessage(error, fallback) {
  return error?.response?.data?.message || fallback
}

export default function ScheduleHistoryTable({ studentUserId, embedded = false }) {
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const dateRangeInvalid = Boolean(from && to && from > to)

  // Wait until the user stops typing before searching
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400)
    return () => clearTimeout(timer)
  }, [search])

  // These are the exact filters the table shows AND the export uses (Req 126)
  const filters = {
    student: studentUserId,
    action,
    from,
    to,
    q: debouncedSearch,
  }

  useEffect(() => {
    if (dateRangeInvalid) {
      setError('"From" date must not be after "To" date.')
      setEntries([])
      setLoading(false)
      return undefined
    }

    // Ignore answers from older requests that finish late
    let ignore = false
    setLoading(true)
    setError('')

    fetchScheduleHistory({
      student: studentUserId,
      action,
      from,
      to,
      q: debouncedSearch,
    })
      .then((result) => {
        if (!ignore) setEntries(result)
      })
      .catch((err) => {
        if (!ignore) {
          setError(errorMessage(err, 'Could not load the schedule history.'))
          setEntries([])
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [studentUserId, action, from, to, debouncedSearch, dateRangeInvalid])

  function clearFilters() {
    setAction('')
    setFrom('')
    setTo('')
    setSearch('')
    setDebouncedSearch('')
  }

  async function handleExport() {
    setExporting(true)
    setError('')
    try {
      await exportScheduleHistory(filters)
    } catch (err) {
      setError('Could not export the schedule history. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  const hasFilters = Boolean(action || from || to || search)

  return (
    <section className="courses-panel schedule-history-panel" aria-label="Schedule history">
      <div className="schedule-history-toolbar">
        <div className="schedule-history-filters">
          <label className="schedule-history-filter">
            Action
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All actions</option>
              <option value="Processed">Processed</option>
              <option value="Reopened">Reopened</option>
            </select>
          </label>

          <label className="schedule-history-filter">
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>

          <label className="schedule-history-filter">
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>

          {!embedded && (
            <label className="schedule-history-filter schedule-history-search">
              Search
              <input
                type="search"
                placeholder="Student ID, staff name or email"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="schedule-history-actions">
          <button type="button" className="button secondary" onClick={clearFilters} disabled={!hasFilters}>
            Clear filters
          </button>

          <button
            type="button"
            className="button primary"
            onClick={handleExport}
            disabled={exporting || loading || dateRangeInvalid || entries.length === 0}
          >
            {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {error && <p className="courses-message courses-error" role="alert">{error}</p>}

      {loading ? (
        <p className="courses-message" role="status">Loading schedule history...</p>
      ) : entries.length === 0 && !error ? (
        <div className="schedule-history-empty">
          {hasFilters
            ? 'No history entries match your filters.'
            : 'No schedules have been processed or reopened yet.'}
        </div>
      ) : (
        entries.length > 0 && (
          <div className="schedule-history-table-wrap">
            <table className="schedule-history-table">
              <thead>
                <tr>
                  {!embedded && <th>Student ID</th>}
                  {!embedded && <th>Student</th>}
                  <th>Action</th>
                  <th>Version</th>
                  <th>Staff member</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Date and time</th>
                  <th>Reopening reason</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry._id}>
                    {!embedded && <td>{entry.studentId}</td>}
                    {!embedded && <td>{entry.studentName}</td>}
                    <td>
                      <span className={`schedule-history-badge ${entry.action === 'Processed' ? 'processed' : 'reopened'}`}>
                        {entry.action}
                      </span>
                    </td>
                    <td>{entry.scheduleVersion}</td>
                    <td>{entry.staffName}</td>
                    <td>{entry.staffEmail}</td>
                    <td>{entry.staffRole}</td>
                    <td>{formatDate(entry.createdAt)}</td>
                    <td>{entry.reason || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  )
}