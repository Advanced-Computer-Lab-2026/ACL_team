export default function requireRole(...allowedRoles) {
  return (req, res, next) => {


    if (!req.user) {
      return res.status(401).json({
        error: {
          code: "UNAUTHENTICATED",
          message: "You need to be signed in.",
        },
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message:
            "Only a coordinator or administrator can access the student directory.",
        },
      });
    }

    next();
  };
}