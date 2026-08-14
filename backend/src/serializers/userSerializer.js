/**
 * userSerializer.js
 * -----------------
 * Takes a raw `users` row (which might include password_hash if we
 * were sloppy) and returns ONLY the fields that are safe to send to
 * the browser. Never includes the password hash.
 */
function serializeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    date_joined: user.date_joined,
  };
}

module.exports = { serializeUser };
