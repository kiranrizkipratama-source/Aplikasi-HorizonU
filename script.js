// =========================================================
// KONFIGURASI CLOUD DATABASE (FIREBASE FIRESTORE)
// =========================================================
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCx7_JbQYJrG3bEIwOuFbrSjNomZUS670c",
  authDomain: "aplikasi-absensi-2da3c.firebaseapp.com",
  projectId: "aplikasi-absensi-2da3c",
  storageBucket: "aplikasi-absensi-2da3c.firebasestorage.app",
  messagingSenderId: "1095458977779",
  appId: "1:1095458977779:web:7cb88a5ce6b6c23f2e8486",
  measurementId: "G-LP6T762DT3",
};

const COLLECTION_NAME = "horizon_attendance_records";
const STORAGE_KEY = "absensi_mahasiswa_data";
const AUTH_STORAGE_KEY = "horizon_auth_session";
const DEVICE_ID_KEY = "horizon_device_id";

let db = null;
let isCloudEnabled = false;
let unsubscribeHistory = null;
let cachedRecords = [];

let mediaStream = null;
let currentCoords = null;
let currentUser = null;
let currentRole = "student"; // "student" | "lecturer"
let selectedLoginRole = "student";

// Clean up any previously cached custom background
localStorage.removeItem("horizon_custom_bg");

// ID unik permanen per perangkat / browser agar history mahasiswa terkunci di 1 device
function getDeviceId() {
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    const randomPart =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    deviceId = `dev_${randomPart}`;
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
}

const CURRENT_DEVICE_ID = getDeviceId();

// Inisialisasi Firebase Firestore
function initCloudDatabase() {
  const hasConfig =
    typeof firebase !== "undefined" &&
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.apiKey.startsWith("ISI_");

  if (hasConfig) {
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      db = firebase.firestore();
      isCloudEnabled = true;
    } catch (err) {
      console.error("Firebase init failed, falling back to localStorage:", err);
      isCloudEnabled = false;
    }
  }
  updateSyncBadge();
}

function updateSyncBadge() {
  const badge = document.getElementById("syncStatusBadge");
  if (!badge) return;
  if (isCloudEnabled) {
    badge.textContent = "Cloud Sync Active";
    badge.classList.add("is-cloud");
  } else {
    badge.textContent = "Local Device Only";
    badge.classList.remove("is-cloud");
  }
}

// Login Elements
const loginScreen = document.getElementById("loginScreen");
const appWrapper = document.getElementById("appWrapper");
const loginForm = document.getElementById("loginForm");
const roleSwitcher = document.querySelector(".role-switcher");
const roleStudentBtn = document.getElementById("roleStudent");
const roleLecturerBtn = document.getElementById("roleLecturer");
const loginIdLabel = document.getElementById("loginIdLabel");
const loginNimInput = document.getElementById("loginNim");
const loginPasswordInput = document.getElementById("loginPassword");
const rememberMeInput = document.getElementById("rememberMe");
const btnTogglePassword = document.getElementById("btnTogglePassword");
const btnLoginSubmit = document.getElementById("btnLoginSubmit");
const loginAlert = document.getElementById("loginAlert");

// Navbar & Session Elements
const navbarSubtitle = document.getElementById("navbarSubtitle");
const activeRoleBadge = document.getElementById("activeRoleBadge");
const activeUserLabel = document.getElementById("activeUserLabel");
const sessionNimBadge = document.getElementById("sessionNimBadge");
const btnLogout = document.getElementById("btnLogout");

// History Role-Restricted Elements
const historyScopeBadge = document.getElementById("historyScopeBadge");
const historyActions = document.getElementById("historyActions");
const btnExportExcel = document.getElementById("btnExportExcel");
const btnClearHistory = document.getElementById("btnClearHistory");

// Bottom Bar Navigation Elements
const navSesi = document.getElementById("navSesi");
const navKamera = document.getElementById("navKamera");
const navRiwayat = document.getElementById("navRiwayat");
const dockIndicator = document.getElementById("dockIndicator");
const tabViews = document.querySelectorAll(".tab-view");
const btnGoToCamera = document.getElementById("btnGoToCamera");
const btnEditSesiFromCam = document.getElementById("btnEditSesiFromCam");
const cameraContextText = document.getElementById("cameraContextText");
const historyCountBadge = document.getElementById("historyCountBadge");

// Attendance & Camera Elements
const mataKuliahInput = document.getElementById("mataKuliah");
const statusHadirSelect = document.getElementById("statusHadir");
const cameraWrapper = document.getElementById("cameraWrapper");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const videoEl = document.getElementById("videoStream");
const canvasEl = document.getElementById("captureCanvas");
const previewEl = document.getElementById("photoPreview");
const shutterFlash = document.getElementById("shutterFlash");
const btnToggleCamera = document.getElementById("btnToggleCamera");
const btnCaptureSubmit = document.getElementById("btnCaptureSubmit");
const camStatusBadge = document.getElementById("camStatusBadge");
const statusAlert = document.getElementById("statusAlert");
const historyAlert = document.getElementById("historyAlert");

const gpsCoordsEl = document.getElementById("gpsCoords");
const gpsAccuracyEl = document.getElementById("gpsAccuracy");
const btnRefreshGps = document.getElementById("btnRefreshGps");

// Role Switcher Logic on Login Screen
function setLoginRole(role) {
  selectedLoginRole = role === "lecturer" ? "lecturer" : "student";
  const isLecturer = selectedLoginRole === "lecturer";

  roleSwitcher.classList.toggle("is-lecturer", isLecturer);
  roleStudentBtn.classList.toggle("active", !isLecturer);
  roleLecturerBtn.classList.toggle("active", isLecturer);
  roleStudentBtn.setAttribute("aria-selected", String(!isLecturer));
  roleLecturerBtn.setAttribute("aria-selected", String(isLecturer));

  if (isLecturer) {
    loginIdLabel.textContent = "Lecturer ID";
    loginNimInput.placeholder = "Enter your Lecturer ID";
    btnLoginSubmit.textContent = "Sign In as Lecturer";
  } else {
    loginIdLabel.textContent = "Student ID";
    loginNimInput.placeholder = "Enter your Student ID";
    btnLoginSubmit.textContent = "Sign In as Student";
  }

  loginAlert.classList.remove("show");
}

roleStudentBtn.addEventListener("click", () => setLoginRole("student"));
roleLecturerBtn.addEventListener("click", () => setLoginRole("lecturer"));

// Apply Role Permissions inside App (Student vs Lecturer/Admin)
function applyRolePermissions() {
  const isLecturer = currentRole === "lecturer";

  if (isLecturer) {
    navbarSubtitle.textContent = "Lecturer Attendance Portal";
    activeRoleBadge.textContent = "Lecturer";
    activeRoleBadge.classList.add("is-lecturer");
    if (historyScopeBadge) {
      historyScopeBadge.textContent = "All Students (Admin)";
      historyScopeBadge.classList.add("is-cloud");
    }
    historyActions.style.display = "flex";
    btnExportExcel.style.display = "inline-flex";
    btnClearHistory.style.display = "inline-flex";
  } else {
    navbarSubtitle.textContent = "Student Attendance";
    activeRoleBadge.textContent = "Student";
    activeRoleBadge.classList.remove("is-lecturer");
    if (historyScopeBadge) {
      historyScopeBadge.textContent = "My Device Only";
      historyScopeBadge.classList.remove("is-cloud");
    }
    historyActions.style.display = "none";
    btnExportExcel.style.display = "none";
    btnClearHistory.style.display = "none";
  }
}

// Animasi Sliding Pill pada Bottom Dock
function moveDockIndicator(targetId) {
  if (targetId === "viewKamera") {
    dockIndicator.classList.remove("visible");
    return;
  }

  const activeBtn = targetId === "viewSesi" ? navSesi : navRiwayat;
  if (!activeBtn || !activeBtn.offsetWidth) return;

  dockIndicator.style.width = `${activeBtn.offsetWidth}px`;
  dockIndicator.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  dockIndicator.classList.add("visible");
}

window.addEventListener("resize", () => {
  const activeView = document.querySelector(".tab-view.active");
  if (activeView) moveDockIndicator(activeView.id);
});

// Bottom Bar Tab Navigation
function updateCameraContext() {
  const matkul = mataKuliahInput.value.trim();
  const status = statusHadirSelect.value;
  if (matkul) {
    cameraContextText.innerHTML = `<strong>${escapeHtml(matkul)}</strong> &bull; ${escapeHtml(status)}`;
  } else {
    cameraContextText.innerHTML = `Course: <strong>Not selected</strong>`;
  }
}

function switchTab(targetId) {
  tabViews.forEach((view) => {
    const isTarget = view.id === targetId;
    if (isTarget) {
      view.classList.remove("active");
      void view.offsetWidth;
      view.classList.add("active");
    } else {
      view.classList.remove("active");
    }
  });

  navSesi.classList.toggle("active", targetId === "viewSesi");
  navKamera.classList.toggle("active", targetId === "viewKamera");
  navRiwayat.classList.toggle("active", targetId === "viewRiwayat");

  moveDockIndicator(targetId);

  if (targetId === "viewKamera") {
    updateCameraContext();
  }
}

navSesi.addEventListener("click", () => switchTab("viewSesi"));
navKamera.addEventListener("click", () => switchTab("viewKamera"));
navRiwayat.addEventListener("click", () => switchTab("viewRiwayat"));
btnGoToCamera.addEventListener("click", () => switchTab("viewKamera"));
btnEditSesiFromCam.addEventListener("click", () => switchTab("viewSesi"));

mataKuliahInput.addEventListener("change", updateCameraContext);
statusHadirSelect.addEventListener("change", updateCameraContext);

// 0. Login & Session Management
btnTogglePassword.addEventListener("click", () => {
  const isPassword = loginPasswordInput.type === "password";
  loginPasswordInput.type = isPassword ? "text" : "password";
});

function enterApp(userId, role = "student") {
  currentUser = userId;
  currentRole = role === "lecturer" ? "lecturer" : "student";

  activeUserLabel.textContent = userId;
  sessionNimBadge.textContent = userId;

  applyRolePermissions();

  loginScreen.classList.add("hidden");
  appWrapper.classList.add("active");

  const initialTab = currentRole === "lecturer" ? "viewRiwayat" : "viewSesi";
  switchTab(initialTab);
  requestAnimationFrame(() => moveDockIndicator(initialTab));

  fetchLocation();
  subscribeHistory();
}

function exitApp() {
  stopCamera();
  if (unsubscribeHistory) {
    unsubscribeHistory();
    unsubscribeHistory = null;
  }
  cachedRecords = [];
  currentUser = null;
  currentRole = "student";
  localStorage.removeItem(AUTH_STORAGE_KEY);
  sessionStorage.removeItem(AUTH_STORAGE_KEY);
  loginPasswordInput.value = "";
  appWrapper.classList.remove("active");
  loginScreen.classList.remove("hidden");
}

loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const nimOrEmail = loginNimInput.value.trim();
  const password = loginPasswordInput.value.trim();

  if (!nimOrEmail || !password) {
    loginAlert.textContent =
      selectedLoginRole === "lecturer"
        ? "Please enter your Lecturer ID and password."
        : "Please enter your Student ID and password.";
    loginAlert.classList.add("show");
    return;
  }

  loginAlert.classList.remove("show");

  const sessionPayload = JSON.stringify({
    id: nimOrEmail,
    role: selectedLoginRole,
  });

  if (rememberMeInput.checked) {
    localStorage.setItem(AUTH_STORAGE_KEY, sessionPayload);
  } else {
    sessionStorage.setItem(AUTH_STORAGE_KEY, sessionPayload);
  }

  enterApp(nimOrEmail, selectedLoginRole);
});

btnLogout.addEventListener("click", () => {
  exitApp();
});

// 1. Clock & Date
function updateClock() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const dateStr = now.toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  document.getElementById("liveClock").textContent = `${timeStr} WIB`;
  document.getElementById("liveDate").textContent = dateStr;
}
setInterval(updateClock, 1000);
updateClock();

// 2. GPS Location
function fetchLocation() {
  gpsCoordsEl.textContent = "Fetching coordinates...";
  gpsAccuracyEl.textContent = "Please wait.";

  if (!("geolocation" in navigator)) {
    gpsCoordsEl.textContent = "Browser does not support GPS.";
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const lat = position.coords.latitude.toFixed(6);
      const lng = position.coords.longitude.toFixed(6);
      const acc = Math.round(position.coords.accuracy);

      currentCoords = { lat, lng, acc };
      gpsCoordsEl.textContent = `${lat}, ${lng}`;
      gpsAccuracyEl.innerHTML = `Accuracy &plusmn;${acc} m &bull; <a href="https://maps.google.com/?q=${lat},${lng}" target="_blank" rel="noopener">View on Google Maps</a>`;
    },
    (err) => {
      currentCoords = null;
      let msg = "Failed to get location.";
      if (err.code === 1) msg = "Location permission denied.";
      if (err.code === 2) msg = "Location signal unavailable.";
      if (err.code === 3) msg = "Location request timed out.";
      gpsCoordsEl.textContent = msg;
      gpsAccuracyEl.textContent =
        'Click "Refresh Location" after enabling GPS.';
    },
    {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 0,
    },
  );
}

btnRefreshGps.addEventListener("click", fetchLocation);

// 3. Camera Controls
async function startCamera() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    });

    videoEl.srcObject = mediaStream;
    videoEl.style.display = "block";
    previewEl.style.display = "none";
    cameraPlaceholder.style.display = "none";
    cameraWrapper.classList.add("stream-live");

    btnToggleCamera.textContent = "Close Camera";
    btnCaptureSubmit.disabled = false;
    camStatusBadge.textContent = "Active";
    camStatusBadge.classList.add("is-active");
    hideAlert();
  } catch (error) {
    showAlert(
      "Failed to open camera. Make sure camera permission is enabled and the page is opened via localhost or HTTPS.",
      "error",
    );
  }
}

function stopCamera() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
  videoEl.srcObject = null;
  videoEl.style.display = "none";
  previewEl.style.display = "none";
  cameraPlaceholder.style.display = "block";
  cameraWrapper.classList.remove("stream-live");
  btnToggleCamera.textContent = "Open Camera";
  btnCaptureSubmit.disabled = true;
  camStatusBadge.textContent = "Off";
  camStatusBadge.classList.remove("is-active");
}

btnToggleCamera.addEventListener("click", () => {
  if (mediaStream) {
    stopCamera();
  } else {
    startCamera();
  }
});

// 4. Capture Photo & Save Attendance (Tagged with Student ID & Device ID)
btnCaptureSubmit.addEventListener("click", async () => {
  const matkul = mataKuliahInput.value.trim();
  const status = statusHadirSelect.value;

  if (!currentUser) {
    showAlert("Login session expired. Please sign in again.", "error");
    return;
  }

  if (!matkul) {
    showAlert('Please select a Course first in the "Session" tab.', "error");
    return;
  }

  if (!currentCoords) {
    showAlert(
      'Location not detected yet. Click "Refresh Location" in the "Session" tab.',
      "error",
    );
    return;
  }

  if (!mediaStream) {
    showAlert("Camera is not open yet.", "error");
    return;
  }

  // Jalankan efek kilatan shutter lembut
  shutterFlash.classList.remove("flash-active");
  void shutterFlash.offsetWidth;
  shutterFlash.classList.add("flash-active");

  // Ukuran gambar dioptimalkan (480x360) agar ringan saat sinkronisasi cloud
  const width = 480;
  const height = 360;
  canvasEl.width = width;
  canvasEl.height = height;

  const ctx = canvasEl.getContext("2d");

  // Mirror photo to match front camera view
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, width, height);
  ctx.restore();

  // Timestamp & coordinate info at the bottom of the photo
  const now = new Date();
  const timestamp = now.toLocaleString("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const barHeight = 42;
  ctx.fillStyle = "rgba(16, 4, 7, 0.82)";
  ctx.fillRect(0, height - barHeight, width, barHeight);

  ctx.strokeStyle = "#DFC286";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, height - barHeight);
  ctx.lineTo(width, height - barHeight);
  ctx.stroke();

  ctx.fillStyle = "#DFC286";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText(`${currentUser} • ${timestamp} WIB`, 10, height - 24);

  ctx.fillStyle = "#F7F4F5";
  ctx.font = "10px sans-serif";
  ctx.fillText(
    `Location: ${currentCoords.lat}, ${currentCoords.lng} (±${currentCoords.acc}m)`,
    10,
    height - 9,
  );

  const photoDataUrl = canvasEl.toDataURL("image/jpeg", 0.72);

  previewEl.src = photoDataUrl;
  previewEl.style.display = "block";
  videoEl.style.display = "none";

  const record = {
    createdAt: Date.now(),
    deviceId: CURRENT_DEVICE_ID,
    nim: currentUser,
    matkul,
    status,
    waktu: `${timestamp} WIB`,
    lat: currentCoords.lat,
    lng: currentCoords.lng,
    foto: photoDataUrl,
  };

  btnCaptureSubmit.disabled = true;
  btnCaptureSubmit.textContent = "Saving...";

  try {
    if (isCloudEnabled && db) {
      await db.collection(COLLECTION_NAME).add(record);
    } else {
      const localExisting = getLocalRecords();
      localExisting.unshift(record);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(localExisting));
      cachedRecords = localExisting;
      renderTable();
    }

    showAlert(
      `Attendance (${currentUser}) has been saved to History.`,
      "success",
    );
  } catch (err) {
    console.error("Failed to save attendance:", err);
    showAlert(
      "Failed to sync attendance to server. Check your internet connection.",
      "error",
    );
  } finally {
    btnCaptureSubmit.textContent = "Take Photo";
    btnCaptureSubmit.disabled = !mediaStream;

    setTimeout(() => {
      if (mediaStream) {
        previewEl.style.display = "none";
        videoEl.style.display = "block";
      }
    }, 2500);
  }
});

// 5. Role-Based History (Admin/Lecturer = All Records, Student = Own Device Only)
function getLocalRecords() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function getVisibleRecords() {
  if (currentRole === "lecturer") {
    return cachedRecords;
  }
  return cachedRecords.filter(
    (item) =>
      item.nim === currentUser && item.deviceId === CURRENT_DEVICE_ID,
  );
}

function subscribeHistory() {
  if (unsubscribeHistory) {
    unsubscribeHistory();
    unsubscribeHistory = null;
  }

  if (isCloudEnabled && db) {
    const tbody = document.getElementById("historyTableBody");
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Loading attendance records...</td></tr>`;

    if (currentRole === "lecturer") {
      // Admin / Lecturer dapat melihat semua history dari semua device
      unsubscribeHistory = db
        .collection(COLLECTION_NAME)
        .orderBy("createdAt", "desc")
        .onSnapshot(
          (snapshot) => {
            cachedRecords = snapshot.docs.map((doc) => ({
              docId: doc.id,
              ...doc.data(),
            }));
            renderTable();
          },
          (error) => {
            console.error("Firestore sync error:", error);
            showHistoryAlert(
              "Cloud sync error. Check Firestore rules.",
              "error",
            );
          },
        );
    } else {
      // Student hanya mengambil & melihat data dari device miliknya sendiri
      unsubscribeHistory = db
        .collection(COLLECTION_NAME)
        .where("deviceId", "==", CURRENT_DEVICE_ID)
        .onSnapshot(
          (snapshot) => {
            cachedRecords = snapshot.docs
              .map((doc) => ({
                docId: doc.id,
                ...doc.data(),
              }))
              .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            renderTable();
          },
          (error) => {
            console.error("Firestore sync error:", error);
            showHistoryAlert(
              "Cloud sync error. Check Firestore rules.",
              "error",
            );
          },
        );
    }
  } else {
    cachedRecords = getLocalRecords();
    renderTable();
  }
}

function renderTable() {
  const tbody = document.getElementById("historyTableBody");
  const records = getVisibleRecords();

  if (records.length > 0) {
    historyCountBadge.textContent = records.length;
    historyCountBadge.style.display = "flex";
  } else {
    historyCountBadge.style.display = "none";
  }

  if (records.length === 0) {
    const emptyMessage =
      currentRole === "lecturer"
        ? "No attendance records yet."
        : "No attendance records for your account on this device yet.";
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${emptyMessage}</td></tr>`;
    return;
  }

  tbody.innerHTML = records
    .map(
      (item, index) => `
          <tr style="animation-delay: ${Math.min(index * 45, 300)}ms;">
              <td><img src="${item.foto}" alt="Photo of ${escapeHtml(item.nim)}" class="thumb-img"></td>
              <td><strong>${escapeHtml(item.nim)}</strong></td>
              <td>${escapeHtml(item.matkul)}</td>
              <td style="font-variant-numeric: tabular-nums;">${escapeHtml(item.waktu)}</td>
              <td>
                  <div style="font-variant-numeric: tabular-nums;">${item.lat}, ${item.lng}</div>
                  <a href="https://maps.google.com/?q=${item.lat},${item.lng}" target="_blank" rel="noopener" class="map-link">Open Maps &rarr;</a>
              </td>
              <td><span class="status-pill">${escapeHtml(item.status)}</span></td>
          </tr>
      `,
    )
    .join("");
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function showHistoryAlert(message, type) {
  historyAlert.textContent = message;
  historyAlert.className = `alert alert-${type} show`;
  setTimeout(() => {
    historyAlert.classList.remove("show");
  }, 3000);
}

btnExportExcel.addEventListener("click", () => {
  if (currentRole !== "lecturer") {
    showHistoryAlert("Only lecturers can export attendance to Excel.", "error");
    return;
  }

  const records = getVisibleRecords();
  if (records.length === 0) {
    showHistoryAlert("No data available to export.", "error");
    return;
  }

  if (typeof XLSX === "undefined") {
    showHistoryAlert(
      "Excel library failed to load. Check your internet connection.",
      "error",
    );
    return;
  }

  const worksheetData = records.map((r, index) => ({
    No: index + 1,
    "Student ID / Account": r.nim || "",
    Course: r.matkul || "",
    Time: r.waktu || "",
    Latitude: Number(r.lat),
    Longitude: Number(r.lng),
    "Google Maps Link": `https://maps.google.com/?q=${r.lat},${r.lng}`,
    Status: r.status || "",
  }));

  const worksheet = XLSX.utils.json_to_sheet(worksheetData);

  worksheet["!cols"] = [
    { wch: 5 },  // No
    { wch: 22 }, // Student ID / Account
    { wch: 22 }, // Course
    { wch: 26 }, // Time
    { wch: 14 }, // Latitude
    { wch: 14 }, // Longitude
    { wch: 42 }, // Google Maps Link
    { wch: 12 }, // Status
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance");

  const fileName = `attendance-horizon-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, fileName);

  showHistoryAlert("Attendance exported to Excel (.xlsx).", "success");
});

btnClearHistory.addEventListener("click", async () => {
  if (currentRole !== "lecturer") {
    showHistoryAlert("Only lecturers can clear attendance history.", "error");
    return;
  }

  if (!confirm("Delete all attendance history across all devices?")) {
    return;
  }

  try {
    if (isCloudEnabled && db) {
      const snapshot = await db.collection(COLLECTION_NAME).get();
      const docs = snapshot.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = db.batch();
        docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
      showHistoryAlert("All cloud attendance records deleted.", "success");
    } else {
      localStorage.removeItem(STORAGE_KEY);
      cachedRecords = [];
      renderTable();
    }
  } catch (err) {
    console.error("Failed to clear history:", err);
    showHistoryAlert("Failed to delete records from server.", "error");
  }
});

function showAlert(message, type) {
  statusAlert.textContent = message;
  statusAlert.className = `alert alert-${type} show`;
}

function hideAlert() {
  statusAlert.classList.remove("show");
}

// Start Cloud DB & Restore Session
initCloudDatabase();

const rawSavedSession =
  localStorage.getItem(AUTH_STORAGE_KEY) ||
  sessionStorage.getItem(AUTH_STORAGE_KEY);

if (rawSavedSession) {
  try {
    const parsed = JSON.parse(rawSavedSession);
    if (parsed && parsed.id) {
      setLoginRole(parsed.role || "student");
      enterApp(parsed.id, parsed.role || "student");
    }
  } catch {
    enterApp(rawSavedSession, "student");
  }
}
