const DEFAULT_OWNER_EMAIL = "tylerism@gmail.com";

function getOwnerEmail() {
  const v = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  return v || DEFAULT_OWNER_EMAIL;
}

function getOwnerUid() {
  return (process.env.OWNER_UID || "").trim();
}

module.exports = { getOwnerEmail, getOwnerUid, DEFAULT_OWNER_EMAIL };
