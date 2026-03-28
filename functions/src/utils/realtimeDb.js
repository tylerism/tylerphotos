const { getDatabase } = require("../config/firebaseAdmin");

function createRecord(type, payload = {}, overrides = {}) {
  const timestamp = new Date().toISOString();

  return {
    ...payload,
    ...overrides,
    type,
    updatedAt: timestamp,
    createdAt: payload.createdAt || overrides.createdAt || timestamp
  };
}

async function listRecords(path) {
  const snapshot = await getDatabase().ref(path).get();

  if (!snapshot.exists()) {
    return [];
  }

  const value = snapshot.val();

  return Object.entries(value).map(([id, item]) => ({
    id,
    ...item
  }));
}

async function getRecord(path, id) {
  const snapshot = await getDatabase().ref(`${path}/${id}`).get();

  if (!snapshot.exists()) {
    return null;
  }

  return {
    id,
    ...snapshot.val()
  };
}

async function saveRecord(path, id, payload) {
  await getDatabase().ref(`${path}/${id}`).set(payload);
  return getRecord(path, id);
}

async function patchRecord(path, id, payload) {
  await getDatabase().ref(`${path}/${id}`).update({
    ...payload,
    updatedAt: new Date().toISOString()
  });
  return getRecord(path, id);
}

async function deleteRecord(path, id) {
  await getDatabase().ref(`${path}/${id}`).remove();
}

module.exports = {
  createRecord,
  listRecords,
  getRecord,
  saveRecord,
  patchRecord,
  deleteRecord
};
