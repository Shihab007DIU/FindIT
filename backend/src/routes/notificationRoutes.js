const express = require("express");
const notifications = require("../controllers/notificationController");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth); // every notification route requires a logged-in user

router.get("/unread_count/", notifications.unreadCount);
router.post("/mark-all-read/", notifications.markAllRead);

router.get("/", notifications.list);
router.patch("/:id/", notifications.markRead);

module.exports = router;
