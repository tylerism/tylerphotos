import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getDatabase,
  ref as dbRef,
  get,
  update,
  remove,
  set
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyCI59pe0Uiacmnn0XzB2UOURH7lgCq39HU",
  authDomain: "tylerphotos-30990.firebaseapp.com",
  databaseURL: "https://tylerphotos-30990-default-rtdb.firebaseio.com",
  projectId: "tylerphotos-30990",
  storageBucket: "tylerphotos-30990.firebasestorage.app",
  messagingSenderId: "159874138076",
  appId: "1:159874138076:web:0371df0d01c4e5e75f1919"
};

const CONTACT_EMAIL = "tylerism@gmail.com";

/** Required to submit “Create account” (not your login password). */
const ACCOUNT_CREATION_CODE = "OMGLOVE!";

const state = {
  firebaseApp: null,
  auth: null,
  db: null,
  storage: null,
  user: null,
  idToken: null,
  isOwner: false,
  authReady: false,
  loginUiMode: "signin"
};

/** Tear down album page scroll/observer/listeners before re-render or leave. */
let albumViewCleanup = null;

function formatAuthError(err) {
  const code = err?.code || "";
  if (code === "auth/configuration-not-found") {
    return (
      "Email/Password sign-in is not enabled for this Firebase project. " +
      "Open Firebase Console → Authentication → Get started → Sign-in method → Email/Password → Enable."
    );
  }
  if (code === "auth/email-already-in-use") {
    return "That email already has an account. Use Sign in instead.";
  }
  if (code === "auth/weak-password") {
    return "Password is too weak. Use at least 6 characters.";
  }
  if (code === "auth/invalid-email") {
    return "Enter a valid email address.";
  }
  if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
    return "Incorrect email or password.";
  }
  return err?.message || "Something went wrong.";
}

const appEl = document.querySelector("#app");
const lightboxEl = document.querySelector("#lightbox");
const lightboxImage = lightboxEl.querySelector(".lightbox-image");
const lightboxCounter = lightboxEl.querySelector(".lightbox-counter");
const footerYear = document.querySelector("#footer-year");

let lightboxPhotos = [];
let lightboxIndex = 0;
/** Album page: () => server photoTotal (updates as more pages load). */
let lightboxGetPhotoTotal = null;
/** Album page: async () => number of photos appended (0 if none). */
let lightboxLoadMore = null;
let lightboxLoadingMore = false;

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getPath() {
  const p = window.location.pathname.replace(/\/$/, "") || "/";
  return p;
}

function parseRoute() {
  const path = getPath();
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "albums" && parts[1]) {
    return { name: "album", albumId: parts[1] };
  }
  if (parts[0] === "albums") {
    return { name: "albums" };
  }
  if (parts[0] === "contact") {
    return { name: "contact" };
  }
  if (parts[0] === "login") {
    return { name: "login" };
  }
  return { name: "home" };
}

function navigate(path) {
  window.history.pushState(null, "", path);
  render().catch((err) => {
    console.error(err);
    appEl.innerHTML = `<p class="page-sub" style="color:#e8a598">Could not load this page. Try refreshing.</p>`;
  });
}

/** Clicks on text inside <a> can use a Text node as target, which has no .closest(). */
function clickTargetElement(target) {
  if (!target) return null;
  if (target.nodeType === Node.ELEMENT_NODE) return target;
  if (target.parentElement) return target.parentElement;
  return null;
}

function syncHeaderAuth() {
  const wrap = document.querySelector("#header-auth");
  if (!wrap) return;
  if (state.authReady && state.user) {
    const manage =
      state.isOwner
        ? `<a href="/albums" class="header-manage" data-link>Manage albums</a>`
        : "";
    wrap.innerHTML = `${manage}<button type="button" class="header-sign-out" id="header-sign-out">Sign out</button>`;
  } else {
    wrap.innerHTML = "";
  }
}

function setNavCurrent() {
  const path = getPath();
  document.querySelectorAll(".site-nav a").forEach((a) => {
    const href = a.getAttribute("href");
    const active =
      href === "/"
        ? path === "/"
        : path === href || (href !== "/" && path.startsWith(href + "/"));
    a.toggleAttribute("aria-current", active ? "page" : false);
  });
}

function initFirebase() {
  if (state.firebaseApp) return;
  state.firebaseApp = initializeApp(firebaseConfig);
  state.auth = getAuth(state.firebaseApp);
  state.db = getDatabase(state.firebaseApp);
  state.storage = getStorage(state.firebaseApp);
}

async function refreshSession() {
  if (!state.user) {
    state.idToken = null;
    state.isOwner = false;
    return;
  }
  state.idToken = await state.user.getIdToken();
  const email = (state.user.email || "").toLowerCase();
  state.isOwner = email === CONTACT_EMAIL.toLowerCase();
}

function requireOwnerAction() {
  if (!state.isOwner) {
    throw new Error("You are not allowed to manage albums.");
  }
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

function photoStoragePaths(photo) {
  const paths = [photo?.path];
  if (photo?.displayPath) paths.push(photo.displayPath);
  if (photo?.thumbPath) paths.push(photo.thumbPath);
  return paths.filter(Boolean);
}

async function deleteStoragePaths(paths) {
  const unique = [...new Set(paths.filter(Boolean))];
  await Promise.all(
    unique.map((storagePath) =>
      deleteObject(ref(state.storage, storagePath)).catch(() => {})
    )
  );
}

async function getAlbumRaw(albumId) {
  const snap = await get(dbRef(state.db, `albums/${albumId}`));
  if (!snap.exists()) return null;
  return { id: albumId, ...snap.val() };
}

async function fetchAlbumsList() {
  const snap = await get(dbRef(state.db, "albums"));
  if (!snap.exists()) return [];
  const value = snap.val();
  return Object.entries(value)
    .map(([id, item]) => stripPhotosForList({ id, ...item }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function fetchAlbumPage(albumId, offset = 0, limit = 20) {
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  const pageLimit = Math.min(100, Math.max(1, limit));
  const pageOffset = Math.max(0, offset);
  return albumWithPhotoPage(album, pageOffset, pageLimit);
}

async function createAlbum(title, description) {
  requireOwnerAction();
  const id = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const album = {
    type: "album",
    title,
    description,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  await set(dbRef(state.db, `albums/${id}`), album);
  return { id, ...album, photos: [] };
}

async function updateAlbum(albumId, { title, description }) {
  requireOwnerAction();
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  const payload = {};
  if (title !== undefined) {
    const nextTitle = String(title || "").trim();
    if (!nextTitle) throw new Error("Title cannot be empty.");
    payload.title = nextTitle;
  }
  if (description !== undefined) {
    payload.description = String(description || "").trim();
  }
  if (!Object.keys(payload).length) {
    throw new Error("Provide title and/or description to update.");
  }
  await update(dbRef(state.db, `albums/${albumId}`), {
    ...payload,
    updatedAt: new Date().toISOString()
  });
  return fetchAlbumPage(albumId, 0, 20);
}

async function registerAlbumPhotos(albumId, photos) {
  requireOwnerAction();
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  if (!Array.isArray(photos) || photos.length === 0) {
    throw new Error("Provide a non-empty photos array.");
  }

  const existingPhotos = photosObjectToArray(album.photos);
  const takenKeys = new Set(
    existingPhotos.map((p) => photoNameKey(p.fileName)).filter(Boolean)
  );

  for (const item of photos) {
    const fileName = String(item.fileName || "").trim();
    if (!fileName) {
      throw new Error(
        "Each photo must include fileName (the original filename) so duplicates can be prevented."
      );
    }
    const key = photoNameKey(fileName);
    if (!key) throw new Error("Invalid fileName.");
    if (takenKeys.has(key)) {
      throw new Error(
        `A photo named "${fileName}" already exists in this album (file names are unique per album, case-insensitive).`
      );
    }
    takenKeys.add(key);
  }

  const updates = {};
  const now = new Date().toISOString();
  for (const item of photos) {
    const id = String(item.id || "").trim();
    const url = String(item.url || "").trim();
    const path = String(item.path || "").trim();
    const fileName = String(item.fileName || "").trim();
    if (!id || !url || !path) {
      throw new Error("Each photo needs id, url, and path (storage object path).");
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
  await update(dbRef(state.db), updates);
}

async function deleteAlbumPhoto(albumId, photoId) {
  requireOwnerAction();
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  const target = photosObjectToArray(album.photos).find((p) => p.id === photoId);
  if (!target) throw new Error("Photo not found.");
  await deleteStoragePaths(photoStoragePaths(target));
  await remove(dbRef(state.db, `albums/${albumId}/photos/${photoId}`));
  await set(dbRef(state.db, `albums/${albumId}/updatedAt`), new Date().toISOString());
}

async function batchDeleteAlbumPhotos(albumId, ids) {
  requireOwnerAction();
  const uniqueIds = [...new Set((ids || []).map((x) => String(x).trim()).filter(Boolean))];
  if (!uniqueIds.length) throw new Error("Provide a non-empty ids array.");
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  const photos = photosObjectToArray(album.photos);
  const idSet = new Set(uniqueIds);
  const targets = photos.filter((p) => idSet.has(p.id));
  if (targets.length !== uniqueIds.length) {
    throw new Error("One or more photo ids are not in this album.");
  }
  await deleteStoragePaths(targets.flatMap(photoStoragePaths));
  const updates = {};
  for (const id of uniqueIds) {
    updates[`albums/${albumId}/photos/${id}`] = null;
  }
  updates[`albums/${albumId}/updatedAt`] = new Date().toISOString();
  await update(dbRef(state.db), updates);
}

async function deleteAlbum(albumId) {
  requireOwnerAction();
  const album = await getAlbumRaw(albumId);
  if (!album) throw new Error("Album not found.");
  const photos = photosObjectToArray(album.photos);
  await deleteStoragePaths(photos.flatMap(photoStoragePaths));
  await remove(dbRef(state.db, `albums/${albumId}`));
}

function fileExtension(filename = "") {
  const m = /\.[a-z0-9]+$/i.exec(filename);
  return m ? m[0].toLowerCase() : ".jpg";
}

/** Grid: `thumbUrl`. Lightbox: `url` (web JPEG). Full download: `originalUrl` or `url`. */
function photoFullDownloadUrl(photo) {
  const u = photo?.originalUrl || photo?.url;
  return String(u || "").trim();
}

/**
 * Client-side JPEG derivatives (Firebase-friendly: compress before upload).
 * @see https://firebase.google.com/docs/storage
 */
const WEB_JPEG_MAX_BYTES = 1024 * 1024;
const WEB_MAX_LONG_EDGE_START = 2400;
const WEB_MIN_LONG_EDGE = 720;
const WEB_FLOOR_LONG_EDGE = 480;
const WEB_JPEG_QUALITY_STEPS = [0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34, 0.28];

const THUMB_JPEG_MAX_BYTES = 200 * 1024;
const THUMB_MAX_LONG_EDGE_START = 480;
const THUMB_MIN_LONG_EDGE = 320;
const THUMB_FLOOR_LONG_EDGE = 240;
const THUMB_JPEG_QUALITY_STEPS = [0.78, 0.68, 0.58, 0.48, 0.38];

async function buildResizedJpegBlob(img, w, h, opts) {
  const {
    maxBytes,
    maxLongEdgeStart,
    minLongEdge,
    floorLongEdge,
    qualitySteps
  } = opts;

  function canvasForMaxSide(maxSide) {
    let tw = w;
    let th = h;
    const longest = Math.max(w, h);
    if (longest > maxSide) {
      if (w >= h) {
        tw = maxSide;
        th = Math.round((h / w) * maxSide);
      } else {
        th = maxSide;
        tw = Math.round((w / h) * maxSide);
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, tw, th);
    return canvas;
  }

  async function canvasToJpeg(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", quality);
    });
  }

  let maxSide = Math.min(maxLongEdgeStart, Math.max(w, h));
  while (maxSide >= minLongEdge) {
    const canvas = canvasForMaxSide(maxSide);
    if (!canvas) return null;
    for (const q of qualitySteps) {
      const blob = await canvasToJpeg(canvas, q);
      if (blob.size <= maxBytes) return blob;
    }
    if (Math.max(w, h) <= maxSide) break;
    maxSide = Math.round(maxSide * 0.82);
  }

  let side = Math.min(minLongEdge, Math.max(w, h));
  while (side >= floorLongEdge) {
    const canvas = canvasForMaxSide(side);
    if (!canvas) return null;
    for (const q of qualitySteps) {
      const blob = await canvasToJpeg(canvas, q);
      if (blob.size <= maxBytes) return blob;
    }
    if (Math.max(w, h) <= side) break;
    side = Math.round(side * 0.85);
  }

  const canvas = canvasForMaxSide(floorLongEdge);
  if (!canvas) return null;
  const lastQ = qualitySteps[qualitySteps.length - 1];
  return canvasToJpeg(canvas, lastQ);
}

/** Decode once; build web (lightbox) and thumb (grid) JPEGs. */
async function buildPhotoDerivatives(file) {
  if (!file?.type?.startsWith("image/") || file.type === "image/svg+xml") {
    return { webBlob: null, thumbBlob: null };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = objectUrl;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return { webBlob: null, thumbBlob: null };

    const [webBlob, thumbBlob] = await Promise.all([
      buildResizedJpegBlob(img, w, h, {
        maxBytes: WEB_JPEG_MAX_BYTES,
        maxLongEdgeStart: WEB_MAX_LONG_EDGE_START,
        minLongEdge: WEB_MIN_LONG_EDGE,
        floorLongEdge: WEB_FLOOR_LONG_EDGE,
        qualitySteps: WEB_JPEG_QUALITY_STEPS
      }),
      buildResizedJpegBlob(img, w, h, {
        maxBytes: THUMB_JPEG_MAX_BYTES,
        maxLongEdgeStart: THUMB_MAX_LONG_EDGE_START,
        minLongEdge: THUMB_MIN_LONG_EDGE,
        floorLongEdge: THUMB_FLOOR_LONG_EDGE,
        qualitySteps: THUMB_JPEG_QUALITY_STEPS
      })
    ]);
    return { webBlob, thumbBlob };
  } catch {
    return { webBlob: null, thumbBlob: null };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Match server: basename, trim, lowercase — one file name per album. */
function photoNameKey(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  const base = s.replace(/^.*[/\\]/, "");
  return base.toLowerCase();
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i);
    }
  }

  const n = Math.min(concurrency, Math.max(1, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

async function uploadPhotoFile(albumId, file) {
  const photoId = crypto.randomUUID();
  const storagePath = `albums/${albumId}/${photoId}${fileExtension(file.name)}`;
  const storageRef = ref(state.storage, storagePath);
  await uploadBytes(storageRef, file, {
    contentType: file.type || "image/jpeg"
  });
  const originalUrl = await getDownloadURL(storageRef);

  const { webBlob, thumbBlob } = await buildPhotoDerivatives(file);
  if (!webBlob && !thumbBlob) {
    return {
      id: photoId,
      url: originalUrl,
      path: storagePath,
      fileName: file.name || "image.jpg"
    };
  }

  const row = {
    id: photoId,
    path: storagePath,
    fileName: file.name || "image.jpg",
    originalUrl,
    url: originalUrl
  };

  if (webBlob) {
    const webPath = `albums/${albumId}/${photoId}_web.jpg`;
    const webRef = ref(state.storage, webPath);
    await uploadBytes(webRef, webBlob, { contentType: "image/jpeg" });
    row.url = await getDownloadURL(webRef);
    row.displayPath = webPath;
    row.webBytes = webBlob.size;
  }

  if (thumbBlob) {
    const thumbPath = `albums/${albumId}/${photoId}_thumb.jpg`;
    const thumbRef = ref(state.storage, thumbPath);
    await uploadBytes(thumbRef, thumbBlob, { contentType: "image/jpeg" });
    row.thumbUrl = await getDownloadURL(thumbRef);
    row.thumbPath = thumbPath;
    row.thumbBytes = thumbBlob.size;
  }

  return row;
}

function openLightbox(photos, index, options = {}) {
  lightboxPhotos = photos;
  lightboxIndex = Math.max(0, Math.min(index, photos.length - 1));
  lightboxGetPhotoTotal =
    typeof options.getPhotoTotal === "function" ? options.getPhotoTotal : null;
  lightboxLoadMore = typeof options.loadMore === "function" ? options.loadMore : null;
  lightboxLoadingMore = false;
  lightboxEl.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  updateLightboxView();
  lightboxEl.querySelector(".lightbox-close").focus();
}

function closeLightbox() {
  lightboxEl.classList.add("hidden");
  document.body.style.overflow = "";
  lightboxPhotos = [];
  lightboxGetPhotoTotal = null;
  lightboxLoadMore = null;
  lightboxLoadingMore = false;
}

function lightboxDisplayTotal() {
  const fromServer = lightboxGetPhotoTotal ? lightboxGetPhotoTotal() : null;
  if (fromServer == null || !Number.isFinite(fromServer)) return lightboxPhotos.length;
  return Math.max(fromServer, lightboxPhotos.length, lightboxIndex + 1);
}

function updateLightboxView() {
  const photo = lightboxPhotos[lightboxIndex];
  if (!photo) return;
  const totalLabel = lightboxDisplayTotal();
  lightboxImage.src = photo.url;
  lightboxImage.alt = `Photo ${lightboxIndex + 1} of ${totalLabel}`;
  const loadingPart = lightboxLoadingMore ? " …" : "";
  lightboxCounter.textContent = `${lightboxIndex + 1} / ${totalLabel}${loadingPart}`;
  const dl = lightboxEl.querySelector(".lightbox-download");
  if (dl) {
    const full = photoFullDownloadUrl(photo);
    const name = photo.fileName || "photo.jpg";
    dl.dataset.downloadUrl = full;
    dl.dataset.downloadName = name;
    const hasFull = Boolean(photo.originalUrl);
    dl.hidden = !full;
    dl.title = hasFull ? `Download original: ${name}` : `Download: ${name}`;
  }
}

async function stepLightbox(delta) {
  if (!lightboxPhotos.length) return;
  const displayTotal = lightboxDisplayTotal();

  if (delta === 1) {
    if (lightboxIndex < lightboxPhotos.length - 1) {
      lightboxIndex += 1;
      updateLightboxView();
      return;
    }
    if (lightboxPhotos.length < displayTotal && lightboxLoadMore && !lightboxLoadingMore) {
      lightboxLoadingMore = true;
      updateLightboxView();
      try {
        const added = await lightboxLoadMore();
        lightboxLoadingMore = false;
        if (added > 0 && lightboxIndex + 1 < lightboxPhotos.length) {
          lightboxIndex += 1;
          updateLightboxView();
          return;
        }
        updateLightboxView();
        return;
      } catch {
        lightboxLoadingMore = false;
        updateLightboxView();
        return;
      }
    }
    lightboxIndex = 0;
    updateLightboxView();
    return;
  }

  if (delta === -1) {
    if (lightboxIndex > 0) {
      lightboxIndex -= 1;
      updateLightboxView();
      return;
    }
    lightboxIndex = lightboxPhotos.length - 1;
    updateLightboxView();
  }
}

function bindLightboxUi() {
  lightboxEl.querySelector(".lightbox-close").addEventListener("click", closeLightbox);
  lightboxEl.querySelector(".lightbox-prev").addEventListener("click", () => {
    void stepLightbox(-1);
  });
  lightboxEl.querySelector(".lightbox-next").addEventListener("click", () => {
    void stepLightbox(1);
  });

  lightboxEl.querySelector(".lightbox-download")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget;
    const href = btn.dataset.downloadUrl;
    const filename = btn.dataset.downloadName || "photo.jpg";
    if (!href) return;
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  lightboxEl.addEventListener("click", (e) => {
    if (e.target === lightboxEl) closeLightbox();
  });

  window.addEventListener("keydown", (e) => {
    if (lightboxEl.classList.contains("hidden")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") void stepLightbox(-1);
    if (e.key === "ArrowRight") void stepLightbox(1);
  });
}

const HOME_RECENT_ALBUM_COUNT = 6;

function buildAlbumGridCardsHtml(list) {
  return list
    .map((a) => {
      const cover = a.coverUrl
        ? `<img src="${escapeHtml(a.coverUrl)}" alt="" loading="lazy" decoding="async" />`
        : `<div style="height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:0.85rem;">No photos yet</div>`;
      const count = typeof a.photoCount === "number" ? a.photoCount : 0;
      const del =
        state.isOwner && state.authReady
          ? `<button type="button" class="album-card-delete" data-album-delete="${escapeHtml(a.id)}" aria-label="Delete album">&times;</button>`
          : "";
      return `
      <div class="album-card-wrap">
        ${del}
        <a class="album-card" href="/albums/${escapeHtml(a.id)}" data-link>
          <div class="album-card-image">${cover}</div>
          <div class="album-card-body">
            <h2 class="album-card-title">${escapeHtml(a.title || "Untitled")}</h2>
            <p class="album-card-meta">${count} photo${count === 1 ? "" : "s"}</p>
          </div>
        </a>
      </div>`;
    })
    .join("");
}

function bindAlbumCardDeleteButtons() {
  appEl.querySelectorAll("[data-album-delete]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute("data-album-delete");
      if (!id || !window.confirm("Delete this album and all of its photos permanently?")) return;
      try {
        await refreshSession();
        await deleteAlbum(id);
        render();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

async function renderHome() {
  let recentSection = "";
  try {
    const data = await fetchAlbumsList();
    if (!Array.isArray(data)) {
      throw new Error("Albums data returned an unexpected shape.");
    }
    const recent = data.slice(0, HOME_RECENT_ALBUM_COUNT);
    if (recent.length > 0) {
      recentSection = `
    <section class="home-recent" aria-labelledby="home-recent-heading">
      <h2 id="home-recent-heading" class="home-recent-title">Recent albums</h2>
      <p class="home-recent-lead">Newest collections first.</p>
      <div class="album-grid">${buildAlbumGridCardsHtml(recent)}</div>
      <p class="home-recent-more"><a class="home-recent-link" href="/albums" data-link>View all albums</a></p>
    </section>`;
    }
  } catch (e) {
    recentSection = `<p class="page-sub home-recent-error" style="color:#e8a598">${escapeHtml(e.message)}</p>`;
  }

  appEl.innerHTML = `
    <section class="hero">
      <h1 class="hero-title">Life, unposed — moments you will want to relive.</h1>
      <p class="hero-lead">
        I am a photographer focused on real life and real events: the laughter between poses,
        the hands held in quiet rooms, the dance floor when nobody is performing for the camera.
        I am here to capture raw, honest frames you can share with the people who matter.
      </p>
      <a class="hero-cta" href="/albums" data-link>Browse albums</a>
    </section>
    ${recentSection}
    <div class="home-columns">
      <div class="home-block">
        <h2>Events &amp; gatherings</h2>
        <p>
          From intimate celebrations to late-night energy, I stay present so your gallery feels
          like the night actually felt — not a stiff shot list.
        </p>
      </div>
      <div class="home-block">
        <h2>Made to be shared</h2>
        <p>
          Every collection is built for easy viewing: scroll the grid, tap in, and move through
          images in a clean viewer. Send one link; friends and family are in.
        </p>
      </div>
    </div>
  `;

  bindAlbumCardDeleteButtons();
}

async function renderAlbums() {
  appEl.innerHTML = `<p class="page-sub">Loading albums…</p>`;
  let list = [];
  try {
    const data = await fetchAlbumsList();
    if (!Array.isArray(data)) {
      throw new Error("Albums data returned an unexpected shape.");
    }
    list = data;
  } catch (e) {
    appEl.innerHTML = `
      <h1 class="page-title">Albums</h1>
      <p class="page-sub" style="color:#e8a598">${escapeHtml(e.message)}</p>
      <p class="page-sub"><a class="back-link" href="/" data-link>← Home</a></p>
    `;
    return;
  }

  const notOwnerBanner =
    state.authReady && state.user && !state.isOwner
      ? `<div class="owner-banner owner-banner--warn" role="status">
          <p>You’re signed in, but only the photographer account (${escapeHtml(CONTACT_EMAIL)}) can create albums and upload photos.</p>
        </div>`
      : "";

  const ownerPanel =
    state.isOwner && state.authReady
      ? `
    <section class="owner-panel" aria-label="Add albums">
      <h2>Your studio</h2>
      <p class="owner-panel-lead">Create a collection here, then open it from the grid and use <strong>Add photos</strong> to upload images (you can select many at once).</p>
      <form id="create-album-form" class="form-grid two">
        <label class="field">
          Album title
          <input type="text" name="title" required placeholder="e.g. March wedding — Austin" />
        </label>
        <label class="field">
          Description <span class="field-optional">(optional)</span>
          <input type="text" name="description" placeholder="Short note on the album page" />
        </label>
        <div style="grid-column:1/-1">
          <button type="submit" class="btn">Create album</button>
          <span id="create-album-status" class="upload-status"></span>
        </div>
      </form>
    </section>
  `
      : "";

  const cards = buildAlbumGridCardsHtml(list);

  const emptyAlbumsHtml = (() => {
    if (list.length > 0) return "";
    if (state.isOwner && state.authReady) {
      return `<div class="empty-state">No albums yet. Fill out <strong>Your studio</strong> above to create the first one.</div>`;
    }
    if (!state.user && state.authReady) {
      return `<div class="empty-state">No albums here yet. <a href="/login" data-link>Sign in as the owner</a> to create albums and add photos.</div>`;
    }
    return `<div class="empty-state">No public albums yet. Check back soon.</div>`;
  })();

  const grid =
    list.length === 0
      ? emptyAlbumsHtml
      : `<div class="album-grid">${cards}</div>`;

  appEl.innerHTML = `
    <h1 class="page-title">Albums</h1>
    <p class="page-sub">Shared collections from recent shoots and events.</p>
    ${notOwnerBanner}
    ${ownerPanel}
    ${grid}
  `;

  const form = document.querySelector("#create-album-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = document.querySelector("#create-album-status");
      status.textContent = "";
      const fd = new FormData(form);
      const title = String(fd.get("title") || "").trim();
      const description = String(fd.get("description") || "").trim();
      try {
        await refreshSession();
        await createAlbum(title, description);
        form.reset();
        status.textContent = "Album created.";
        render();
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }

  bindAlbumCardDeleteButtons();
}

async function renderAlbum(albumId) {
  if (albumViewCleanup) {
    albumViewCleanup();
    albumViewCleanup = null;
  }

  const PAGE = 20;
  let loadedPhotos = [];
  let photoTotal = 0;
  let loadingMore = false;
  let nextLoadAllowedAt = 0;
  const selectedIds = new Set();
  let observer = null;
  let debounceTimer = null;

  async function fetchAlbumPageLocal(offset) {
    return fetchAlbumPage(albumId, offset, PAGE);
  }

  appEl.innerHTML = `<p class="page-sub">Loading album…</p>`;
  let albumMeta;
  try {
    albumMeta = await fetchAlbumPageLocal(0);
  } catch (e) {
    appEl.innerHTML = `
      <div class="back-row"><a class="back-link" href="/albums" data-link>← Albums</a></div>
      <p class="page-sub" style="color:#e8a598">${escapeHtml(e.message)}</p>
    `;
    return;
  }

  loadedPhotos = [...(albumMeta.photos || [])];
  photoTotal = Number(albumMeta.photoTotal) || loadedPhotos.length;

  function buildPhotoTile(p, index) {
    const ownerChk =
      state.isOwner && state.authReady
        ? `<label class="photo-select"><input type="checkbox" class="photo-select-input" data-photo-id="${escapeHtml(p.id)}" aria-label="Select photo" /></label>`
        : "";
    const del =
      state.isOwner && state.authReady
        ? `<button type="button" class="photo-delete" data-photo-id="${escapeHtml(p.id)}" aria-label="Delete photo">&times;</button>`
        : "";
    return `
      <div class="photo-tile-wrap" data-photo-id="${escapeHtml(p.id)}">
        ${ownerChk}
        <button type="button" class="photo-tile" data-index="${index}" aria-label="Open photo ${index + 1}">
          <img src="${escapeHtml(p.thumbUrl || p.url)}" alt="" loading="lazy" decoding="async" />
        </button>
        ${del}
      </div>`;
  }

  const countLine = `${photoTotal} photo${photoTotal === 1 ? "" : "s"}${
    loadedPhotos.length < photoTotal ? ` · showing ${loadedPhotos.length}` : ""
  }`;

  const ownerBar =
    state.isOwner && state.authReady
      ? `<div class="album-owner-bar">
          <div id="album-selection-bar" class="album-selection-bar hidden" role="region" aria-label="Bulk photo actions">
            <span class="album-selection-count"><strong id="album-selected-count">0</strong> selected</span>
            <button type="button" class="btn btn-ghost" id="album-select-all-loaded">Select all shown</button>
            <button type="button" class="btn btn-ghost" id="album-select-none">Clear</button>
            <button type="button" class="btn btn-danger" id="album-delete-selected">Delete selected</button>
          </div>
          <button type="button" class="btn btn-danger btn-ghost" id="album-delete-album">Delete entire album</button>
        </div>`
      : "";

  const ownerEditDetails =
    state.isOwner && state.authReady
      ? `
    <section class="owner-panel" aria-label="Edit album details">
      <h2>Album details</h2>
      <p class="owner-panel-lead">Update the title and description visitors see on this page.</p>
      <form id="album-edit-form" class="form-grid two">
        <label class="field">
          Title
          <input type="text" name="title" required value="${escapeHtml(albumMeta.title || "")}" />
        </label>
        <label class="field">
          Description <span class="field-optional">(optional)</span>
          <input type="text" name="description" value="${escapeHtml(albumMeta.description || "")}" placeholder="Short note on the album page" />
        </label>
        <div style="grid-column:1/-1">
          <button type="submit" class="btn">Save changes</button>
          <span id="album-edit-status" class="upload-status"></span>
        </div>
      </form>
    </section>
  `
      : "";

  const ownerUpload =
    state.isOwner && state.authReady
      ? `
    <section class="owner-panel" aria-label="Upload to this album">
      <h2>Add photos to this album</h2>
      <p class="owner-panel-lead">Each image is <strong>three uploads</strong>: your <strong>original</strong> (for “download full size”), a <strong>web JPEG</strong> for the lightbox (long edge up to ~${WEB_MAX_LONG_EDGE_START}px, target ≤1&nbsp;MB), and a <strong>thumbnail</strong> for album grids (long edge up to ~${THUMB_MAX_LONG_EDGE_START}px, target ≤200&nbsp;KB). Formats the browser can’t re-encode stay original-only. File names must be unique in this album. Large batches upload in parallel.</p>
      <div class="upload-dropzone" id="album-upload-dropzone" tabindex="-1">
        <input type="file" id="album-upload-input" accept="image/*" multiple />
        <button type="button" class="btn" id="album-upload-btn" style="margin-top:0.75rem">Upload selected</button>
        <p class="upload-drop-hint">Or drag and drop images here</p>
      </div>
      <div id="album-upload-status" class="upload-status"></div>
      <div class="progress-track hidden" id="album-upload-progress-wrap">
        <div class="progress-bar" id="album-upload-progress"></div>
      </div>
    </section>
  `
      : "";

  const gridBlock =
    loadedPhotos.length === 0
      ? `<div class="empty-state" id="album-empty-state">This album is empty.</div>`
      : `<div class="photo-grid" id="album-photo-grid">${loadedPhotos
          .map((p, i) => buildPhotoTile(p, i))
          .join("")}</div>
         <div id="album-sentinel" class="album-sentinel" aria-hidden="true"></div>
         <p id="album-load-status" class="upload-status album-load-status" role="status"></p>`;

  appEl.innerHTML = `
    <div class="back-row"><a class="back-link" href="/albums" data-link>← Albums</a></div>
    <h1 class="page-title">${escapeHtml(albumMeta.title || "Album")}</h1>
    ${
      albumMeta.description
        ? `<p class="page-sub">${escapeHtml(albumMeta.description)}</p><p class="page-sub album-count-line">${escapeHtml(countLine)}</p>`
        : `<p class="page-sub album-count-line">${escapeHtml(countLine)}</p>`
    }
    ${ownerEditDetails}
    ${ownerBar}
    ${ownerUpload}
    ${gridBlock}
  `;

  function syncSelectionBar() {
    const bar = document.getElementById("album-selection-bar");
    const c = document.getElementById("album-selected-count");
    if (!bar || !c) return;
    const n = selectedIds.size;
    c.textContent = String(n);
    bar.classList.toggle("hidden", n === 0);
  }

  function onPhotoSelectChange(e) {
    const t = e.target;
    if (!t.matches?.(".photo-select-input")) return;
    const id = t.getAttribute("data-photo-id");
    if (!id) return;
    if (t.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    syncSelectionBar();
  }

  function onAlbumGridClick(e) {
    const del = e.target.closest(".photo-delete");
    if (del) {
      e.preventDefault();
      e.stopPropagation();
      const id = del.getAttribute("data-photo-id");
      if (!id || !window.confirm("Delete this photo permanently?")) return;
      (async () => {
        try {
          await refreshSession();
          await deleteAlbumPhoto(albumId, id);
          render();
        } catch (err) {
          alert(err.message);
        }
      })();
      return;
    }
    if (e.target.closest(".photo-select-input") || e.target.closest(".photo-select")) return;
    const btn = e.target.closest(".photo-tile");
    if (!btn || !document.getElementById("album-photo-grid")?.contains(btn)) return;
    const i = Number(btn.dataset.index);
    if (Number.isFinite(i)) {
      openLightbox(loadedPhotos, i, {
        getPhotoTotal: () => photoTotal,
        loadMore: () => loadMorePhotos({ bypassCooldown: true })
      });
    }
  }

  appEl.addEventListener("change", onPhotoSelectChange);
  appEl.addEventListener("click", onAlbumGridClick);

  /**
   * @param {{ bypassCooldown?: boolean }} [options]
   * @returns {Promise<number>} Number of new photos appended.
   */
  async function loadMorePhotos(options = {}) {
    const bypassCooldown = options.bypassCooldown === true;
    const statusEl = document.getElementById("album-load-status");
    if (!bypassCooldown && Date.now() < nextLoadAllowedAt) return 0;
    if (loadingMore || loadedPhotos.length >= photoTotal) return 0;
    const before = loadedPhotos.length;
    loadingMore = true;
    if (statusEl) statusEl.textContent = "Loading more photos…";
    try {
      await refreshSession();
      const next = await fetchAlbumPageLocal(loadedPhotos.length);
      const batch = next.photos || [];
      photoTotal = Number(next.photoTotal) || photoTotal;
      const startIdx = loadedPhotos.length;
      loadedPhotos.push(...batch);
      const g = document.getElementById("album-photo-grid");
      if (g && batch.length) {
        g.insertAdjacentHTML(
          "beforeend",
          batch.map((p, j) => buildPhotoTile(p, startIdx + j)).join("")
        );
      }
      const countEl = document.querySelector(".album-count-line");
      if (countEl) {
        countEl.textContent = `${photoTotal} photo${photoTotal === 1 ? "" : "s"} · showing ${loadedPhotos.length}`;
      }
      if (statusEl) statusEl.textContent = "";
      if (loadedPhotos.length >= photoTotal && observer) {
        observer.disconnect();
        observer = null;
      }
      return loadedPhotos.length - before;
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message || "Could not load more.";
      return 0;
    } finally {
      loadingMore = false;
      nextLoadAllowedAt = Date.now() + 500;
    }
  }

  function setupInfiniteScroll() {
    const sentinel = document.getElementById("album-sentinel");
    if (!sentinel || loadedPhotos.length >= photoTotal) return;
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((en) => en.isIntersecting)) return;
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => loadMorePhotos(), 320);
      },
      { root: null, rootMargin: "280px", threshold: 0 }
    );
    observer.observe(sentinel);
  }

  albumViewCleanup = () => {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(debounceTimer);
    debounceTimer = null;
    appEl.removeEventListener("change", onPhotoSelectChange);
    appEl.removeEventListener("click", onAlbumGridClick);
  };

  setupInfiniteScroll();

  document.getElementById("album-select-all-loaded")?.addEventListener("click", () => {
    document.querySelectorAll("#album-photo-grid .photo-select-input").forEach((el) => {
      el.checked = true;
      const id = el.getAttribute("data-photo-id");
      if (id) selectedIds.add(id);
    });
    syncSelectionBar();
  });

  document.getElementById("album-select-none")?.addEventListener("click", () => {
    document.querySelectorAll("#album-photo-grid .photo-select-input").forEach((el) => {
      el.checked = false;
    });
    selectedIds.clear();
    syncSelectionBar();
  });

  document.getElementById("album-delete-selected")?.addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    if (!window.confirm(`Permanently delete ${ids.length} selected photo(s)?`)) return;
    try {
      await refreshSession();
      await batchDeleteAlbumPhotos(albumId, ids);
      selectedIds.clear();
      render();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById("album-delete-album")?.addEventListener("click", async () => {
    if (!window.confirm("Delete this entire album and all photos permanently?")) return;
    try {
      await refreshSession();
      await deleteAlbum(albumId);
      navigate("/albums");
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById("album-edit-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const statusEl = document.getElementById("album-edit-status");
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim();
    const description = String(fd.get("description") || "").trim();
    if (!title) {
      if (statusEl) statusEl.textContent = "Title is required.";
      return;
    }
    if (statusEl) statusEl.textContent = "";
    try {
      await refreshSession();
      await updateAlbum(albumId, { title, description });
      render();
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    }
  });

  const uploadBtn = document.querySelector("#album-upload-btn");
  const uploadInput = document.querySelector("#album-upload-input");
  const dropzone = document.querySelector("#album-upload-dropzone");

  function assignFilesToInput(files) {
    if (!uploadInput || !files?.length) return;
    const dt = new DataTransfer();
    for (const f of files) {
      if (f.type.startsWith("image/")) dt.items.add(f);
    }
    if (dt.files.length) uploadInput.files = dt.files;
  }

  if (dropzone && uploadInput) {
    ["dragenter", "dragover", "dragleave", "drop"].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    });
    dropzone.addEventListener("dragenter", () => dropzone.classList.add("upload-dropzone--active"));
    dropzone.addEventListener("dragover", () => dropzone.classList.add("upload-dropzone--active"));
    dropzone.addEventListener("dragleave", (e) => {
      if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove("upload-dropzone--active");
    });
    dropzone.addEventListener("drop", (e) => {
      dropzone.classList.remove("upload-dropzone--active");
      assignFilesToInput(e.dataTransfer?.files);
    });
  }

  if (uploadBtn && uploadInput) {
    uploadBtn.addEventListener("click", async () => {
      const files = Array.from(uploadInput.files || []).filter((f) => f.type.startsWith("image/"));
      const statusEl = document.querySelector("#album-upload-status");
      const wrap = document.querySelector("#album-upload-progress-wrap");
      const bar = document.querySelector("#album-upload-progress");
      statusEl.textContent = "";
      if (!files.length) {
        statusEl.textContent = "Choose one or more images.";
        return;
      }

      const existingKeys = new Set(
        loadedPhotos.map((p) => photoNameKey(p.fileName)).filter(Boolean)
      );
      const seen = new Set(existingKeys);
      const toUpload = [];
      const skipped = [];
      for (const file of files) {
        const key = photoNameKey(file.name);
        if (!key) {
          skipped.push(file.name || "(unnamed)");
          continue;
        }
        if (seen.has(key)) {
          skipped.push(file.name);
          continue;
        }
        seen.add(key);
        toUpload.push(file);
      }

      if (skipped.length) {
        const sample = skipped.slice(0, 8).join(", ");
        statusEl.textContent = `Skipping ${skipped.length} duplicate name(s): ${sample}${skipped.length > 8 ? "…" : ""}`;
      }

      if (!toUpload.length) {
        statusEl.textContent =
          skipped.length > 0
            ? "No new files to upload (all names already used in this album or duplicated in your selection)."
            : "Choose one or more images.";
        return;
      }

      uploadBtn.disabled = true;
      wrap.classList.remove("hidden");
      let done = 0;
      const updateBar = () => {
        const pct = toUpload.length ? (done / toUpload.length) * 100 : 0;
        bar.style.width = `${pct}%`;
      };
      updateBar();
      try {
        await refreshSession();
        const results = await mapPool(toUpload, 4, async (file) => {
          const row = await uploadPhotoFile(albumId, file);
          done += 1;
          updateBar();
          return row;
        });
        await registerAlbumPhotos(albumId, results);
        const skipNote = skipped.length ? `Skipped ${skipped.length} duplicate name(s). ` : "";
        const withDerivatives = results.filter((r) => r.displayPath || r.thumbPath).length;
        const originalsOnly = results.length - withDerivatives;
        const webSizes = results.map((r) => r.webBytes).filter((n) => Number.isFinite(n) && n > 0);
        const thumbSizes = results.map((r) => r.thumbBytes).filter((n) => Number.isFinite(n) && n > 0);
        const avgWeb =
          webSizes.length > 0 ? Math.round(webSizes.reduce((a, b) => a + b, 0) / webSizes.length) : 0;
        const avgThumb =
          thumbSizes.length > 0 ? Math.round(thumbSizes.reduce((a, b) => a + b, 0) / thumbSizes.length) : 0;
        const sizeNote = [
          avgWeb > 0 ? `avg web ~${(avgWeb / 1024).toFixed(0)} KB` : "",
          avgThumb > 0 ? `avg thumb ~${(avgThumb / 1024).toFixed(0)} KB` : ""
        ]
          .filter(Boolean)
          .join(", ");
        const sizeLabel = sizeNote ? ` ${sizeNote}.` : "";
        const previewNote =
          withDerivatives === results.length
            ? ` Every photo has original + web + thumbnail.${sizeLabel}`
            : ` ${withDerivatives} photo${withDerivatives === 1 ? "" : "s"} got web/thumb copies; ${originalsOnly} kept original only.${sizeLabel}`;
        statusEl.textContent = `${skipNote}Uploaded ${toUpload.length} photo${toUpload.length === 1 ? "" : "s"}.${previewNote}`;
        uploadInput.value = "";
        render();
      } catch (err) {
        statusEl.textContent = err.message;
      } finally {
        uploadBtn.disabled = false;
        wrap.classList.add("hidden");
        bar.style.width = "0%";
      }
    });
  }
}

function renderContact() {
  appEl.innerHTML = `
    <article class="contact-layout">
      <h1 class="page-title">Contact</h1>
      <p class="contact-byline"><strong>Tyler Pugh</strong></p>
      <p class="page-sub contact-page-lead">
        Planning something loud, soft, weird, or wonderfully ordinary? I’m on the board for it.
        I’m still new enough that my calendar flexes and my rates stay competitive — same energy,
        smaller sticker shock — so if you need someone to catch the toast, the dance-floor chaos,
        and the one cousin doing something unexplainable, I’m your human.
      </p>
      <p class="contact-hire-blurb">
        Available for hire for events: weddings, parties, gatherings, anything where people actually
        show up. You get enthusiasm, honest photos, and pricing that reflects “I’m building the book,
        not resting on laurels I don’t have yet.”
      </p>
      <p class="contact-hire-blurb">
        Spotted yourself or someone you love in an album here? The galleries are optimized for the web;
        if you want the <strong>RAW</strong> or other full camera files for an image you see—so you can edit, print,
        or archive however you like—just email and say which album and photo (or send a screenshot).
        I’m happy to get you the real deal.
      </p>
      <div class="contact-card">
        <p class="contact-email-line">
          Best for bookings, timelines, “can I get the RAW for this shot?”, and “can you shoot this?” questions:
          <a href="mailto:${escapeHtml(CONTACT_EMAIL)}">${escapeHtml(CONTACT_EMAIL)}</a>
        </p>
      </div>
    </article>
  `;
}

function renderLogin() {
  const authed = state.user && state.authReady;
  const mode = state.loginUiMode === "signup" ? "signup" : "signin";
  appEl.innerHTML = `
    <h1 class="page-title">Owner</h1>
    <p class="page-sub">Sign in or create your photographer account. Guests are never asked to log in.</p>
    <div class="login-card">
      ${
        authed
          ? ""
          : `<p class="login-note">
        New here? After you create an account, whoever runs this site needs to allow your email for uploads
        (one setting on the server—same address you use to sign in).
      </p>`
      }
      ${
        authed
          ? `<div class="login-authed">
             <p class="login-welcome">You’re signed in as <strong>${escapeHtml(state.user.email || state.user.uid)}</strong>.</p>
             <p id="owner-gate" class="login-status" role="status"></p>
             <div class="login-actions">
               <a class="btn" href="/albums" data-link>Go to albums</a>
               <button type="button" class="btn btn-ghost" id="logout-btn">Sign out</button>
             </div>
           </div>`
          : `<div class="login-tabs" role="tablist" aria-label="Account">
               <button type="button" class="login-tab ${mode === "signin" ? "active" : ""}" role="tab" data-login-mode="signin" aria-selected="${mode === "signin"}">Sign in</button>
               <button type="button" class="login-tab ${mode === "signup" ? "active" : ""}" role="tab" data-login-mode="signup" aria-selected="${mode === "signup"}">Create account</button>
             </div>
             <p id="auth-error" class="auth-error hidden"></p>
             <form id="login-form" class="form-grid ${mode === "signin" ? "" : "hidden"}">
               <label class="field">Email
                 <input type="email" name="email" autocomplete="username" required />
               </label>
               <label class="field">Password
                 <input type="password" name="password" autocomplete="current-password" required />
               </label>
               <button type="submit" class="btn">Sign in</button>
             </form>
             <form id="signup-form" class="form-grid ${mode === "signup" ? "" : "hidden"}">
               <label class="field">Email
                 <input type="email" name="email" autocomplete="username" required />
               </label>
               <label class="field">Choose password
                 <input type="password" name="password" autocomplete="new-password" required minlength="6" />
               </label>
               <label class="field">Confirm password
                 <input type="password" name="password2" autocomplete="new-password" required minlength="6" />
               </label>
               <label class="field">Account creation code
                 <input type="password" name="creationCode" autocomplete="off" required placeholder="Required to register" />
               </label>
               <p class="login-hint">Use the creation code you were given (this is not your login password).</p>
               <button type="submit" class="btn">Create account</button>
             </form>`
      }
    </div>
  `;

  if (authed) {
    const gate = document.querySelector("#owner-gate");
    if (gate) {
      if (state.isOwner) {
        gate.className = "login-status login-status--ready";
        gate.textContent =
          "You have full access. Open Albums to create collections and upload photos.";
      } else {
        gate.className = "login-status login-status--pending";
        gate.textContent =
          "You can browse everything, but uploading and new albums are limited to the photographer account. Sign in with the same email used for this site’s admin access.";
      }
    }
    document.querySelector("#logout-btn")?.addEventListener("click", async () => {
      await signOut(state.auth);
      navigate("/login");
    });
    return;
  }

  appEl.querySelectorAll("[data-login-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.loginUiMode = btn.getAttribute("data-login-mode") || "signin";
      const errEl = document.querySelector("#auth-error");
      errEl?.classList.add("hidden");
      renderLogin();
    });
  });

  document.querySelector("#login-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.querySelector("#auth-error");
    errEl.classList.add("hidden");
    const fd = new FormData(e.target);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    try {
      await signInWithEmailAndPassword(state.auth, email, password);
      await refreshSession();
      navigate("/albums");
    } catch (err) {
      errEl.textContent = formatAuthError(err);
      errEl.classList.remove("hidden");
    }
  });

  document.querySelector("#signup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.querySelector("#auth-error");
    errEl.classList.add("hidden");
    const fd = new FormData(e.target);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    const password2 = String(fd.get("password2") || "");
    const creationCode = String(fd.get("creationCode") || "");
    if (creationCode !== ACCOUNT_CREATION_CODE) {
      errEl.textContent = "That account creation code is not valid.";
      errEl.classList.remove("hidden");
      return;
    }
    if (password !== password2) {
      errEl.textContent = "Passwords do not match.";
      errEl.classList.remove("hidden");
      return;
    }
    try {
      await createUserWithEmailAndPassword(state.auth, email, password);
      await refreshSession();
      navigate("/albums");
    } catch (err) {
      errEl.textContent = formatAuthError(err);
      errEl.classList.remove("hidden");
    }
  });
}

async function render() {
  if (!state.authReady) {
    syncHeaderAuth();
    appEl.innerHTML = `<p class="page-sub">Loading…</p>`;
    return;
  }

  const route = parseRoute();
  setNavCurrent();
  syncHeaderAuth();

  if (route.name !== "album" && albumViewCleanup) {
    albumViewCleanup();
    albumViewCleanup = null;
  }

  if (route.name === "home") await renderHome();
  else if (route.name === "albums") await renderAlbums();
  else if (route.name === "album") await renderAlbum(route.albumId);
  else if (route.name === "contact") renderContact();
  else if (route.name === "login") renderLogin();
  else {
    appEl.innerHTML = `<p class="page-sub">Page not found.</p>`;
  }
}

function bindGlobalNav() {
  document.body.addEventListener("click", (e) => {
    const t = clickTargetElement(e.target);
    if (t?.closest("#header-sign-out")) {
      e.preventDefault();
      signOut(state.auth).then(() => navigate("/"));
      return;
    }
    const link = t?.closest("a[data-link]");
    if (!link) return;
    const href = link.getAttribute("href");
    if (!href || href.startsWith("http") || href.startsWith("mailto:")) return;
    e.preventDefault();
    navigate(href);
  });
  window.addEventListener("popstate", () => {
    render().catch((err) => console.error(err));
  });
}

async function boot() {
  footerYear.textContent = String(new Date().getFullYear());
  bindLightboxUi();
  bindGlobalNav();

  try {
    initFirebase();
  } catch (e) {
    console.error(e);
  }

  if (!state.auth) {
    state.authReady = true;
    await render();
    return;
  }

  onAuthStateChanged(state.auth, async (user) => {
    state.user = user;
    if (user) {
      try {
        await refreshSession();
      } catch {
        state.isOwner = false;
      }
    } else {
      state.idToken = null;
      state.isOwner = false;
    }
    state.authReady = true;
    await render();
  });
}

boot();
