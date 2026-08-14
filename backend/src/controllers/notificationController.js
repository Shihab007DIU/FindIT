/**
 * notificationController.js
 * ---------------------------
 * The bell-icon feed. Every route here only ever touches the current
 * user's own notifications (see get_queryset() in the old Django code
 * — same idea, just a WHERE recipient_id = ? clause here).
 */
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { serializeNotification, serializeNotificationList } = require("../serializers/notificationSerializer");

// GET /api/notifications/
const list = asyncHandler(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM notifications WHERE recipient_id = ? ORDER BY created_at DESC", [req.user.id]);
  res.json(serializeNotificationList(rows));
});

// GET /api/notifications/unread_count/
const unreadCount = asyncHandler(async (req, res) => {
  const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = FALSE", [req.user.id]);
  res.json({ count });
});

// PATCH /api/notifications/:id/   { "is_read": true }
const markRead = asyncHandler(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM notifications WHERE id = ? AND recipient_id = ?", [req.params.id, req.user.id]);
  if (!rows.length) throw new ApiError(404, "Not found.");

  if (req.body.is_read !== undefined) {
    await pool.query("UPDATE notifications SET is_read = ? WHERE id = ?", [Boolean(req.body.is_read), req.params.id]);
  }
  const [updated] = await pool.query("SELECT * FROM notifications WHERE id = ?", [req.params.id]);
  res.json(serializeNotification(updated[0]));
});

// POST /api/notifications/mark-all-read/
const markAllRead = asyncHandler(async (req, res) => {
  await pool.query("UPDATE notifications SET is_read = TRUE WHERE recipient_id = ? AND is_read = FALSE", [req.user.id]);
  res.json({ status: "ok" });
});

module.exports = { list, unreadCount, markRead, markAllRead };
