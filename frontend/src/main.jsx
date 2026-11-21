import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./polish.css";
import "./glass.css";
import "./consistency.css";
import "./styles/ui-fixes.css";
import "./styles/request-pages.css";
import "./styles/alerts.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);