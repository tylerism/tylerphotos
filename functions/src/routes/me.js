const express = require("express");
const { getOwnerEmail, getOwnerUid } = require("../config/owner");
const { verifyFirebaseIdToken } = require("../utils/verifyFirebaseIdToken");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return res.json({ user: null, isOwner: false });
    }

    const decoded = await verifyFirebaseIdToken(token);
    const ownerEmail = getOwnerEmail();
    const ownerUid = getOwnerUid();

    const email = (decoded.email || "").toLowerCase();
    const isOwner =
      (ownerEmail && email === ownerEmail) || (ownerUid && decoded.uid === ownerUid);

    res.json({
      user: { uid: decoded.uid, email: decoded.email || null },
      isOwner: Boolean(isOwner)
    });
  } catch (err) {
    console.warn("[api/me] token verify failed:", err.message);
    res.json({ user: null, isOwner: false });
  }
});

module.exports = router;
