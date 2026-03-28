require("dotenv").config();
require("./functions/bootstrapEnv");

if (!(process.env.FIREBASE_PRIVATE_KEY || "").trim()) {
  console.warn(
    "[tylerphotos] FIREBASE_PRIVATE_KEY is empty: Realtime Database calls may hang or fail. Add a service account key from Firebase Console → Project settings → Service accounts."
  );
}

const express = require("express");
const path = require("path");
const createApiApp = require("./functions/createApiApp");

const app = createApiApp();
const port = process.env.PORT || 3000;
const publicPath = path.join(__dirname, "public");

app.use(express.static(publicPath));

app.get("*", (_req, res) => {
  res.sendFile(path.join(publicPath, "index.html"));
});

app.listen(port, () => {
  console.log(`Tyler Photos listening on http://localhost:${port}`);
});
