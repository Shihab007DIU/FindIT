/**
 * itemController.js
 * ------------------
 * Everything about lost/found item reports themselves — browsing,
 * reporting, editing, and the two little "smart" helpers (stats strip
 * and match suggestions). Claiming an item or responding to a lost
 * item lives in claimController.js / lostItemResponseController.js.
 */
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { generateItemId } = require("../utils/idGenerator");
const { serializeItem, serializeItemList } = require("../serializers/itemSerializer");

const CATEGORIES = [
  "Electronics", "Bags", "ID Cards", "Keys", "Books",
  "Clothing", "Jewelry", "Water Bottles", "Documents", "Other",
];

// A single SELECT, reused everywhere, that joins the reporter's public
// details onto each item row so serializeItem() has everything it needs
// without a second query per row.
const ITEM_SELECT = `
  SELECT
    items.*,
    users.email AS reporter_email, users.name AS reporter_name,
    users.role AS reporter_role, users.date_joined AS reporter_date_joined
  FROM items
  JOIN users ON users.id = items.reporter_id
`;

function isOwnerOrAdmin(item, user) {
  return Boolean(user) && (user.role === "admin" || item.reporter_id === user.id);
}

// GET /api/items/  (public; supports filtering/sorting query params)
const list = asyncHandler(async (req, res) => {
  const where = [];
  const params = [];

  // By default, hide already-returned items — matches the old
  // frontend's browse view, which never showed closed cases.
  if (!req.query.include_returned) {
    where.push("items.status != 'returned'");
  }
  if (req.query.type) {
    where.push("items.type = ?");
    params.push(req.query.type);
  }
  if (req.query.status) {
    where.push("items.status = ?");
    params.push(req.query.status);
  }
  if (req.query.category) {
    where.push("items.category = ?");
    params.push(req.query.category);
  }
  if (req.query.location) {
    where.push("items.location = ?");
    params.push(req.query.location);
  }
  if (req.query.keyword) {
    where.push("(items.title LIKE ? OR items.description LIKE ?)");
    params.push(`%${req.query.keyword}%`, `%${req.query.keyword}%`);
  }

  let orderBy = "items.date DESC"; // default: newest first
  if (req.query.sort === "old") orderBy = "items.date ASC";
  else if (req.query.sort === "az") orderBy = "items.title ASC";

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await pool.query(`${ITEM_SELECT} ${whereSql} ORDER BY ${orderBy}`, params);

  res.json(serializeItemList(rows, req));
});

// GET /api/items/:id/  (public)
const getOne = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${ITEM_SELECT} WHERE items.id = ?`, [req.params.id]);
  if (!rows.length) throw new ApiError(404, "Not found.");
  res.json(serializeItem(rows[0], req));
});

// POST /api/items/  (auth required; multipart form with optional "image" file)
const create = asyncHandler(async (req, res) => {
  const body = req.body;
  const type = body.type;

  if (!["lost", "found"].includes(type)) {
    throw new ApiError(400, null, { type: "Type must be 'lost' or 'found'." });
  }
  const required = ["title", "category", "date", "location", "description", "contact"];
  for (const field of required) {
    if (!body[field]) throw new ApiError(400, null, { [field]: "This field is required." });
  }
  if (type === "found" && !body.held_at) {
    throw new ApiError(400, null, { held_at: "Required for found items (where the item is held)." });
  }

  const id = await generateItemId();
  const imagePath = req.file ? `items/${req.file.filename}` : null;

  await pool.query(
    `INSERT INTO items
      (id, type, title, category, date, location, description, image, contact,
       private_details, verification_question, verification_answer, held_at, status, reporter_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    [
      id, type, body.title, body.category, body.date, body.location, body.description,
      imagePath, body.contact,
      body.private_details || "", body.verification_question || "", body.verification_answer || "",
      body.held_at || null,
      req.user.id,
    ]
  );

  const [rows] = await pool.query(`${ITEM_SELECT} WHERE items.id = ?`, [id]);
  res.status(201).json(serializeItem(rows[0], req));
});

// PATCH /api/items/:id/  (only the reporter or an admin)
const update = asyncHandler(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM items WHERE id = ?", [req.params.id]);
  const item = rows[0];
  if (!item) throw new ApiError(404, "Not found.");
  if (!isOwnerOrAdmin(item, req.user)) throw new ApiError(403, "You do not have permission to perform this action.");

  const editable = [
    "title", "category", "date", "location", "description", "contact",
    "held_at", "private_details", "verification_question", "verification_answer",
  ];
  const sets = [];
  const params = [];
  for (const field of editable) {
    if (req.body[field] !== undefined) {
      sets.push(`${field} = ?`);
      params.push(req.body[field]);
    }
  }
  if (req.file) {
    sets.push("image = ?");
    params.push(`items/${req.file.filename}`);
  }
  if (sets.length) {
    params.push(req.params.id);
    await pool.query(`UPDATE items SET ${sets.join(", ")} WHERE id = ?`, params);
  }

  const [updatedRows] = await pool.query(`${ITEM_SELECT} WHERE items.id = ?`, [req.params.id]);
  res.json(serializeItem(updatedRows[0], req));
});

// DELETE /api/items/:id/  (only the reporter or an admin)
const remove = asyncHandler(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM items WHERE id = ?", [req.params.id]);
  const item = rows[0];
  if (!item) throw new ApiError(404, "Not found.");
  if (!isOwnerOrAdmin(item, req.user)) throw new ApiError(403, "You do not have permission to perform this action.");

  await pool.query("DELETE FROM items WHERE id = ?", [req.params.id]);
  res.status(204).send();
});

// GET /api/items/stats/  (public) — the homepage stat strip
const stats = asyncHandler(async (req, res) => {
  const [[{ total }]] = await pool.query("SELECT COUNT(*) AS total FROM items");
  const [[{ returned }]] = await pool.query("SELECT COUNT(*) AS returned FROM items WHERE status = 'returned'");
  const active = total - returned;
  const rate = total ? Math.round((returned / total) * 100) : 0;
  res.json({ total_items: total, active_items: active, recovery_rate: rate });
});

// GET /api/items/categories/  (public)
const categories = asyncHandler(async (req, res) => {
  res.json(CATEGORIES);
});

// GET /api/items/mine/  (auth required) — "My reports" tab
const mine = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${ITEM_SELECT} WHERE items.reporter_id = ? ORDER BY items.created_at DESC`, [req.user.id]);
  res.json(serializeItemList(rows, req));
});

// GET /api/items/:id/matches/  (public) — simple keyword + category scoring,
// mirroring the frontend's old client-side setupMatchSuggestions() logic.
const matches = asyncHandler(async (req, res) => {
  const [itemRows] = await pool.query("SELECT * FROM items WHERE id = ?", [req.params.id]);
  const item = itemRows[0];
  if (!item) throw new ApiError(404, "Not found.");

  const oppositeType = item.type === "lost" ? "found" : "lost";
  const [candidates] = await pool.query(`${ITEM_SELECT} WHERE items.type = ? AND items.status = 'active'`, [oppositeType]);

  const words = item.title.toLowerCase().split(/\s+/).filter((w) => w.length > 2);

  const scored = candidates
    .map((candidate) => {
      let score = 0;
      if (candidate.category === item.category) score += 3;
      const text = `${candidate.title} ${candidate.description}`.toLowerCase();
      for (const w of words) if (text.includes(w)) score += 1;
      return { score, candidate };
    })
    .filter((pair) => pair.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((pair) => pair.candidate);

  res.json(serializeItemList(scored, req));
});

module.exports = { list, getOne, create, update, remove, stats, categories, mine, matches, CATEGORIES };
