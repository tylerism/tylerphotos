/**
 * Defaults for single-tenant deploys when Cloud Functions / local .env omit vars.
 * Override with env or .env anytime.
 */
const DEFAULTS = {
  FIREBASE_API_KEY: "AIzaSyCI59pe0Uiacmnn0XzB2UOURH7lgCq39HU",
  OWNER_EMAIL: "tylerism@gmail.com"
};

for (const [key, value] of Object.entries(DEFAULTS)) {
  if (!(process.env[key] || "").toString().trim()) {
    process.env[key] = value;
  }
}
