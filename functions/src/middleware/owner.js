const { getOwnerEmail, getOwnerUid } = require("../config/owner");
const { verifyFirebaseIdToken } = require("../utils/verifyFirebaseIdToken");

async function requireOwner(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return res.status(401).json({ error: "Missing bearer token." });
    }

    const decoded = await verifyFirebaseIdToken(token);
    req.user = decoded;

    const ownerEmail = getOwnerEmail();
    const ownerUid = getOwnerUid();

    const email = (decoded.email || "").toLowerCase();
    const uid = decoded.uid;

    const emailMatch = ownerEmail && email === ownerEmail;
    const uidMatch = ownerUid && uid === ownerUid;

    if (!emailMatch && !uidMatch) {
      return res.status(403).json({ error: "You are not allowed to manage albums." });
    }

    next();
  } catch (error) {
    return res.status(401).json({
      error: "Invalid or expired auth token.",
      details: error.message
    });
  }
}

module.exports = {
  requireOwner
};
