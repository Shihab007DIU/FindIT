/**
 * notify.js
 * ---------
 * One tiny helper used everywhere we need to create a bell-icon
 * notification for a user (e.g. "someone claimed your item").
 *
 * Accepts an optional `connection` so it can be called from INSIDE
 * a transaction (using the same connection as the rest of that
 * transaction) or, if omitted, falls back to the shared pool.
 *
 * Notification failures should never break the request that
 * triggered them, so any error here is swallowed (and logged).
 */
const pool = require("../config/db");

async function notify(recipientId, kind, message, { itemId = null, claimId = null, finderResponseId = null, connection = null } = {}) {
  const db = connection || pool;
  try {
    await db.query(
      `INSERT INTO notifications (recipient_id, kind, message, item_id, claim_id, finder_response_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [recipientId, kind, message, itemId, claimId, finderResponseId]
    );
  } catch (err) {
    console.error("notify() failed (ignored):", err.message);
  }
}

module.exports = notify;
