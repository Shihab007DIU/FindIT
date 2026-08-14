/**
 * notificationSerializer.js
 * --------------------------
 * Shapes one `notifications` row into JSON for the bell-icon feed.
 */
function serializeNotification(row) {
  return {
    id: row.id,
    kind: row.kind,
    message: row.message,
    item: row.item_id,
    claim: row.claim_id,
    finder_response: row.finder_response_id,
    is_read: Boolean(row.is_read),
    created_at: row.created_at,
  };
}

function serializeNotificationList(rows) {
  return rows.map(serializeNotification);
}

module.exports = { serializeNotification, serializeNotificationList };
