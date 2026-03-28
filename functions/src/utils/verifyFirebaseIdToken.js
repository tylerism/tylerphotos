/**
 * Verifies a Firebase Auth ID token using the Identity Toolkit REST API.
 * Works without a service account (uses the same Web API key as the client).
 * @see https://cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/lookup
 */

const DEFAULT_API_KEY = "AIzaSyCI59pe0Uiacmnn0XzB2UOURH7lgCq39HU";

async function verifyFirebaseIdToken(idToken) {
  const apiKey = (process.env.FIREBASE_API_KEY || DEFAULT_API_KEY).trim();
  if (!apiKey) {
    throw new Error("FIREBASE_API_KEY is not set.");
  }

  const url = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken })
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data.users?.length) {
    const msg = data.error?.message || "Invalid or expired ID token.";
    const err = new Error(msg);
    err.code = data.error?.message?.includes("INVALID_ID_TOKEN")
      ? "auth/invalid-id-token"
      : "auth/invalid-credential";
    throw err;
  }

  const u = data.users[0];
  return {
    uid: u.localId,
    email: u.email || undefined,
    email_verified: u.emailVerified
  };
}

module.exports = { verifyFirebaseIdToken };
