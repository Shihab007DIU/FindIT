const { serializeUser } = require("./userSerializer");

/**
 * lostItemResponseSerializer.js
 * ------------------------------
 * Shapes one `lost_item_responses` row into JSON, masking the
 * finder's private details until the right person is allowed to see
 * them. Same shape is reused for the finder's own view, the owner's
 * view, and the admin's view — only the *values* change.
 *
 * Who can see the finder's private fields (how_found, item_description,
 * additional_information, proof, finder_location, finder_address,
 * finder_phone) and the "finder" object itself:
 *   - the finder themself         -> always
 *   - an admin                    -> always
 *   - the lost item's owner       -> only once admin_status = "verified"
 *   - anyone else                 -> never (all masked to null)
 *
 * admin_note is only shown to the finder or an admin — never the owner.
 */
function isFinderOrAdmin(row, viewer) {
  if (!viewer) return false;
  return viewer.role === "admin" || row.finder_id === viewer.id;
}

function ownerCanSeePrivate(row, viewer) {
  if (!viewer) return false;
  return row.lost_item_reporter_id === viewer.id && row.admin_status === "verified";
}

function buildProofUrl(req, relativePath) {
  if (!relativePath) return null;
  return `${req.protocol}://${req.get("host")}/media/${relativePath}`;
}

function serializeLostItemResponse(row, req, viewer) {
  const canSeePrivate = isFinderOrAdmin(row, viewer) || ownerCanSeePrivate(row, viewer);
  const finderOrAdmin = isFinderOrAdmin(row, viewer);

  return {
    id: row.id,
    lost_item: row.lost_item_id,
    lost_item_title: row.lost_item_title,
    lost_item_status: row.lost_item_status,
    lost_item_reporter_id: row.lost_item_reporter_id,
    finder: canSeePrivate
      ? serializeUser({
          id: row.finder_id,
          email: row.finder_email,
          name: row.finder_name,
          role: row.finder_role,
          date_joined: row.finder_date_joined,
        })
      : null,
    how_found: canSeePrivate ? row.how_found : null,
    item_description: canSeePrivate ? row.item_description : null,
    additional_information: canSeePrivate ? (row.additional_information || "") : null,
    proof: canSeePrivate ? buildProofUrl(req, row.proof) : null,
    finder_location: canSeePrivate ? row.finder_location : null,
    finder_address: canSeePrivate ? row.finder_address : null,
    finder_phone: canSeePrivate ? row.finder_phone : null,
    admin_status: row.admin_status,
    admin_note: finderOrAdmin ? (row.admin_note || "") : null,
    verified_at: row.verified_at,
    owner_status: row.owner_status,
    owner_accepted_at: row.owner_accepted_at,
    owner_declined_at: row.owner_declined_at,
    handover_status: row.handover_status,
    returned_at: row.returned_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeLostItemResponseList(rows, req, viewer) {
  return rows.map((row) => serializeLostItemResponse(row, req, viewer));
}

module.exports = { serializeLostItemResponse, serializeLostItemResponseList };
