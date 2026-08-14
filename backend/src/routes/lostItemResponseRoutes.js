const express = require("express");
const responses = require("../controllers/lostItemResponseController");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { uploadProofImage } = require("../middleware/upload");

const router = express.Router();
router.use(requireAuth); // every lost-item-response route requires a logged-in user

router.get("/mine/", responses.mine);
router.get("/on-my-lost-items/", responses.onMyLostItems);
router.get("/pending/", requireAdmin, responses.pending);

router.get("/", responses.list);
router.post("/", uploadProofImage.single("proof"), responses.create);

router.get("/:id/", responses.getOne);

router.post("/:id/verify/", requireAdmin, responses.verify);
router.post("/:id/reject/", requireAdmin, responses.reject);
router.post("/:id/accept-handover/", responses.acceptHandover);
router.post("/:id/decline-handover/", responses.declineHandover);
router.post("/:id/confirm-receipt/", responses.confirmReceipt);

module.exports = router;
