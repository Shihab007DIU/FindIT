/**
 * authController.js
 * -----------------
 * Handles account creation and login. Passwords are never stored in
 * plain text — bcrypt turns them into a one-way hash before saving.
 *
 * Login "sessions" are just a random 40-character token stored in the
 * `tokens` table (one per user). The frontend stores this token and
 * sends it back as "Authorization: Token <token>" on every request
 * after that — see middleware/auth.js.
 */
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { serializeUser } = require("../serializers/userSerializer");

function generateToken() {
  return crypto.randomBytes(20).toString("hex"); // 40 hex characters
}

// Creates (or replaces) the one login token a user is allowed to have.
async function issueToken(userId) {
  const token = generateToken();
  await pool.query(
    `INSERT INTO tokens (token, user_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE token = VALUES(token), created_at = CURRENT_TIMESTAMP`,
    [token, userId]
  );
  return token;
}

// POST /api/auth/register/
const register = asyncHandler(async (req, res) => {
  const { name = "", email, password, role = "student" } = req.body;

  if (!email || !password) {
    throw new ApiError(400, null, { detail: "Email and password are required." });
  }
  if (!["student", "admin"].includes(role)) {
    throw new ApiError(400, null, { role: "Invalid account type." });
  }
  if (password.length < 4) {
    throw new ApiError(400, null, { password: "This password is too short. It must contain at least 4 characters." });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [normalizedEmail]);
  if (existing.length) {
    throw new ApiError(400, null, { email: "An account with that email already exists." });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const [result] = await pool.query(
    "INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)",
    [normalizedEmail, passwordHash, name, role]
  );

  const [[user]] = await pool.query("SELECT id, email, name, role, date_joined FROM users WHERE id = ?", [result.insertId]);
  const token = await issueToken(user.id);

  res.status(201).json({ token, user: serializeUser(user) });
});

// POST /api/auth/login/
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    throw new ApiError(400, null, { detail: "Email and password are required." });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [rows] = await pool.query("SELECT * FROM users WHERE email = ?", [normalizedEmail]);
  const user = rows[0];

  const passwordMatches = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !passwordMatches) {
    throw new ApiError(400, null, { detail: "No account matches that email and password." });
  }

  const token = await issueToken(user.id);
  res.json({ token, user: serializeUser(user) });
});

// POST /api/auth/logout/
const logout = asyncHandler(async (req, res) => {
  await pool.query("DELETE FROM tokens WHERE user_id = ?", [req.user.id]);
  res.status(204).send();
});

// GET /api/auth/me/
const me = asyncHandler(async (req, res) => {
  res.json(serializeUser(req.user));
});

module.exports = { register, login, logout, me };
