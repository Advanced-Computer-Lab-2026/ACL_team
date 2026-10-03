/*
| Restricts a route to logged-in users with one of the given roles.
| Roles: "student", "advisor", "coordinator", "administrator".
|
|   router.get("/students", requireRole("coordinator", "administrator"), listStudents);
|
| With no roles, any logged-in user is allowed: requireRole()
*/
export default function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        code: "UNAUTHENTICATED",
        message: "You need to log in first.",
      });
    }

    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return res.status(403).json({
        code: "FORBIDDEN",
        message: "You do not have access to this page.",
      });
    }

    return next();
  };
}
