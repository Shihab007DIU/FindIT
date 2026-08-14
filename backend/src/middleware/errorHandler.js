/**
 * errorHandler.js
 * ---------------
 * Express calls this automatically whenever a route handler throws
 * (or calls next(err)). Having ONE place that turns errors into
 * JSON responses means every controller can just `throw` and not
 * worry about response formatting.
 *
 * Response shape mirrors what the frontend already expects from the
 * old Django backend: either {"detail": "..."} or {"field": "message"}.
 */
const ApiError = require("../utils/ApiError");

function notFoundHandler(req, res) {
  res.status(404).json({ detail: "Not found." });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json(err.errors ? err.errors : { detail: err.message });
  }

  // MySQL foreign-key / constraint errors -> a friendly 400 instead of a 500 crash trace.
  if (err.code === "ER_NO_REFERENCED_ROW_2" || err.code === "ER_ROW_IS_REFERENCED_2") {
    return res.status(400).json({ detail: "That request references data that doesn't exist." });
  }

  // multer (file upload) errors, e.g. wrong file type -> 400 instead of 500.
  if (err.name === "MulterError" || /image files/i.test(err.message || "")) {
    return res.status(400).json({ detail: err.message });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({ detail: "Something went wrong on the server." });
}

module.exports = { notFoundHandler, errorHandler };
