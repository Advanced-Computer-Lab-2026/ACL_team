import {
  CourseSlotError,
  getAssignedCourseSlots,
} from "../services/courseSlotService.js";

export async function getCourseSlots(req, res) {
  try {
    const details = await getAssignedCourseSlots(
      req.user._id,
      req.params.courseId
    );

    return res.json(details);
  } catch (error) {
    if (error instanceof CourseSlotError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
      });
    }

    console.error(error);
    return res.status(500).json({
      code: "COURSE_SLOTS_FAILED",
      message: "Course details could not be loaded.",
    });
  }
}
