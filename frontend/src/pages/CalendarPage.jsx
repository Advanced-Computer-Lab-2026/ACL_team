// frontend/src/pages/CalendarPage.jsx
// Google sends the student back to /calendar after they click Allow,
// so this page must be registered at that route in App.jsx.
import CalendarSync from "../components/CalendarSync";

export default function CalendarPage() {
  return (
    <div style={{ padding: 24 }}>
      <CalendarSync />
    </div>
  );
}