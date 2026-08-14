/**
 * claimController.js
 * -------------------
 * Workflow A — recovering a FOUND item:
 *
 *   1. A user submits a Claim ("this found item is mine") ------ create()
 *   2. The item's reporter (finder) can optionally weigh in ---- reporterFeedback()
 *   3. An admin approves or rejects the claim -------------------- updateStatus()
 *   4. Once approved, the claimant accepts/declines the handover - acceptHandover() / declineHandover()
 *   5. The claimant confirms they physically received the item -- confirmReceipt()
 *      (or an admin finalizes it on their behalf) ---------------- markReturned()
 *
 * Step 5 is the ONLY place an item's status becomes "returned" in
 * this workflow — everything before that just moves the claim
 * through pending -> approved -> handover states.
 */
const pool = require("../config/db");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const notify = require("../utils/notify");
const { generateClaimId } = require("../utils/idGenerator");
const { serializeClaim, serializeClaimList } = require("../serializers/claimSerializer");

// One shared SELECT that joins everything serializeClaim() needs.
const CLAIM_SELECT = `
  SELECT
    claims.*,
    items.title AS item_title, items.reporter_id AS item_reporter_id, items.status AS item_status,
    items.held_at AS item_held_at, items.contact AS item_contact,
    items.private_details AS item_private_details,
    items.verification_question AS item_verification_question,
    items.verification_answer AS item_verification_answer,
    claimant.email AS claimant_email, claimant.name AS claimant_name,
    claimant.role AS claimant_role, claimant.date_joined AS claimant_date_joined
  FROM claims
  JOIN items ON items.id = claims.item_id
  JOIN users claimant ON claimant.id = claims.claimant_id
`;

async function fetchClaim(id, connection = pool) {
  const [rows] = await connection.query(`${CLAIM_SELECT} WHERE claims.id = ?`, [id]);
  return rows[0] || null;
}

async function allAdmins(connection = pool) {
  const [rows] = await connection.query("SELECT id FROM users WHERE role = 'admin'");
  return rows;
}

// GET /api/claims/  (own claims, or every claim if the caller is an admin)
const list = asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === "admin";
  const sql = isAdmin ? `${CLAIM_SELECT} ORDER BY claims.date DESC` : `${CLAIM_SELECT} WHERE claims.claimant_id = ? ORDER BY claims.date DESC`;
  const [rows] = await pool.query(sql, isAdmin ? [] : [req.user.id]);
  res.json(serializeClaimList(rows, { viewer: req.user, includeAdminFields: isAdmin }));
});

// GET /api/claims/:id/
const getOne = asyncHandler(async (req, res) => {
  const claim = await fetchClaim(req.params.id);
  if (!claim) throw new ApiError(404, "Not found.");
  const isAdmin = req.user.role === "admin";
  if (!isAdmin && claim.claimant_id !== req.user.id) {
    throw new ApiError(403, "You do not have permission to perform this action.");
  }
  res.json(serializeClaim(claim, { viewer: req.user, includeAdminFields: isAdmin }));
});

// POST /api/claims/  — file a claim on a found item
const create = asyncHandler(async (req, res) => {
  const { item: itemId, proof, claim_reason = "", identifying_information = "", contact } = req.body;
  if (!itemId || !proof || !contact) {
    throw new ApiError(400, null, { detail: "item, proof, and contact are required." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [itemRows] = await connection.query("SELECT * FROM items WHERE id = ? FOR UPDATE", [itemId]);
    const item = itemRows[0];
    if (!item) throw new ApiError(400, null, { item: "Item not found." });
    if (item.type !== "found") throw new ApiError(400, null, { item: "Only found items can be claimed." });
    if (["claimed", "returned"].includes(item.status)) {
      throw new ApiError(400, null, { item: "This item is no longer available for claims." });
    }
    if (item.reporter_id === req.user.id) {
      throw new ApiError(400, null, { item: "You cannot claim an item that you reported." });
    }

    // Application-level version of the old "one active claim per user per item" DB constraint.
    const [existingActive] = await connection.query(
      "SELECT id FROM claims WHERE item_id = ? AND claimant_id = ? AND status IN ('pending','approved') FOR UPDATE",
      [itemId, req.user.id]
    );
    if (existingActive.length) {
      throw new ApiError(400, null, { item: "You already have an active claim for this item." });
    }

    const id = await generateClaimId();
    await connection.query(
      `INSERT INTO claims (id, item_id, claimant_id, proof, claim_reason, identifying_information, contact, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [id, itemId, req.user.id, proof, claim_reason, identifying_information, contact]
    );

    const claimantLabel = req.user.name || req.user.email;
    await notify(item.reporter_id, "claim_submitted", `${claimantLabel} submitted a claim on "${item.title}" (#${item.id}).`, {
      itemId: item.id, claimId: id, connection,
    });

    await connection.commit();
    const claim = await fetchClaim(id);
    res.status(201).json(serializeClaim(claim, { viewer: req.user, includeAdminFields: false }));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

// PATCH /api/claims/:id/  — admin approves or rejects a pending claim
const updateStatus = asyncHandler(async (req, res) => {
  if (req.user.role !== "admin") throw new ApiError(403, "Only admins can update claim status.");
  const { status: newStatus, admin_note } = req.body;
  if (!["approved", "rejected"].includes(newStatus)) {
    throw new ApiError(400, null, { status: "Status must be 'approved' or 'rejected'." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT claims.*, items.status AS item_status FROM claims JOIN items ON items.id = claims.item_id WHERE claims.id = ? FOR UPDATE`,
      [req.params.id]
    );
    const claim = rows[0];
    if (!claim) throw new ApiError(404, "Not found.");
    if (claim.status !== "pending") throw new ApiError(400, null, { status: "Only pending claims can be reviewed." });
    if (newStatus === "approved" && claim.item_status !== "active") {
      throw new ApiError(400, null, { status: "This item is no longer available for approval." });
    }

    const sets = ["status = ?"];
    const params = [newStatus];
    if (admin_note !== undefined) {
      sets.push("admin_note = ?");
      params.push(admin_note);
    }
    if (newStatus === "approved") {
      sets.push("approved_at = NOW()", "approved_by = ?", "handover_status = 'waiting'");
      params.push(req.user.id);
      await connection.query("UPDATE items SET status = 'claimed' WHERE id = ?", [claim.item_id]);
    }
    params.push(req.params.id);
    await connection.query(`UPDATE claims SET ${sets.join(", ")} WHERE id = ?`, params);

    const message = newStatus === "approved"
      ? `Your ownership claim for "${(await fetchClaim(req.params.id, connection)).item_title}" (#${claim.item_id}) has been approved. Please review the handover information and accept or decline the handover.`
      : `Your claim for "${(await fetchClaim(req.params.id, connection)).item_title}" (#${claim.item_id}) was not approved.`;
    await notify(claim.claimant_id, `claim_${newStatus}`, message, { itemId: claim.item_id, claimId: claim.id, connection });

    await connection.commit();
    const updated = await fetchClaim(req.params.id);
    res.json(serializeClaim(updated, { viewer: req.user, includeAdminFields: true }));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

// GET /api/claims/pending/  — admin review queue.
// Sorted so claims the finder already confirmed show up first (fast-track),
// unreviewed ones next, and disputed ones last (they need the closest look).
const pending = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${CLAIM_SELECT} WHERE claims.status = 'pending'`);
  const priority = { confirms: 0, "": 1, disputes: 2 };
  rows.sort((a, b) => (priority[a.reporter_response] ?? 1) - (priority[b.reporter_response] ?? 1));
  res.json(serializeClaimList(rows, { viewer: req.user, includeAdminFields: true }));
});

// GET /api/claims/on-my-items/  — claims filed against items *I* reported
const onMyItems = asyncHandler(async (req, res) => {
  const [rows] = await pool.query(`${CLAIM_SELECT} WHERE items.reporter_id = ? ORDER BY claims.date DESC`, [req.user.id]);
  res.json(serializeClaimList(rows, { viewer: req.user, includeAdminFields: false }));
});

// PATCH /api/claims/:id/reporter-feedback/  — the finder confirms/flags a pending claim
const reporterFeedback = asyncHandler(async (req, res) => {
  const claim = await fetchClaim(req.params.id);
  if (!claim) throw new ApiError(404, "Not found.");
  const isAdmin = req.user.role === "admin";
  if (!isAdmin && claim.item_reporter_id !== req.user.id) {
    throw new ApiError(403, "Only the item's reporter (or an admin) can respond to this claim.");
  }
  if (claim.status !== "pending") throw new ApiError(400, null, { detail: "This claim has already been reviewed." });

  const { reporter_response, reporter_note = "" } = req.body;
  if (!["confirms", "disputes"].includes(reporter_response)) {
    throw new ApiError(400, null, { reporter_response: "Response must be 'confirms' or 'disputes'." });
  }

  await pool.query("UPDATE claims SET reporter_response = ?, reporter_note = ? WHERE id = ?", [reporter_response, reporter_note, req.params.id]);

  const verb = reporter_response === "confirms" ? "confirmed" : "flagged";
  for (const admin of await allAdmins()) {
    await notify(admin.id, "reporter_feedback", `The reporter of "${claim.item_title}" ${verb} claim #${claim.id}.`, {
      itemId: claim.item_id, claimId: claim.id,
    });
  }

  const updated = await fetchClaim(req.params.id);
  res.json(serializeClaim(updated, { viewer: req.user, includeAdminFields: false }));
});

// POST /api/claims/:id/accept-handover/  — only the approved claimant, once approved
const acceptHandover = asyncHandler(async (req, res) => {
  await handoverTransition(req, res, {
    action: "accept",
    checkUser: (claim) => claim.claimant_id === req.user.id,
    userErr: "Only the claimant on this claim can respond to the handover.",
  });
});

// POST /api/claims/:id/decline-handover/  — claimant declines; item re-opens for other claimants
const declineHandover = asyncHandler(async (req, res) => {
  await handoverTransition(req, res, {
    action: "decline",
    checkUser: (claim) => claim.claimant_id === req.user.id,
    userErr: "Only the claimant on this claim can respond to the handover.",
  });
});

// Shared logic for accept/decline handover — small enough to share, avoids duplicating the transaction dance.
async function handoverTransition(req, res, { action, checkUser, userErr }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query("SELECT claims.*, items.status AS item_status FROM claims JOIN items ON items.id = claims.item_id WHERE claims.id = ? FOR UPDATE", [req.params.id]);
    const claim = rows[0];
    if (!claim) throw new ApiError(404, "Not found.");
    if (!checkUser(claim)) throw new ApiError(403, userErr);
    if (claim.status !== "approved") throw new ApiError(400, null, { detail: "This claim has not been approved yet." });
    if (claim.handover_status !== "waiting") throw new ApiError(400, null, { detail: "You have already responded to this handover." });

    if (action === "accept") {
      await connection.query("UPDATE claims SET handover_status = 'accepted', handover_accepted_at = NOW() WHERE id = ?", [req.params.id]);
      await notify(claim.item_reporter_id, "handover_accepted",
        `The claimant has accepted the handover for "${(await fetchClaim(req.params.id, connection)).item_title}" (#${claim.item_id}). Please proceed with the approved handover process.`,
        { itemId: claim.item_id, claimId: claim.id, connection });
      for (const admin of await allAdmins(connection)) {
        await notify(admin.id, "handover_accepted", `The claimant accepted the handover for claim #${claim.id}.`, { itemId: claim.item_id, claimId: claim.id, connection });
      }
    } else {
      await connection.query("UPDATE claims SET handover_status = 'declined', handover_declined_at = NOW() WHERE id = ?", [req.params.id]);
      if (claim.item_status === "claimed") {
        await connection.query("UPDATE items SET status = 'active' WHERE id = ?", [claim.item_id]);
      }
      await notify(claim.item_reporter_id, "handover_declined", `The claimant declined the proposed handover for claim #${claim.id}.`, { itemId: claim.item_id, claimId: claim.id, connection });
      for (const admin of await allAdmins(connection)) {
        await notify(admin.id, "handover_declined", `The claimant declined the handover for claim #${claim.id}.`, { itemId: claim.item_id, claimId: claim.id, connection });
      }
    }

    await connection.commit();
    const updated = await fetchClaim(req.params.id);
    res.json(serializeClaim(updated, { viewer: req.user, includeAdminFields: false }));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// POST /api/claims/:id/confirm-receipt/  — claimant confirms; item -> returned
const confirmReceipt = asyncHandler(async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query("SELECT * FROM claims WHERE id = ? FOR UPDATE", [req.params.id]);
    const claim = rows[0];
    if (!claim) throw new ApiError(404, "Not found.");
    if (claim.claimant_id !== req.user.id) throw new ApiError(403, "Only the claimant on this claim can confirm receipt.");
    if (claim.status !== "approved" || claim.handover_status !== "accepted") {
      throw new ApiError(400, null, { detail: "Handover has not been accepted yet." });
    }

    await connection.query("UPDATE claims SET handover_status = 'completed', returned_at = NOW() WHERE id = ?", [req.params.id]);
    const [itemRows] = await connection.query("SELECT * FROM items WHERE id = ? FOR UPDATE", [claim.item_id]);
    const item = itemRows[0];
    await connection.query("UPDATE items SET status = 'returned' WHERE id = ?", [claim.item_id]);

    await notify(item.reporter_id, "item_returned", `The claimant has confirmed receiving "${item.title}" (#${item.id}). The item has been marked as returned.`, { itemId: item.id, claimId: claim.id, connection });
    const message = `The item "${item.title}" (#${item.id}) has been successfully returned to the owner.`;
    await notify(claim.claimant_id, "item_returned", message, { itemId: item.id, claimId: claim.id, connection });
    for (const admin of await allAdmins(connection)) {
      await notify(admin.id, "item_returned", message, { itemId: item.id, claimId: claim.id, connection });
    }

    await connection.commit();
    const updated = await fetchClaim(req.params.id);
    res.json(serializeClaim(updated, { viewer: req.user, includeAdminFields: false }));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

// POST /api/claims/:id/mark-returned/  — admin override, finishing a handover the claimant already accepted
const markReturned = asyncHandler(async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query("SELECT * FROM claims WHERE id = ? FOR UPDATE", [req.params.id]);
    const claim = rows[0];
    if (!claim) throw new ApiError(404, "Not found.");
    if (claim.status !== "approved") throw new ApiError(400, null, { detail: "Only an approved claim can be marked returned." });
    if (claim.handover_status !== "accepted") {
      throw new ApiError(400, null, { detail: "The claimant must accept the handover before it can be marked returned." });
    }

    await connection.query("UPDATE claims SET handover_status = 'completed', returned_at = NOW() WHERE id = ?", [req.params.id]);
    const [itemRows] = await connection.query("SELECT * FROM items WHERE id = ? FOR UPDATE", [claim.item_id]);
    const item = itemRows[0];
    await connection.query("UPDATE items SET status = 'returned' WHERE id = ?", [claim.item_id]);

    const message = `"${item.title}" (#${item.id}) has been marked as returned to you.`;
    await notify(claim.claimant_id, "item_returned", message, { itemId: item.id, claimId: claim.id, connection });
    await notify(item.reporter_id, "item_returned", message, { itemId: item.id, claimId: claim.id, connection });

    await connection.commit();
    const updated = await fetchClaim(req.params.id);
    res.json(serializeClaim(updated, { viewer: req.user, includeAdminFields: true }));
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
});

// DELETE /api/claims/:id/  — owner (claimant) or admin only
const remove = asyncHandler(async (req, res) => {
  const claim = await fetchClaim(req.params.id);
  if (!claim) throw new ApiError(404, "Not found.");
  if (req.user.role !== "admin" && claim.claimant_id !== req.user.id) {
    throw new ApiError(403, "You do not have permission to perform this action.");
  }
  await pool.query("DELETE FROM claims WHERE id = ?", [req.params.id]);
  res.status(204).send();
});

module.exports = {
  list, getOne, create, updateStatus, pending, onMyItems, reporterFeedback,
  acceptHandover, declineHandover, confirmReceipt, markReturned, remove,
};
