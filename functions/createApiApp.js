const express = require("express");
const albumRoutes = require("./src/routes/albums");
const meRoutes = require("./src/routes/me");

// Same values as the Firebase web SDK config (safe to expose to the browser).
const DEFAULT_CLIENT_FIREBASE = {
  apiKey: "AIzaSyCI59pe0Uiacmnn0XzB2UOURH7lgCq39HU",
  authDomain: "tylerphotos-30990.firebaseapp.com",
  databaseURL: "https://tylerphotos-30990-default-rtdb.firebaseio.com",
  projectId: "tylerphotos-30990",
  storageBucket: "tylerphotos-30990.firebasestorage.app",
  messagingSenderId: "159874138076",
  appId: "1:159874138076:web:0371df0d01c4e5e75f1919"
};

function createApiApp() {
  const app = express();

  app.use(require("cors")());
  app.use(express.json({ limit: "10mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      app: "tylerphotos",
      timestamp: new Date().toISOString()
    });
  });

  app.get("/api/config", (_req, res) => {
    res.json({
      firebase: {
        apiKey: process.env.FIREBASE_API_KEY || DEFAULT_CLIENT_FIREBASE.apiKey,
        authDomain:
          process.env.FIREBASE_AUTH_DOMAIN || DEFAULT_CLIENT_FIREBASE.authDomain,
        databaseURL:
          process.env.FIREBASE_DATABASE_URL || DEFAULT_CLIENT_FIREBASE.databaseURL,
        projectId:
          process.env.FIREBASE_PROJECT_ID || DEFAULT_CLIENT_FIREBASE.projectId,
        storageBucket:
          process.env.FIREBASE_STORAGE_BUCKET ||
          DEFAULT_CLIENT_FIREBASE.storageBucket,
        messagingSenderId:
          process.env.FIREBASE_MESSAGING_SENDER_ID ||
          DEFAULT_CLIENT_FIREBASE.messagingSenderId,
        appId: process.env.FIREBASE_APP_ID || DEFAULT_CLIENT_FIREBASE.appId
      }
    });
  });

  app.use("/api/me", meRoutes);
  app.use("/api/albums", albumRoutes);

  return app;
}

module.exports = createApiApp;
