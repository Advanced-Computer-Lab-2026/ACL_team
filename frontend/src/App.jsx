import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
} from "react-router-dom";

import Sidebar from "./components/Sidebar";
import CourseSlotDetails from "./pages/CourseSlotDetails";

function Schedule() {
  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">SPRING 2025</p>
          <h1>Schedule</h1>
          <p className="page-description">
            Your weekly class timetable
          </p>
        </div>

        <div className="week-badge">Week 07</div>
      </div>

      <div className="conflict-alert">
        <span className="conflict-dot"></span>

        <div>
          <strong>1 schedule conflict</strong>
          <p>
            HUM 110 overlaps MAT 310 on Wednesday at 11:00.
          </p>
        </div>
      </div>

      <section className="schedule-section">
        <div className="section-heading">
          <div>
            <h2>Weekly Timetable</h2>
            <p>Monday – Friday</p>
          </div>
        </div>

        <Timetable />
      </section>
    </div>
  );
}

function Timetable() {
  const times = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00"];
  const days = ["MON", "TUE", "WED", "THU", "FRI"];

  const classes = {
    "MON-09:00": {
      code: "CSE 301",
      name: "Data Structures",
      type: "cse",
    },
    "MON-10:00": {
      code: "CSE 301",
      name: "Data Structures",
      type: "cse",
    },
    "MON-11:00": {
      code: "MAT 310",
      name: "Probability Theory",
      type: "mat",
    },

    "TUE-10:00": {
      code: "MAT 204",
      name: "Linear Algebra",
      type: "mat",
    },
    "TUE-13:00": {
      code: "PHY 205",
      name: "Classical Mechanics",
      type: "phy",
    },
    "TUE-14:00": {
      code: "PHY 205",
      name: "Classical Mechanics",
      type: "phy",
    },

    "WED-09:00": {
      code: "CSE 301",
      name: "Data Structures",
      type: "cse",
    },
    "WED-10:00": {
      code: "CSE 301",
      name: "Data Structures",
      type: "cse",
    },
    "WED-11:00": {
      code: "HUM 110",
      name: "Conflict",
      type: "conflict",
    },

    "THU-10:00": {
      code: "MAT 204",
      name: "Linear Algebra",
      type: "mat",
    },
    "THU-13:00": {
      code: "PHY 205",
      name: "Classical Mechanics",
      type: "phy",
    },
    "THU-14:00": {
      code: "PHY 205",
      name: "Classical Mechanics",
      type: "phy",
    },

    "FRI-11:00": {
      code: "HUM 110",
      name: "Ethics & Society",
      type: "hum",
    },
  };

  return (
    <div className="timetable-wrapper">
      <div className="timetable">
        <div className="time-header">TIME</div>

        {days.map((day) => (
          <div className="day-header" key={day}>
            {day}
          </div>
        ))}

        {times.map((time) => (
          <div className="timetable-row" key={time}>
            <div className="time-label">
              <span>{time}</span>
            </div>

            {days.map((day) => {
              const course = classes[`${day}-${time}`];

              return (
                <div className="time-cell" key={`${day}-${time}`}>
                  {course && (
                    <div className={`course-block ${course.type}`}>
                      <strong>{course.code}</strong>
                      <span>{course.name}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="schedule-legend">
        <span><i className="legend-cse"></i>CSE</span>
        <span><i className="legend-mat"></i>MAT</span>
        <span><i className="legend-hum"></i>HUM</span>
        <span><i className="legend-phy"></i>PHY</span>
        <span><i className="legend-conflict"></i>Conflict</span>
      </div>
    </div>
  );
}

function Placeholder({ title }) {
  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">NORTHGATE UNIVERSITY</p>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="placeholder-card">
        <h2>{title}</h2>
        <p>We'll build this page next.</p>
      </div>
    </div>
  );
}

function App() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem("theme") || "light"
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  function toggleTheme() {
    setTheme((current) =>
      current === "light" ? "dark" : "light"
    );
  }

  return (
    <BrowserRouter>
      <div className="app-layout">
        <Sidebar theme={theme} toggleTheme={toggleTheme} />

        <main className="main-content">
          <Routes>
            <Route path="/" element={<Schedule />} />

            <Route
              path="/courses/:courseId"
              element={<CourseSlotDetails />}
            />

            <Route
              path="/courses"
              element={<Placeholder title="Registered Courses" />}
            />

            <Route
              path="/offerings"
              element={<Placeholder title="Course Offerings" />}
            />

            <Route
              path="/plan"
              element={<Placeholder title="Graduation Plan" />}
            />

            <Route
              path="/requests"
              element={<Placeholder title="Requests" />}
            />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;