/*
| Restricts a route to logged-in users with one of the given roles.
| Roles: "student", "advisor", "coordinator", "administrator".
|
|   router.get("/students", requireRole("coordinator", "administrator"), listStudents);
|
| With no roles, any logged-in user is allowed: requireRole()
| Errors use the { error: { code, message } } shape the student directory
| frontend reads.
*/
export default function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: {
          code: "UNAUTHENTICATED",
          message: "You need to log in first.",
        },
      });
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "You do not have access to this page.",
        },
      });
    }

    return next();
  };
}
