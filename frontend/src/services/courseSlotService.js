import api from "./api.js";

export function getCourseSlots(courseId) {
  return api
    .get(`/registered-courses/${encodeURIComponent(courseId)}/slots`)
    .then((response) => response.data);
}
