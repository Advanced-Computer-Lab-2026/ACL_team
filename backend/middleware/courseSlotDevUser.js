import User from "../models/User.js";

/*
| TEMPORARY, development only, for course-slot details until login
| (Requirement 1) sets req.user. Loads the active account named in
| DEV_USER_EMAIL. Does nothing when req.user is already set, in production,
| or when DEV_USER_EMAIL is empty. Mounted only on this feature's router.
*/
export default async function courseSlotDevUser(req, res, next) {
  if (req.user || process.env.NODE_ENV === "production") {
    return next();
  }

  const email = process.env.DEV_USER_EMAIL?.trim().toLowerCase();

  if (!email) {
    return next();
  }

  try {
    const user = await User.findOne({ email, active: true })
      .select("fullName email role studentType studentId")
      .lean();

    if (user) {
      req.user = user;
    }

    return next();
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      code: "COURSE_SLOTS_FAILED",
      message: "Course details could not be loaded.",
    });
  }
}
