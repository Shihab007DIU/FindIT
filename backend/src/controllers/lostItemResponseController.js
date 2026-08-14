/**
 * lostItemResponseController.js
 * -------------------------------
 * Workflow B — recovering a LOST item. Independent of, and never
 * touches, the Claim workflow above (claimController.js). Here the
 * roles are flipped: the *finder* is the one supplying private
 * location/contact info, and it needs admin sign-off before the
 * original owner ever sees it.
 *
 *   1. A finder reports having the item -------------------- create()
 *   2. An admin verifies the finder looks legit -------------- verify() / reject()
 *   3. The owner accepts or declines the handover ------------ acceptHandover() / declineHandover()
 *   4. The owner confirms they received it -------------------- confirmReceipt()
 *
 * Step 4 is the ONLY place the underlying item becomes "returned".
 */
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const notify = require("../utils/notify");
const { generateResponseId } = require("../utils/idGenerator");
const { serializeLostItemResponse, serializeLostItemResponseList } = require("../serializers/lostItemResponseSerializer");

const LOST_SELECT = `
  SELECT
    lost_item_responses.*,
    items.title AS lost_item_title, items.status AS lost_item_status, items.reporter_id AS lost_item_reporter_id,
    finder.email AS finder_email, finder.name AS finder_name,
    finder.role AS finder_role, finder.date_joined AS finder_date_joined
  FROM lost_item_responses
  JOIN items ON items.id = lost_item_responses.lost_item_id
  JOIN users finder ON finder.id = lost_item_responses.finder_id
`;

async function fetchResponse(id, connection = pool) {
  const [rows] = await connection.query(`${LOST_SELECT} WHERE lost_item_responses.id = ?`, [id]);
  return rows[0] || null;
}

async function allAdmins(connection = pool) {
  const [rows] = await connection.query("SELECT id FROM users WHERE role = 'admin'");
  return rows;
}

function canView(row, user) {
  if (user.role === "admin") return true;
  return row.finder_id === user.id || row.lost_item_reporter_id === user.id;
}

// GET /api/lost-item-responses/
const list = asyncHandler(async (req, res) => {
  let rows;
  if (req.user.role === "admin") {
    [rows] = await pool.query(`${LOST_SELECT} ORDER BY lost_item_responses.created_at DESC`);
  } else {
    [rows] = await pool.query(
      `${LOST_SELECT} WHERE lost_item_responses.finder_id = ? OR items.reporter_id = ? ORDER BY lost_item_responses.created_at DESC`,
      [req.user.id, req.user.id]
    );
  }
  res.json(serializeLostItemResponseList(rows, req, req.user));
});

// GET /api/lost-item-responses/:id/
const getOne = asyncHandler(async (req, res) => {
  const row = await fetchResponse(req.params.id);
  if (!row || !canView(row, req.user)) throw new ApiError(404, "Not found.");
  res.json(serializeLostItemResponse(row, req, req.user));
});

// POST /api/lost-item-responses/  — "I Have This Item"
const create = asyncHandler(async (req, res) => {
  const body = req.body;
  const required = ["lost_item", "how_found", "item_description", "finder_location", "finder_address", "finder_phone"];
  for (const field of required) {
    if (!body[field]) throw new ApiError(400, null, { [field]: "This field is required." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [itemRows] = await connection.query("SELECT * FROM items WHERE id = ? FOR UPDATE", [body.lost_item]);
    const item = itemRows[0];
    if (!item) throw new ApiError(400, null, { lost_item: "Item not found." });
    if (item.type !== "lost") throw new ApiError(400, null, { lost_item: "Only items reported as lost can receive a finder response." });
    if (item.status === "returned") throw new ApiError(400, null, { lost_item: "This item has already been returned to its owner." });
    if (item.reporter_id === req.user.id) {
      throw new ApiError(400, null, { lost_item: "You cannot submit a finder response for your own lost item report." });
    }

    const [activeExisting] = await connection.query(
      `SELECT id FROM lost_item_responses
       WHERE lost_item_id = ? AND finder_id = ? AND admin_status != 'rejected' AND owner_status != 'declined' FOR UPDATE`,
      [body.lost_item, req.user.id]
    );
    if (activeExisting.length) {
      throw new ApiError(400, null, { lost_item: "You already have an active response for this lost item." });
    }

    const id = await generateResponseId();
    const proofPath = req.file ? `finder_responses/${req.file.filename}` : null;

    await connection.query(
      `INSERT INTO lost_item_responses
        (id, lost_item_id, finder_id, how_found, item_description, additional_information, proof, finder_location, finder_address, finder_phone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, body.lost_item, req.user.id, body.how_found, body.item_description, body.additional_information || "", proofPath, body.finder_location, body.finder_address, body.finder_phone]
    );

    const finderLabel = req.user.name || req.user.email;
    for (const admin of await allAdmins(connection)) {
      await notify(admin.id, "finder_response_submitted",
        `${finderLabel} reported having a lost item: "${item.title}" (#${item.id}). Please review the finder response for verification.`,
        { itemId: item.id, finderResponseId: id, connection });
    }

    await connection.commit();
    const row = await fetchResponse(id);
    res.status(201).json(serializeLostItemResponse(row, req, req.user));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

// GET /api/lost-item-responses/mine/  — responses I submitted as a finder
const mine = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${LOST_SELECT} WHERE lost_item_responses.finder_id = ?`, [req.user.id]);
  res.json(serializeLostItemResponseList(rows, req, req.user));
});

// GET /api/lost-item-responses/on-my-lost-items/  — responses filed against MY lost items
const onMyLostItems = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `${LOST_SELECT} WHERE items.reporter_id = ? ORDER BY lost_item_responses.created_at DESC`,
    [req.user.id]
  );
  res.json(serializeLostItemResponseList(rows, req, req.user));
});

// GET /api/lost-item-responses/pending/  — admin review queue
const pending = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${LOST_SELECT} WHERE lost_item_responses.admin_status = 'pending'`);
  res.json(serializeLostItemResponseList(rows, req, req.user));
});

// POST /api/lost-item-responses/:id/verify/  — admin confirms the finder looks legit
const verify = asyncHandler(async (req, res) => {
  await adminDecision(req, res, "verified");
});

// POST /api/lost-item-responses/:id/reject/  — admin rejects; item stays lost, finder's info stays private
const reject = asyncHandler(async (req, res) => {
  await adminDecision(req, res, "rejected");
});

async function adminDecision(req, res, decision) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query("SELECT * FROM lost_item_responses WHERE id = ? FOR UPDATE", [req.params.id]);
    const row = rows[0];
    if (!row) throw new ApiError(404, "Not found.");
    if (row.admin_status !== "pending") {
      throw new ApiError(400, null, { detail: `Only a pending response can be ${decision === "verified" ? "verified" : "rejected"}.` });
    }

    await connection.query(
      "UPDATE lost_item_responses SET admin_status = ?, admin_note = ?, verified_at = NOW(), verified_by = ? WHERE id = ?",
      [decision, req.body.admin_note ?? row.admin_note, req.user.id, req.params.id]
    );

    const full = await fetchResponse(req.params.id, connection);
    if (decision === "verified") {
      await notify(full.lost_item_reporter_id, "finder_response_verified",
        `A finder has been verified for your lost item "${full.lost_item_title}" (#${full.lost_item_id}). Please review the finder information and accept or decline the handover.`,
        { itemId: full.lost_item_id, finderResponseId: full.id, connection });
    } else {
      await notify(full.finder_id, "finder_response_rejected",
        `Your response for "${full.lost_item_title}" (#${full.lost_item_id}) could not be verified.`,
        { itemId: full.lost_item_id, finderResponseId: full.id, connection });
      await notify(full.lost_item_reporter_id, "finder_response_rejected_owner",
        `A finder response for your lost item "${full.lost_item_title}" (#${full.lost_item_id}) could not be verified.`,
        { itemId: full.lost_item_id, finderResponseId: full.id, connection });
    }

    await connection.commit();
    const updated = await fetchResponse(req.params.id);
    res.json(serializeLostItemResponse(updated, req, req.user));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// POST /api/lost-item-responses/:id/accept-handover/  — owner accepts, only after admin verification
const acceptHandover = asyncHandler(async (req, res) => {
  await ownerHandoverTransition(req, res, "accept");
});

// POST /api/lost-item-responses/:id/decline-handover/  — owner declines; item stays lost
const declineHandover = asyncHandler(async (req, res) => {
  await ownerHandoverTransition(req, res, "decline");
});

async function ownerHandoverTransition(req, res, action) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT lost_item_responses.*, items.reporter_id AS lost_item_reporter_id, items.title AS lost_item_title
       FROM lost_item_responses JOIN items ON items.id = lost_item_responses.lost_item_id
       WHERE lost_item_responses.id = ? FOR UPDATE`,
      [req.params.id]
    );
    const row = rows[0];
    if (!row) throw new ApiError(404, "Not found.");
    if (row.lost_item_reporter_id !== req.user.id) {
      throw new ApiError(403, "Only the person who reported this lost item can respond to a finder.");
    }
    if (row.admin_status !== "verified") {
      throw new ApiError(400, null, { detail: "This finder has not been verified by an admin yet." });
    }
    if (row.owner_status !== "waiting") {
      throw new ApiError(400, null, { detail: "You have already responded to this finder." });
    }

    if (action === "accept") {
      await connection.query(
        "UPDATE lost_item_responses SET owner_status = 'accepted', owner_accepted_at = NOW(), handover_status = 'pending' WHERE id = ?",
        [req.params.id]
      );
      await notify(row.finder_id, "handover_accepted", `The owner has accepted the handover for "${row.lost_item_title}" (#${row.lost_item_id}).`, {
        itemId: row.lost_item_id, finderResponseId: row.id, connection,
      });
      for (const admin of await allAdmins(connection)) {
        await notify(admin.id, "handover_accepted", `The owner accepted the finder handover for "${row.lost_item_title}" (#${row.lost_item_id}).`, {
          itemId: row.lost_item_id, finderResponseId: row.id, connection,
        });
      }
    } else {
      await connection.query("UPDATE lost_item_responses SET owner_status = 'declined', owner_declined_at = NOW() WHERE id = ?", [req.params.id]);
      await notify(row.finder_id, "handover_declined", `The owner declined the proposed handover for "${row.lost_item_title}" (#${row.lost_item_id}).`, {
        itemId: row.lost_item_id, finderResponseId: row.id, connection,
      });
      for (const admin of await allAdmins(connection)) {
        await notify(admin.id, "handover_declined", `The owner declined the finder handover for "${row.lost_item_title}" (#${row.lost_item_id}).`, {
          itemId: row.lost_item_id, finderResponseId: row.id, connection,
        });
      }
    }

    await connection.commit();
    const updated = await fetchResponse(req.params.id);
    res.json(serializeLostItemResponse(updated, req, req.user));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// POST /api/lost-item-responses/:id/confirm-receipt/  — owner confirms; item -> returned
const confirmReceipt = asyncHandler(async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT lost_item_responses.*, items.reporter_id AS lost_item_reporter_id, items.title AS lost_item_title
       FROM lost_item_responses JOIN items ON items.id = lost_item_responses.lost_item_id
       WHERE lost_item_responses.id = ? FOR UPDATE`,
      [req.params.id]
    );
    const row = rows[0];
    if (!row) throw new ApiError(404, "Not found.");
    if (row.lost_item_reporter_id !== req.user.id) {
      throw new ApiError(403, "Only the person who reported this lost item can confirm receipt.");
    }
    if (row.admin_status !== "verified" || row.owner_status !== "accepted") {
      throw new ApiError(400, null, { detail: "Handover has not been accepted yet." });
    }
    if (row.handover_status !== "pending") {
      throw new ApiError(400, null, { detail: "There is no pending handover to confirm." });
    }

    await connection.query("UPDATE lost_item_responses SET handover_status = 'completed', returned_at = NOW() WHERE id = ?", [req.params.id]);
    await connection.query("UPDATE items SET status = 'returned' WHERE id = ?", [row.lost_item_id]);

    const message = `The item "${row.lost_item_title}" (#${row.lost_item_id}) has been successfully returned to the owner.`;
    await notify(row.finder_id, "item_returned", message, { itemId: row.lost_item_id, finderResponseId: row.id, connection });
    await notify(row.lost_item_reporter_id, "item_returned", message, { itemId: row.lost_item_id, finderResponseId: row.id, connection });
    for (const admin of await allAdmins(connection)) {
      await notify(admin.id, "item_returned", message, { itemId: row.lost_item_id, finderResponseId: row.id, connection });
    }

    await connection.commit();
    const updated = await fetchResponse(req.params.id);
    res.json(serializeLostItemResponse(updated, req, req.user));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

module.exports = { list, getOne, create, mine, onMyLostItems, pending, verify, reject, acceptHandover, declineHandover, confirmReceipt };
