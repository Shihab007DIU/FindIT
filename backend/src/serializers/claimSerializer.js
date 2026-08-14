const { serializeUser } = require("./userSerializer");

/**
 * claimSerializer.js
 * ------------------
 * Shapes one `claims` row (joined with its item + claimant) into JSON.
 *
 * Same "who's allowed to see what" rules as the old Django serializer:
 *
 *   handover_location / handover_contact (where + how to pick the item up)
 *     -> always visible to the finder (item reporter) and admins
 *     -> only visible to the claimant once the claim is APPROVED
 *
 *   admin_note
 *     -> only ever visible to admins
 *
 *   private_details / verification_question / verification_answer
 *     -> only included at all when `includeAdminFields` is true
 *        (i.e. only for the admin-facing claim views)
 *
 * The caller passes in the logged-in user (`viewer`) so this file can
 * make that call itself, instead of every controller re-implementing
 * the same permission logic.
 */
function canSeeHandoverInfo(claim, viewer) {
  if (!viewer) return false;
  if (viewer.role === "admin") return true;
  if (claim.item_reporter_id === viewer.id) return true; // the finder always knows their own drop-off details
  if (claim.claimant_id === viewer.id && claim.status === "approved") return true; // claimant earns access once approved
  return false;
}

function serializeClaim(claim, { viewer = null, includeAdminFields = false } = {}) {
  const isAdmin = Boolean(viewer && viewer.role === "admin");
  const canSeeHandover = canSeeHandoverInfo(claim, viewer);

  const base = {
    id: claim.id,
    item: claim.item_id,
    item_title: claim.item_title,
    item_reporter_id: claim.item_reporter_id,
    item_status: claim.item_status,
    claimant: serializeUser({
      id: claim.claimant_id,
      email: claim.claimant_email,
      name: claim.claimant_name,
      role: claim.claimant_role,
      date_joined: claim.claimant_date_joined,
    }),
    proof: claim.proof,
    claim_reason: claim.claim_reason || "",
    identifying_information: claim.identifying_information || "",
    contact: claim.contact,
    status: claim.status,
    date: claim.date,
    reporter_response: claim.reporter_response,
    reporter_note: claim.reporter_note || "",
    admin_note: isAdmin ? (claim.admin_note || "") : null,
    approved_at: claim.approved_at,
    handover_status: claim.handover_status,
    handover_location: canSeeHandover ? claim.item_held_at : null,
    handover_contact: canSeeHandover ? claim.item_contact : null,
    handover_accepted_at: claim.handover_accepted_at,
    handover_declined_at: claim.handover_declined_at,
    returned_at: claim.returned_at,
  };

  if (includeAdminFields) {
    base.private_details = claim.item_private_details;
    base.verification_question = claim.item_verification_question;
    base.verification_answer = claim.item_verification_answer;
  }

  return base;
}

function serializeClaimList(claims, options) {
  return claims.map((c) => serializeClaim(c, options));
}

module.exports = { serializeClaim, serializeClaimList };
