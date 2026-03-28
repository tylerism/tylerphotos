const { getRecord } = require("../utils/realtimeDb");
const { verifyFirebaseIdToken } = require("../utils/verifyFirebaseIdToken");

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return res.status(401).json({ error: "Missing bearer token." });
    }

    const decoded = await verifyFirebaseIdToken(token);
    req.user = decoded;
    req.profile = await getRecord("users", decoded.uid);
    next();
  } catch (error) {
    return res.status(401).json({
      error: "Invalid or expired auth token.",
      details: error.message
    });
  }
}

module.exports = {
  requireAuth
};
