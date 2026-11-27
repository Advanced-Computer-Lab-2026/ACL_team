import { useEffect, useState } from 'react'
import { Download, History, Search, SearchX } from 'lucide-react'
import '../styles/schedule-history.css'

import {
  exportScheduleHistory,
  fetchScheduleHistory,
} from '../services/scheduleHistory.js'
import Pager, { usePaged } from './Pager.jsx'

function formatDate(value) {
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  })
}

function errorMessage(error, fallback) {
  return error?.response?.data?.message || fallback
}

// canExport: an advisor sees one student's history but cannot export it, so the button is not shown to them
export default function ScheduleHistoryTable({ studentUserId, embedded = false, canExport = true }) {
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  // A page at a time; a new filter or search starts again at page 1
  const paged = usePaged(entries, 10, entries)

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
      <div className="sh-toolbar">
        <div className="sh-segment" role="group" aria-label="Filter by action">
          {[['', 'All'], ['Processed', 'Processed'], ['Reopened', 'Reopened']].map(([value, label]) => (
            <button
              key={label}
              type="button"
              className={action === value ? 'on' : ''}
              aria-pressed={action === value}
              onClick={() => setAction(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="sh-dates">
          <label>
            <span>From</span>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>

          <label>
            <span>To</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>

        {!embedded && (
          <label className="sh-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search student ID, staff name or email"
              aria-label="Search the history"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        )}

        <div className="sh-actions">
          {hasFilters && (
            <button type="button" className="sh-link" onClick={clearFilters}>
              Clear filters
            </button>
          )}

          {canExport && (
          <button
            type="button"
            className="button secondary"
            onClick={handleExport}
            disabled={exporting || loading || dateRangeInvalid || entries.length === 0}
            title={entries.length === 0 ? 'There is nothing to export for these filters.' : 'Download what is shown as CSV'}
          >
            <Download size={16} aria-hidden="true" /> {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
          )}
        </div>
      </div>

      {error && <p className="courses-message courses-error" role="alert">{error}</p>}

      {loading ? (
        <p className="courses-message" role="status">Loading schedule history...</p>
      ) : entries.length === 0 && !error ? (
        <div className="sh-empty" role="status">
          {hasFilters ? <SearchX size={30} aria-hidden="true" /> : <History size={30} aria-hidden="true" />}

          <strong>{hasFilters ? 'Nothing matches these filters' : 'No history yet'}</strong>

          <p>
            {hasFilters
              ? 'Try a wider date range or another action, or clear the filters to see every entry.'
              : 'An entry appears here each time an advising schedule is processed or reopened.'}
          </p>

          {hasFilters && (
            <button type="button" className="button secondary" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      ) : (
        entries.length > 0 && (
          <div className="schedule-history-table-wrap">
            <table className="schedule-history-table">
              <thead>
                <tr>
                  {!embedded && <th>Student</th>}
                  <th>Action</th>
                  <th>Staff member</th>
                  <th>Date and time</th>
                  <th>Reopening reason</th>
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((entry) => (
                  <tr key={entry._id}>
                    {!embedded && (
                      <td>
                        <strong>{entry.studentName}</strong>
                        <small>{entry.studentId}</small>
                      </td>
                    )}
                    <td>
                      <span className={`schedule-history-badge ${entry.action === 'Processed' ? 'processed' : 'reopened'}`}>
                        {entry.action}
                      </span>
                      <small>Version {entry.scheduleVersion}</small>
                    </td>
                    <td>
                      <strong>{entry.staffName}</strong>
                      <small>
                        {entry.staffRole} · {entry.staffEmail}
                      </small>
                    </td>
                    <td className="sh-date">{formatDate(entry.createdAt)}</td>
                    <td className="sh-reason" title={entry.reason || undefined}>
                      {entry.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      <Pager paged={paged} noun="entries" />
    </section>
  )
}
