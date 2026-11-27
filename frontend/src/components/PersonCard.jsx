/*
| One way to show a person on every page: a single light card with the initial, the name, the email and one
| quiet line under them, and below that the details as bold labels over soft values. It is the same card as
| the Student Directory's "View details", so no page uses a dark banner or a set of separate cards.
|
|   <PersonCard name email line side facts={[["Major", "CS"], ["Advisor", "Sara", "sara@guc.edu.eg"]]}>
|     more sections (<div className="sd-section">...</div>)
|   </PersonCard>
*/

const present = (value) => value !== null && value !== undefined && String(value).trim() !== "";

// A grid of labelled values: [label, value, optional small note]
export function FactsGrid({ items }) {
  const shown = items.filter((item) => item && present(item[1]));

  if (shown.length === 0) return null;

  return (
    <div className="sd-facts">
      {shown.map(([label, value, note]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{value}</strong>
          {present(note) && <em>{note}</em>}
        </div>
      ))}
    </div>
  );
}

export default function PersonCard({ name, email, line, side, facts = [], factsTitle = "Details", children }) {
  const initial = String(name || "?").trim().slice(0, 1).toUpperCase();
  const hasFacts = facts.some((item) => item && present(item[1]));

  return (
    <section className="sd-card">
      <header className="sd-head">
        <span className="sd-avatar" aria-hidden="true">
          {initial}
        </span>

        <div className="sd-id">
          <h2>{name}</h2>
          {present(email) && <p>{email}</p>}
          {present(line) && <p className="sd-line">{line}</p>}
        </div>

        {side && <div className="sd-head-side">{side}</div>}
      </header>

      {(hasFacts || children) && (
      <div className="sd-body">
        {hasFacts && (
          <div className="sd-section">
            <h2>{factsTitle}</h2>
            <FactsGrid items={facts} />
          </div>
        )}

        {children}
      </div>
      )}
    </section>
  );
}
