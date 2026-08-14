/**
 * auth.js
 * -------
 * Three small, composable middleware functions that control who can
 * do what. This is the Node equivalent of Django's TokenAuthentication
 * + permission_classes.
 *
 *   attachUser        — reads "Authorization: Token <key>", and if the
 *                        key matches a row in `tokens`, attaches the
 *                        matching user to req.user. Never blocks the
 *                        request by itself (public GETs still work).
 *
 *   requireAuth        — blocks the request unless attachUser found a user.
 *
 *   requireAdmin        — blocks the request unless req.user.role === "admin".
 *
 * The frontend sends the header as "Authorization: Token abc123..."
 * (not "Bearer"), so we match that exact format.
 */
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");

async function attachUser(req, res, next) {
  const header = req.headers["authorization"];
  if (!header || !header.startsWith("Token ")) {
    req.user = null;
    return next();
  }

  const token = header.slice("Token ".length).trim();
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.name, u.role, u.date_joined
     FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token = ? LIMIT 1`,
    [token]
  );

  req.user = rows[0] || null;
  req.token = req.user ? token : null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) throw new ApiError(401, "Authentication credentials were not provided.");
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    throw new ApiError(403, "You do not have permission to perform this action.");
  }
  next();
}

module.exports = { attachUser, requireAuth, requireAdmin };
