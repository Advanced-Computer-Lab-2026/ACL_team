export default function requireUser(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: "UNAUTHENTICATED",
      message: "You need to be signed in to view schedules.",
    });
  }

  return next();
}
