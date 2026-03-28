import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL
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

const CONTACT_EMAIL = "you@example.com";

/** Required to submit “Create account” (not your login password). */
const ACCOUNT_CREATION_CODE = "OMGLOVE!";

const state = {
  firebaseApp: null,
  auth: null,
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
  state.storage = getStorage(state.firebaseApp);
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(
        "Request timed out. The server or Firebase may be unreachable—check that the app is running and Realtime Database credentials are set (see .env.example)."
      );
    }
    const msg = String(err.message || "");
    if (
      err.name === "TypeError" ||
      /failed to fetch|load failed|networkerror|connection refused|ecconnrefused/i.test(msg)
    ) {
      throw new Error(
        "Cannot reach the API server (connection refused). Start the app from the tylerphotos folder with: npm run dev — then open http://localhost:3000 (not a file:// page). On Firebase Hosting, deploy the api function and hosting rewrites together."
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function refreshSession() {
  if (!state.user) {
    state.idToken = null;
    state.isOwner = false;
    return;
  }
  state.idToken = await state.user.getIdToken();
  try {
    const res = await fetchWithTimeout(
      "/api/me",
      { headers: { Authorization: `Bearer ${state.idToken}` } },
      12000
    );
    const text = await res.text();
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("application/json")) {
      state.isOwner = false;
      return;
    }
    const data = JSON.parse(text);
    state.isOwner = Boolean(data.isOwner);
  } catch {
    state.isOwner = false;
  }
}

async function apiJson(path, options = {}) {
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (state.idToken) {
    headers.Authorization = `Bearer ${state.idToken}`;
  }
  const res = await fetchWithTimeout(path, { ...options, headers });
  const text = await res.text();
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    const hint =
      text.trimStart().startsWith("<!") || text.trimStart().startsWith("<html")
        ? "Got HTML instead of JSON—/api may not be routed to your server (e.g. deploy the api function) or you opened a static file."
        : "Server did not return JSON.";
    throw new Error(hint);
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Server returned invalid JSON.");
  }
  if (!res.ok) {
    const msg = data?.error || res.statusText || "Request failed";
    throw new Error(msg);
  }
  return data;
}

function fileExtension(filename = "") {
  const m = /\.[a-z0-9]+$/i.exec(filename);
  return m ? m[0].toLowerCase() : ".jpg";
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
  const url = await getDownloadURL(storageRef);
  return {
    id: photoId,
    url,
    path: storagePath,
    fileName: file.name || "image.jpg"
  };
}

function openLightbox(photos, index) {
  lightboxPhotos = photos;
  lightboxIndex = Math.max(0, Math.min(index, photos.length - 1));
  lightboxEl.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  updateLightboxView();
  lightboxEl.querySelector(".lightbox-close").focus();
}

function closeLightbox() {
  lightboxEl.classList.add("hidden");
  document.body.style.overflow = "";
  lightboxPhotos = [];
}

function updateLightboxView() {
  const photo = lightboxPhotos[lightboxIndex];
  if (!photo) return;
  lightboxImage.src = photo.url;
  lightboxImage.alt = `Photo ${lightboxIndex + 1} of ${lightboxPhotos.length}`;
  lightboxCounter.textContent = `${lightboxIndex + 1} / ${lightboxPhotos.length}`;
}

function stepLightbox(delta) {
  if (!lightboxPhotos.length) return;
  lightboxIndex = (lightboxIndex + delta + lightboxPhotos.length) % lightboxPhotos.length;
  updateLightboxView();
}

function bindLightboxUi() {
  lightboxEl.querySelector(".lightbox-close").addEventListener("click", closeLightbox);
  lightboxEl.querySelector(".lightbox-prev").addEventListener("click", () => stepLightbox(-1));
  lightboxEl.querySelector(".lightbox-next").addEventListener("click", () => stepLightbox(1));

  lightboxEl.addEventListener("click", (e) => {
    if (e.target === lightboxEl) closeLightbox();
  });

  window.addEventListener("keydown", (e) => {
    if (lightboxEl.classList.contains("hidden")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") stepLightbox(-1);
    if (e.key === "ArrowRight") stepLightbox(1);
  });
}

async function renderHome() {
  appEl.innerHTML = `
    <section class="hero">
      <p class="hero-eyebrow">Photography</p>
      <h1 class="hero-title">Life, unposed — moments you will want to relive.</h1>
      <p class="hero-lead">
        I am a photographer focused on real life and real events: the laughter between poses,
        the hands held in quiet rooms, the dance floor when nobody is performing for the camera.
        I am here to capture raw, honest frames you can share with the people who matter.
      </p>
      <a class="hero-cta" href="/albums" data-link>Browse albums</a>
    </section>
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
}

async function renderAlbums() {
  appEl.innerHTML = `<p class="page-sub">Loading albums…</p>`;
  let list = [];
  try {
    const data = await apiJson("/api/albums");
    if (!Array.isArray(data)) {
      throw new Error("Albums API returned an unexpected shape. Check server logs.");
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
          <p>You’re signed in, but this account isn’t set as the photographer on the server yet, so creating albums and uploads stay disabled.</p>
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

  const cards = list
    .map((a) => {
      const cover = a.coverUrl
        ? `<img src="${escapeHtml(a.coverUrl)}" alt="" loading="lazy" />`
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
        await apiJson("/api/albums", {
          method: "POST",
          body: JSON.stringify({ title, description })
        });
        form.reset();
        status.textContent = "Album created.";
        render();
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }

  appEl.querySelectorAll("[data-album-delete]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.getAttribute("data-album-delete");
      if (!id || !window.confirm("Delete this album and all of its photos permanently?")) return;
      try {
        await refreshSession();
        await apiJson(`/api/albums/${encodeURIComponent(id)}`, { method: "DELETE" });
        render();
      } catch (err) {
        alert(err.message);
      }
    });
  });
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

  async function fetchAlbumPage(offset) {
    const q = `?offset=${offset}&limit=${PAGE}`;
    return apiJson(`/api/albums/${encodeURIComponent(albumId)}${q}`);
  }

  appEl.innerHTML = `<p class="page-sub">Loading album…</p>`;
  let albumMeta;
  try {
    albumMeta = await fetchAlbumPage(0);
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
          <img src="${escapeHtml(p.url)}" alt="" loading="lazy" />
        </button>
        ${del}
      </div>`;
  }

  const countLine = `${photoTotal} photo${photoTotal === 1 ? "" : "s"}${
    loadedPhotos.length < photoTotal ? ` · showing ${loadedPhotos.length}` : ""
  }`;

  const albumGuestHint =
    state.authReady && (!state.user || !state.isOwner)
      ? `<div class="owner-banner owner-banner--guest owner-banner--compact" role="note">
          <p>${
            !state.user
              ? `<a href="/login" data-link>Sign in</a> as the owner to upload photos to this album.`
              : `Only the photographer account can upload. This sign-in isn’t marked as owner on the server yet.`
          }</p>
        </div>`
      : "";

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
      <p class="owner-panel-lead">Pick files or drop images below. Each <strong>file name</strong> must be unique in this album (case-insensitive); duplicates in your selection or already in the album are skipped. Large batches upload in parallel.</p>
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
    ${albumGuestHint}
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
          await apiJson(`/api/albums/${encodeURIComponent(albumId)}/photos/${encodeURIComponent(id)}`, {
            method: "DELETE"
          });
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
    if (Number.isFinite(i)) openLightbox(loadedPhotos, i);
  }

  appEl.addEventListener("change", onPhotoSelectChange);
  appEl.addEventListener("click", onAlbumGridClick);

  async function loadMorePhotos() {
    const statusEl = document.getElementById("album-load-status");
    if (Date.now() < nextLoadAllowedAt || loadingMore || loadedPhotos.length >= photoTotal) return;
    loadingMore = true;
    if (statusEl) statusEl.textContent = "Loading more photos…";
    try {
      await refreshSession();
      const next = await fetchAlbumPage(loadedPhotos.length);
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
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message || "Could not load more.";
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
      await apiJson(`/api/albums/${encodeURIComponent(albumId)}/photos/batch-delete`, {
        method: "POST",
        body: JSON.stringify({ ids })
      });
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
      await apiJson(`/api/albums/${encodeURIComponent(albumId)}`, { method: "DELETE" });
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
      await apiJson(`/api/albums/${encodeURIComponent(albumId)}`, {
        method: "PATCH",
        body: JSON.stringify({ title, description })
      });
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
        await apiJson(`/api/albums/${encodeURIComponent(albumId)}/photos`, {
          method: "POST",
          body: JSON.stringify({ photos: results })
        });
        const skipNote = skipped.length ? `Skipped ${skipped.length} duplicate name(s). ` : "";
        statusEl.textContent = `${skipNote}Uploaded ${toUpload.length} photo${toUpload.length === 1 ? "" : "s"}.`;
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
    <h1 class="page-title">Contact</h1>
    <p class="page-sub">Planning something you want remembered honestly? Reach out.</p>
    <div class="contact-card">
      <p>
        Email is the best way to reach me for bookings, timeline questions, or sharing a link to
        your event details.
      </p>
      <p>
        <a href="mailto:${escapeHtml(CONTACT_EMAIL)}">${escapeHtml(CONTACT_EMAIL)}</a>
      </p>
    </div>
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
          "You can browse everything, but uploading and new albums stay off until the site host adds your email as the photographer account. If that’s you, set your owner email in the server environment to match this sign-in address, restart the host, and refresh this page.";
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
