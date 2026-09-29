import User from "../models/User.js";

/*
| TEMPORARY, development only. Stands in for login (Requirement 1) by
| loading the active seeded account named in DEV_USER_EMAIL. It does nothing
| when req.user is already set, in production, or when DEV_USER_EMAIL is
| empty. Remove this file and its router.use() line once real
| authentication sets req.user.
*/
export default async function devCurrentUser(req, res, next) {
  const email = process.env.DEV_USER_EMAIL?.trim().toLowerCase();

  if (req.user || process.env.NODE_ENV === "production" || !email) {
    return next();
  }

  try {
    const user = await User.findOne({ email, active: true })
      .select("fullName email role studentType studentId inAdvisingSystem")
      .lean();

    if (user) {
      req.user = user;
    }

    return next();
  } catch (error) {
    return next(error);
  }
}
