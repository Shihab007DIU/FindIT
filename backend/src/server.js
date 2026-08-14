require("dotenv").config();
const app = require("./app");

const PORT = process.env.PORT || 8000;

app.listen(PORT, () => {
  console.log(`✅ FindIt API listening on http://127.0.0.1:${PORT}`);
  console.log(`   Uploaded images served from http://127.0.0.1:${PORT}/media/...`);
});
