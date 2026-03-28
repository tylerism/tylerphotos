require("./bootstrapEnv");

const { onRequest } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const createApiApp = require("./createApiApp");

setGlobalOptions({ region: "us-central1", maxInstances: 10 });

exports.api = onRequest(
  {
    cors: true,
    invoker: "public"
  },
  createApiApp()
);
