/**
 * ApiError.js
 * -----------
 * A plain Error, plus an HTTP status code and an optional field-level
 * `errors` object (so we can reply the same way Django REST
 * Framework did: {"field_name": "message"}).
 *
 * Usage:  throw new ApiError(400, "This item is no longer available.")
 *         throw new ApiError(400, "Validation failed", { held_at: "Required for found items." })
 */
class ApiError extends Error {
  constructor(statusCode, message, errors = null) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
  }
}

module.exports = ApiError;
