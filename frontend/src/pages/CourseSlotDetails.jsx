import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getCourseSlots } from "../services/courseSlotService.js";
import { slotNumberTitle } from "../utils/slotLabel.js";

const COMPONENTS = ["Lecture", "Tutorial", "Lab"];

function CourseSlotDetails() {
  const { courseId } = useParams();
  const [loadedId, setLoadedId] = useState(null);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    getCourseSlots(courseId)
      .then((data) => {
        if (!cancelled) {
          setDetails(data);
          setError("");
          setLoadedId(courseId);
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setDetails(null);
          setError(
            requestError.response?.data?.message ||
              "Course details could not be loaded."
          );
          setLoadedId(courseId);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [courseId]);

  const status =
    loadedId === courseId ? (error ? "error" : "ready") : "loading";

  const termLabel = details
    ? `${details.term.season} ${details.term.academicYear}`
    : "Current term";

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{termLabel}</p>
          <h1>{details?.course.code ?? "Course details"}</h1>
          <p className="page-description">
            {details
              ? details.course.name
              : "Assigned lecture, tutorial and lab for this registered course."}
          </p>
        </div>
      </div>

      {status === "loading" && (
        <p className="slot-message" role="status">
          Loading course details...
        </p>
      )}

      {status === "error" && (
        <p className="slot-message slot-error" role="alert">
          {error}
        </p>
      )}

      {status === "ready" && (
        <div className="slot-components">
          {COMPONENTS.map((type) => {
            const component = details.components[type];

            return (
              <section className="slot-card" key={type}>
                <h2>{type}</h2>

                {component.slots.length > 0 ? (
                  <ul className="slot-list">
                    {component.slots.map((slot) => (
                      <li key={slot.id}>
                        <strong>{slotNumberTitle(slot.type, slot.groupNumber)}</strong>
                        <span>{slot.day}</span>
                        <span>
                          {slot.startTime}–{slot.endTime}
                        </span>
                        <span>{slot.room}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="slot-empty">
                    {component.expected
                      ? "Not assigned yet."
                      : `This course has no ${type.toLowerCase()}.`}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default CourseSlotDetails;
