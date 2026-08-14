/**
 * upload.js
 * ---------
 * Configures multer (the library that parses multipart/form-data,
 * i.e. forms that include a file). We save uploaded photos straight
 * to disk under /uploads, and store only the relative path
 * ("items/xyz.jpg") in MySQL — never the file itself.
 *
 * app.js serves the /uploads folder statically at /media, so a
 * stored path like "items/xyz.jpg" becomes downloadable at
 * http://localhost:8000/media/items/xyz.jpg — the same URL shape the
 * frontend already expects from Django's MEDIA_URL.
 */
const fs = require("fs");
const path = require("path");
const multer = require("multer");

const UPLOAD_ROOT = path.join(__dirname, "..", "..", "uploads");

function storageFor(subfolder) {
  const dir = path.join(UPLOAD_ROOT, subfolder);
  fs.mkdirSync(dir, { recursive: true });

  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, dir),
    filename: (req, file, cb) => {
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
      cb(null, `${unique}${path.extname(file.originalname)}`);
    },
  });
}

const imageFileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith("image/")) return cb(null, true);
  cb(new Error("Only image files are allowed."));
};

// For item photos ("image" field) -> saved under uploads/items/
const uploadItemImage = multer({ storage: storageFor("items"), fileFilter: imageFileFilter });

// For finder-response proof photos ("proof" field) -> uploads/finder_responses/
const uploadProofImage = multer({ storage: storageFor("finder_responses"), fileFilter: imageFileFilter });

module.exports = { uploadItemImage, uploadProofImage };
