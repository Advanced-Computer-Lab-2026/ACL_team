import {
  getRegisteredCourses,
  RegisteredCoursesError,
} from "../services/registeredCoursesService.js";

export async function getMyRegisteredCourses(req, res) {
  try {
    const result = await getRegisteredCourses(req.user._id);
    return res.json(result);
  } catch (error) {
    if (error instanceof RegisteredCoursesError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
      });
    }

    console.error(error);
    return res.status(500).json({
      code: "REGISTERED_COURSES_FAILED",
      message: "Registered courses could not be loaded.",
    });
  }
}
