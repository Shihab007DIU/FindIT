const express = require("express");
const items = require("../controllers/itemController");
const { requireAuth } = require("../middleware/auth");
const { uploadItemImage } = require("../middleware/upload");

const router = express.Router();

// IMPORTANT: specific routes like /stats/ and /mine/ must be declared
// BEFORE the generic /:id/ route, or Express would treat "stats" as an id.
router.get("/stats/", items.stats);
router.get("/categories/", items.categories);
router.get("/mine/", requireAuth, items.mine);
router.get("/:id/matches/", items.matches);

router.get("/", items.list);
router.post("/", requireAuth, uploadItemImage.single("image"), items.create);

router.get("/:id/", items.getOne);
router.patch("/:id/", requireAuth, uploadItemImage.single("image"), items.update);
router.delete("/:id/", requireAuth, items.remove);

module.exports = router;
