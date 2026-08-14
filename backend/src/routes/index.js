/**
 * routes/index.js
 * ----------------
 * Wires every feature's routes onto its URL prefix. This is the
 * Node equivalent of Django's urls.py + DefaultRouter — one file
 * that shows, at a glance, every URL the API exposes.
 */
const express = require("express");

const authRoutes = require("./authRoutes");
const itemRoutes = require("./itemRoutes");
const claimRoutes = require("./claimRoutes");
const lostItemResponseRoutes = require("./lostItemResponseRoutes");
const notificationRoutes = require("./notificationRoutes");

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/items", itemRoutes);
router.use("/claims", claimRoutes);
router.use("/lost-item-responses", lostItemResponseRoutes);
router.use("/notifications", notificationRoutes);

module.exports = router;
