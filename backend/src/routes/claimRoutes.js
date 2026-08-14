const express = require("express");
const claims = require("../controllers/claimController");
const { requireAuth, requireAdmin } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth); // every claim route requires a logged-in user

router.get("/pending/", requireAdmin, claims.pending);
router.get("/on-my-items/", claims.onMyItems);

router.get("/", claims.list);
router.post("/", claims.create);

router.get("/:id/", claims.getOne);
router.patch("/:id/", claims.updateStatus); // admin-only check happens inside the controller
router.delete("/:id/", claims.remove);

router.patch("/:id/reporter-feedback/", claims.reporterFeedback);
router.post("/:id/accept-handover/", claims.acceptHandover);
router.post("/:id/decline-handover/", claims.declineHandover);
router.post("/:id/confirm-receipt/", claims.confirmReceipt);
router.post("/:id/mark-returned/", requireAdmin, claims.markReturned);

module.exports = router;
