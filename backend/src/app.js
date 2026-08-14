/**
 * app.js
 * ------
 * Builds the Express application: middleware, routes, error handling.
 * Kept separate from server.js so tests (or other tools) can import
 * the app without actually starting a server on a port.
 */
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const apiRouter = require("./routes");
const { attachUser } = require("./middleware/auth");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");
const asyncHandler = require("./utils/asyncHandler");

const app = express();

// ---- global middleware --------------------------------------------------
app.use(cors({ origin: process.env.CORS_ORIGIN === "*" ? true : process.env.CORS_ORIGIN?.split(",") }));
app.use(express.json()); // parses JSON request bodies (multipart is handled per-route by multer)
app.use(asyncHandler(attachUser)); // figures out req.user (or null) from the Authorization header, on every request

// ---- uploaded images ("/media/items/xyz.jpg", same URL shape as Django) ----
app.use("/media", express.static(path.join(__dirname, "..", "uploads")));

// ---- API ------------------------------------------------------------------
app.use("/api", apiRouter);

app.get("/", (req, res) => res.json({ status: "ok", message: "FindIt API (Node.js + MySQL) is running." }));

// ---- errors -----------------------------------------------------------
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
