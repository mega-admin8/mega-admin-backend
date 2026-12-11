// const jwt = require("jsonwebtoken");
// const pool = require("../db"); // Make sure to import your DB pool

// module.exports = async function (req, res, next) {
//   // Get token from header
//   const token = req.header("x-auth-token") || req.header("Authorization")?.split(" ")[1];

//   if (!token) {
//     return res.status(401).json({ error: "No token, authorization denied" });
//   }

//   try {
//     // Verify token
//     const decoded = jwt.verify(token, process.env.JWT_SECRET);
//     req.user = decoded;

//     // --- NEW: THE KILL SWITCH ---
//     // Check if the user is suspended or deleted in the database
//     const userCheck = await pool.query(
//       "SELECT is_suspended, is_deleted FROM users WHERE id = $1", 
//       [req.user.id]
//     );

//     if (userCheck.rows.length === 0 || userCheck.rows[0].is_deleted) {
//       return res.status(401).json({ error: "User account no longer exists." });
//     }

//     if (userCheck.rows[0].is_suspended) {
//       return res.status(403).json({ 
//         error: "ACCOUNT_SUSPENDED", 
//         message: "Your account has been suspended by the administrator." 
//       });
//     }
//     // ----------------------------

//     next();
//   } catch (err) {
//     res.status(401).json({ error: "Token is not valid" });
//   }
// };






const jwt = require("jsonwebtoken");
const pool = require("../db");

module.exports = async function (req, res, next) {
  const authHeader = req.header("Authorization");
  const token =
    req.header("x-auth-token") ||
    (authHeader?.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : authHeader);

  if (!token || token === "null" || token === "undefined") {
    console.warn("Auth failed: No token provided for", req.originalUrl);
    return res.status(401).json({ error: "No token, authorization denied" });
  }

  // 1. Verify JWT separately so DB errors don't look like invalid tokens
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    console.error("JWT Verify Error:", err.message);
    return res.status(401).json({ error: "Token is not valid" });
  }

  // Handle { id }, { userId }, or { user: { id } } token payloads
  const userId = decoded.id ?? decoded.userId ?? decoded.user?.id;
  req.user = { ...decoded, id: userId };

  if (!userId) {
    console.error("Auth failed: JWT payload missing user ID:", decoded);
    return res.status(401).json({ error: "Invalid token payload" });
  }

  // 2. Kill switch in its own try/catch (DB errors now return 500 + log cleanly)
  try {
    const userCheck = await pool.query(
      "SELECT is_suspended, is_deleted FROM users WHERE id = $1",
      [userId]
    );

    if (userCheck.rows.length === 0 || userCheck.rows[0].is_deleted) {
      console.warn("Auth failed: User not found or deleted. ID:", userId);
      return res.status(401).json({ error: "User account no longer exists." });
    }

    if (userCheck.rows[0].is_suspended) {
      return res.status(403).json({
        error: "ACCOUNT_SUSPENDED",
        message: "Your account has been suspended by the administrator.",
      });
    }

    next();
  } catch (dbErr) {
    console.error("Auth Middleware DB Error:", dbErr.message);
    return res
      .status(500)
      .json({ error: "Server error during authentication check." });
  }
};