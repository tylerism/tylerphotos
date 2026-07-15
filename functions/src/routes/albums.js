const express = require("express");
const crypto = require("crypto");
const { getDatabase, getStorageBucket } = require("../config/firebaseAdmin");
const { getRecord, saveRecord, deleteRecord, patchRecord } = require("../utils/realtimeDb");
const { requireOwner } = require("../middleware/owner");

const router = express.Router();

/** Case-insensitive uniqueness key: basename only, trimmed, lowercased. */
function photoNameKey(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  const base = s.replace(/^.*[/\\]/, "");
  return base.toLowerCase();
}

function photosObjectToArray(photosVal) {
  if (!photosVal || typeof photosVal !== "object") return [];
  return Object.entries(photosVal)
    .map(([id, item]) => ({ id, ...item }))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

function stripPhotosForList(raw) {
  if (!raw) return null;
  const { photos, ...meta } = raw;
  const list = photosObjectToArray(photos);
  return {
    ...meta,
    photoCount: list.length,
    coverUrl: list[0]?.thumbUrl || list[0]?.url || null
  };
}

function albumWithPhotosArray(raw) {
  if (!raw) return null;
  const { photos, ...meta } = raw;
  return {
    ...meta,
    photos: photosObjectToArray(photos)
  };
}

/** Paginated slice for album detail (default limit 20). */
function albumWithPhotoPage(raw, offset, limit) {
  const all = photosObjectToArray(raw.photos);
  const total = all.length;
  const slice = all.slice(offset, offset + limit);
  return {
    id: raw.id,
    type: raw.type,
    title: raw.title,
    description: raw.description,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    photos: slice,
    photoTotal: total,
    photoOffset: offset,
    photoLimit: limit
  };
}

const DB_TIMEOUT_MS = 20000;

router.get("/", async (_req, res) => {
  try {
    const snapshot = await Promise.race([
      getDatabase().ref("albums").get(),
      new Promise((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                "Realtime Database did not respond in time. For local dev, set FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in .env (Firebase → Project settings → Service accounts)."
              )
            ),
          DB_TIMEOUT_MS
        )
      )
    ]);
    if (!snapshot.exists()) {
      return res.json([]);
    }

    const value = snapshot.val();
    const rows = Object.entries(value).map(([id, item]) => ({
      id,
      ...item
    }));

    const summarized = rows
      .map(stripPhotosForList)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    res.json(summarized);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get("/:albumId", async (req, res) => {
  try {
    const album = await Promise.race([
      getRecord("albums", req.params.albumId),
      new Promise((_, reject) =>
        setTimeout(
          () =>
            reject(
              new Error(
                "Realtime Database timed out. Add Firebase Admin credentials in .env for local development."
              )
            ),
          DB_TIMEOUT_MS
        )
      )
    ]);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "20"), 10) || 20));
    const offset = Math.max(0, parseInt(String(req.query.offset || "0"), 10) || 0);
    res.json(albumWithPhotoPage(album, offset, limit));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch("/:albumId", requireOwner, async (req, res) => {
  try {
    const { albumId } = req.params;
    const album = await getRecord("albums", albumId);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }

    const hasTitle = Object.prototype.hasOwnProperty.call(req.body || {}, "title");
    const hasDescription = Object.prototype.hasOwnProperty.call(req.body || {}, "description");
    if (!hasTitle && !hasDescription) {
      return res.status(400).json({ error: "Provide title and/or description to update." });
    }

    const payload = {};
    if (hasTitle) {
      const title = String(req.body.title || "").trim();
      if (!title) {
        return res.status(400).json({ error: "Title cannot be empty." });
      }
      payload.title = title;
    }
    if (hasDescription) {
      payload.description = String(req.body.description || "").trim();
    }

    await patchRecord("albums", albumId, payload);
    const next = await getRecord("albums", albumId);
    res.json(albumWithPhotoPage(next, 0, 20));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/:albumId/photos/batch-delete", requireOwner, async (req, res) => {
  try {
    const { albumId } = req.params;
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids.map((x) => String(x).trim()).filter(Boolean) : [];
    const ids = [...new Set(rawIds)];
    if (ids.length === 0) {
      return res.status(400).json({ error: "Provide a non-empty ids array." });
    }

    const album = await getRecord("albums", albumId);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }

    const photos = photosObjectToArray(album.photos);
    const idSet = new Set(ids);
    const targets = photos.filter((p) => idSet.has(p.id));
    if (targets.length !== ids.length) {
      return res.status(400).json({ error: "One or more photo ids are not in this album." });
    }

    const deleteOps = targets.flatMap((p) => {
      const paths = [p.path];
      if (p.displayPath) paths.push(p.displayPath);
      if (p.thumbPath) paths.push(p.thumbPath);
      return paths.map((storagePath) =>
        getStorageBucket().file(storagePath).delete({ ignoreNotFound: true }).catch(() => {})
      );
    });
    await Promise.all(deleteOps);

    const updates = {};
    for (const id of ids) {
      updates[`albums/${albumId}/photos/${id}`] = null;
    }
    updates[`albums/${albumId}/updatedAt`] = new Date().toISOString();
    await getDatabase().ref().update(updates);

    res.json({ ok: true, deleted: ids.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", requireOwner, async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim();

    if (!title) {
      return res.status(400).json({ error: "Title is required." });
    }

    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const album = {
      type: "album",
      title,
      description,
      createdAt: timestamp,
      updatedAt: timestamp
    };

    await saveRecord("albums", id, album);
    res.status(201).json({ id, ...album, photos: [] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/:albumId/photos", requireOwner, async (req, res) => {
  try {
    const { albumId } = req.params;
    const album = await getRecord("albums", albumId);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }

    const items = Array.isArray(req.body?.photos) ? req.body.photos : [];
    if (items.length === 0) {
      return res.status(400).json({ error: "Provide a non-empty photos array." });
    }

    const existingPhotos = photosObjectToArray(album.photos);
    const takenKeys = new Set(
      existingPhotos.map((p) => photoNameKey(p.fileName)).filter(Boolean)
    );

    for (const item of items) {
      const fileName = String(item.fileName || "").trim();
      if (!fileName) {
        return res.status(400).json({
          error: "Each photo must include fileName (the original filename) so duplicates can be prevented."
        });
      }
      const key = photoNameKey(fileName);
      if (!key) {
        return res.status(400).json({ error: "Invalid fileName." });
      }
      if (takenKeys.has(key)) {
        return res.status(400).json({
          error: `A photo named "${fileName}" already exists in this album (file names are unique per album, case-insensitive).`
        });
      }
      takenKeys.add(key);
    }

    const updates = {};
    const now = new Date().toISOString();

    for (const item of items) {
      const id = String(item.id || "").trim();
      const url = String(item.url || "").trim();
      const path = String(item.path || "").trim();
      const fileName = String(item.fileName || "").trim();
      if (!id || !url || !path) {
        return res.status(400).json({
          error: "Each photo needs id, url, and path (storage object path)."
        });
      }
      const row = {
        url,
        path,
        fileName,
        createdAt: item.createdAt || now
      };
      const originalUrl = String(item.originalUrl || "").trim();
      const displayPath = String(item.displayPath || "").trim();
      const thumbUrl = String(item.thumbUrl || "").trim();
      const thumbPath = String(item.thumbPath || "").trim();
      if (originalUrl) row.originalUrl = originalUrl;
      if (displayPath) row.displayPath = displayPath;
      if (thumbUrl) row.thumbUrl = thumbUrl;
      if (thumbPath) row.thumbPath = thumbPath;
      updates[`albums/${albumId}/photos/${id}`] = row;
    }

    updates[`albums/${albumId}/updatedAt`] = now;
    await getDatabase().ref().update(updates);

    const next = await getRecord("albums", albumId);
    res.status(201).json(albumWithPhotosArray(next));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:albumId/photos/:photoId", requireOwner, async (req, res) => {
  try {
    const { albumId, photoId } = req.params;
    const album = await getRecord("albums", albumId);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }

    const photos = photosObjectToArray(album.photos);
    const target = photos.find((p) => p.id === photoId);
    if (!target) {
      return res.status(404).json({ error: "Photo not found." });
    }

    try {
      const paths = [target.path];
      if (target.displayPath) paths.push(target.displayPath);
      if (target.thumbPath) paths.push(target.thumbPath);
      await Promise.all(
        paths.map((storagePath) =>
          getStorageBucket().file(storagePath).delete({ ignoreNotFound: true }).catch(() => {})
        )
      );
    } catch (e) {
      // Continue removing DB reference even if file is already gone
    }

    await getDatabase().ref(`albums/${albumId}/photos/${photoId}`).remove();
    await getDatabase().ref(`albums/${albumId}/updatedAt`).set(new Date().toISOString());

    const next = await getRecord("albums", albumId);
    res.json(albumWithPhotosArray(next));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:albumId", requireOwner, async (req, res) => {
  try {
    const { albumId } = req.params;
    const album = await getRecord("albums", albumId);
    if (!album) {
      return res.status(404).json({ error: "Album not found." });
    }

    const photos = photosObjectToArray(album.photos);
    const deleteOps = photos.flatMap((p) => {
      const paths = [p.path];
      if (p.displayPath) paths.push(p.displayPath);
      if (p.thumbPath) paths.push(p.thumbPath);
      return paths.map((storagePath) =>
        getStorageBucket().file(storagePath).delete({ ignoreNotFound: true }).catch(() => {})
      );
    });
    await Promise.all(deleteOps);

    await deleteRecord("albums", albumId);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
