const admin = require("firebase-admin");

let firebaseAdminApp;

function getPrivateKey() {
  const value = process.env.FIREBASE_PRIVATE_KEY;
  return value ? value.replace(/\\n/g, "\n") : undefined;
}

function getFirebaseAdmin() {
  if (firebaseAdminApp) {
    return firebaseAdminApp;
  }

  if (admin.apps.length > 0) {
    firebaseAdminApp = admin.app();
    return firebaseAdminApp;
  }

  const databaseURL =
    process.env.FIREBASE_DATABASE_URL ||
    "https://tylerphotos-30990-default-rtdb.firebaseio.com";
  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET ||
    "tylerphotos-30990.firebasestorage.app";
  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GCLOUD_PROJECT ||
    process.env.GCP_PROJECT ||
    "tylerphotos-30990";

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = getPrivateKey();
  const hasServiceAccount = Boolean(clientEmail && privateKey);

  if (hasServiceAccount) {
    firebaseAdminApp = admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey
      }),
      databaseURL,
      storageBucket
    });
  } else {
    firebaseAdminApp = admin.initializeApp({
      projectId,
      databaseURL,
      storageBucket
    });
  }

  return firebaseAdminApp;
}

function getDatabase() {
  return getFirebaseAdmin().database();
}

function getAuth() {
  return getFirebaseAdmin().auth();
}

function getStorageBucket() {
  return getFirebaseAdmin().storage().bucket();
}

module.exports = {
  getAuth,
  getDatabase,
  getStorageBucket
};
