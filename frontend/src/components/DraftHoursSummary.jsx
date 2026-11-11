/*
 * Requirement 73: selected, allowed, extra and remaining credit hours of the
 * draft. Approved extra hours are the ones paid for or put on the next
 * installment (Requirements 91-92); any other extra hours still need approval.
 */
function DraftHoursSummary({ hours }) {
  return (
    <div className="advising-summary-grid draft-hours">
      <div>
        <small>Selected hours</small>
        <strong>{hours.selectedHours}</strong>
        <span>
          {hours.mandatoryHours} mandatory · {hours.otherHours} other
        </span>
      </div>
      <div>
        <small>Allowed hours</small>
        <strong>{hours.allowedHours}</strong>
        {hours.bachelorProject && <span>Courses with the bachelor project are extra hours</span>}
        {hours.approvedExtraHours > 0 && <span>+ {hours.approvedExtraHours} approved extra</span>}
      </div>
      <div>
        <small>Extra hours</small>
        <strong>{hours.extraHours}</strong>
        {hours.unapprovedExtraHours > 0 && (
          <span className="error-message">{hours.unapprovedExtraHours} not approved</span>
        )}
      </div>
      <div>
        <small>Remaining hours</small>
        <strong>{hours.remainingHours}</strong>
      </div>
    </div>
  );
}

export default DraftHoursSummary;
