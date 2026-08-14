/**
 * asyncHandler.js
 * ---------------
 * Express doesn't automatically catch errors thrown inside an
 * `async` route handler — without this, a thrown error would just
 * hang the request forever instead of returning a proper response.
 *
 * Wrapping every controller function in asyncHandler(...) catches
 * that error and forwards it to our central error-handling
 * middleware (see middleware/errorHandler.js).
 */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
