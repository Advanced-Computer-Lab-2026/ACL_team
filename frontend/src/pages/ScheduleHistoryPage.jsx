import ScheduleHistoryTable from '../components/ScheduleHistoryTable.jsx'
import '../styles/schedule-history.css'

export default function ScheduleHistoryPage() {
  return (
    <div className="schedule-history-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">SCHEDULING</p>
          <h1>History Schedules</h1>
          <p className="page-description">
            Review processed and reopened advising-student schedules.
          </p>
        </div>
      </header>
      <ScheduleHistoryTable />
    </div>
  )
}