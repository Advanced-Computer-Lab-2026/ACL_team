import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

// Pages that are a starting point: there is nothing to go back to
const HOME_PATHS = ["/", "/dashboard"];

/*
| One "Back" button at the top of every page, so nobody has to use the browser's back button.
| It goes one step back inside the app, or to the dashboard when the page was opened directly.
| It is hidden on the dashboard. No page has its own "Back to ..." link any more.
*/
export default function PageBack() {
  const location = useLocation();
  const navigate = useNavigate();

  if (HOME_PATHS.includes(location.pathname)) return null;

  // React Router keeps the position in the history; 0 means this is the first page opened
  const canGoBack = (window.history.state?.idx ?? 0) > 0;

  function goBack() {
    if (canGoBack) navigate(-1);
    else navigate("/dashboard");
  }

  return (
    <button type="button" className="page-back" data-page-back onClick={goBack}>
      <ArrowLeft size={16} aria-hidden="true" />
      {canGoBack ? "Back" : "Back to dashboard"}
    </button>
  );
}
