const { serializeUser } = require("./userSerializer");

/**
 * itemSerializer.js
 * -----------------
 * Shapes one `items` row (joined with its reporter) into the JSON
 * shape the frontend expects.
 *
 * Note: private_details / verification_question / verification_answer
 * are intentionally left OUT of this output — they're "write only"
 * (submitted when reporting a found item, but never shown back on the
 * public item). They only ever appear in the ADMIN claim view
 * (see claimSerializer.js), which is the one place that's allowed to
 * see them.
 *
 * `req` is passed in so we can build a full image URL like
 * http://localhost:8000/media/items/photo.jpg from the stored
 * relative path ("items/photo.jpg").
 */
function buildImageUrl(req, relativePath) {
  if (!relativePath) return null;
  return `${req.protocol}://${req.get("host")}/media/${relativePath}`;
}

function serializeItem(item, req) {
  if (!item) return null;
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    category: item.category,
    date: item.date,
    location: item.location,
    description: item.description,
    image: buildImageUrl(req, item.image),
    contact: item.contact,
    held_at: item.held_at,
    status: item.status,
    reporter: serializeUser({
      id: item.reporter_id,
      email: item.reporter_email,
      name: item.reporter_name,
      role: item.reporter_role,
      date_joined: item.reporter_date_joined,
    }),
    reporter_email: item.reporter_email,
    created_at: item.created_at,
  };
}

function serializeItemList(items, req) {
  return items.map((item) => serializeItem(item, req));
}

module.exports = { serializeItem, serializeItemList };
