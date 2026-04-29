const STORAGE_KEY = "wochenzettel-mvp-v17";

const APP_CONFIG = {
  agencyEmail: "",
  customerEmail: "",
  workerEmail: "",
  emailjsPublicKey: "",
  emailjsServiceId: "",
  emailjsTemplateId: "",
  agbLink: "#"
};

const ARCHIVE_VISIBLE_DAYS = 28;
const { jsPDF } = window.jspdf || {};

const state = {
  employeeName: "",
  customerName: "",
  workLocation: "",
  employeePlace: "",
  employeeDate: formatDateDisplay(new Date()),
  customerSignerName: "",
  customerSignerRole: "",
  acceptAgb: false,
  weekTouched: false,
  week: [],
  employeeSignature: "",
  customerSignature: "",
  protocol: [],
  archive: [],
  selectedArchiveId: null
};

const el = {};
let signatureMode = null; // employee | customer | archive-customer
let canvas = null;
let ctx = null;
let drawing = false;
let lastX = 0;
let lastY = 0;

const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

document.addEventListener("DOMContentLoaded", () => {
  mapElements();
  loadState();
  applyHiddenConfig();
  setupWeek();
  setupInputs();
  setupSignatureModal();
  processArchiveVisibility();
  renderWeek();
  syncStaticFields();
  refreshSignaturePreviews();
  refreshAgbLink();
  renderProtocol();
  renderArchive();
  updateTotalsAndSendState();
});

function mapElements() {
  [
    "employeeName","customerName","workLocation","employeePlace","employeeDate",
    "customerSignerName","customerSignerRole","acceptAgb",
    "daysContainer","weekHours","sendBtn","openArchiveBtn","protocolList",
    "employeeSignaturePreview","customerSignaturePreview","openEmployeeSignature",
    "clearEmployeeSignature","openCustomerSignature","clearCustomerSignature",
    "agbLink","signatureModal","signatureTitle","closeSignatureModal",
    "clearSignatureCanvas","saveSignatureCanvas","signatureCanvas",
    "archiveList","archiveEditor","archiveMeta","openArchiveCustomerSignature",
    "clearArchiveCustomerSignature","archiveCustomerSignaturePreview",
    "archiveCustomerSignerName","archiveCustomerSignerRole","finalizeArchiveBtn",
    "closeArchiveEditorBtn"
  ].forEach(id => el[id] = document.getElementById(id));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    Object.assign(state, parsed);
    if (!Array.isArray(state.archive)) state.archive = [];
    if (!Array.isArray(state.protocol)) state.protocol = [];
  } catch (err) {
    console.warn("Load state failed", err);
  }
}

function applyHiddenConfig() {
  state.agencyEmail = APP_CONFIG.agencyEmail || "";
  state.customerEmail = APP_CONFIG.customerEmail || "";
  state.workerEmail = APP_CONFIG.workerEmail || "";
  state.emailjsPublicKey = APP_CONFIG.emailjsPublicKey || "";
  state.emailjsServiceId = APP_CONFIG.emailjsServiceId || "";
  state.emailjsTemplateId = APP_CONFIG.emailjsTemplateId || "";
  state.agbLink = APP_CONFIG.agbLink || "#";
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function formatDateDisplay(date) {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function toISODateString(date) {
  return date.toISOString();
}

function fromISODateString(value) {
  return new Date(value);
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function getDayName(date) {
  return date.toLocaleDateString("de-DE", { weekday: "long" }).replace(/^./, c => c.toUpperCase());
}

function getCurrentSheet(now = new Date()) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const day = today.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = addDays(today, diffToMonday);
  monday.setHours(0, 0, 0, 0);
  const sunday = addDays(monday, 6);
  sunday.setHours(0, 0, 0, 0);

  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  firstOfMonth.setHours(0, 0, 0, 0);
  lastOfMonth.setHours(0, 0, 0, 0);

  const start = monday > firstOfMonth ? monday : firstOfMonth;
  const end = sunday < lastOfMonth ? sunday : lastOfMonth;

  const rows = [];
  let cursor = new Date(start);
  while (cursor <= end) {
    rows.push({
      day: getDayName(cursor),
      date: formatDateDisplay(cursor),
      from: "",
      to: "",
      breakMinutes: "",
      note: ""
    });
    cursor = addDays(cursor, 1);
  }
  return rows;
}

function getSheetKey(week) {
  if (!Array.isArray(week) || !week.length) return "";
  return `${week[0].date}__${week[week.length - 1].date}`;
}

function mergeWeekData(oldWeek, freshWeek) {
  const map = new Map((oldWeek || []).map(item => [item.date, item]));
  return freshWeek.map(item => {
    const old = map.get(item.date);
    return old ? { ...item, ...old, day: item.day, date: item.date } : item;
  });
}

function getWeekLabel(week) {
  if (!week || !week.length) return "Unbekannter Zeitraum";
  return `${week[0].date} bis ${week[week.length - 1].date}`;
}

function setupWeek() {
  const freshWeek = getCurrentSheet();
  const hadExistingWeek = Array.isArray(state.week) && state.week.length > 0;
  const previousWeek = hadExistingWeek ? JSON.parse(JSON.stringify(state.week)) : [];
  const previousConfirmation = {
    employeeName: state.employeeName || "",
    customerName: state.customerName || "",
    workLocation: state.workLocation || "",
    employeePlace: state.employeePlace || "",
    employeeDate: state.employeeDate || "",
    customerSignerName: state.customerSignerName || "",
    customerSignerRole: state.customerSignerRole || "",
    employeeSignature: state.employeeSignature || "",
    customerSignature: state.customerSignature || ""
  };

  const oldKey = hadExistingWeek ? getSheetKey(state.week) : "";
  const newKey = getSheetKey(freshWeek);
  const periodChanged = Boolean(oldKey && newKey && oldKey !== newKey);

  if (!hadExistingWeek) {
    state.week = freshWeek;
  } else if (periodChanged) {
    maybeArchivePreviousWeek(previousWeek, previousConfirmation);
    state.week = freshWeek;
    resetWeeklyConfirmationBlock();
  } else {
    state.week = mergeWeekData(state.week, freshWeek);
  }

  if (!state.employeeDate) state.employeeDate = formatDateDisplay(new Date());
  saveState();
}

function resetWeeklyConfirmationBlock() {
  state.employeePlace = "";
  state.employeeDate = formatDateDisplay(new Date());
  state.customerSignerName = "";
  state.customerSignerRole = "";
  state.acceptAgb = false;
  state.employeeSignature = "";
  state.customerSignature = "";
}

function maybeArchivePreviousWeek(previousWeek, previousConfirmation) {
  if (!Array.isArray(previousWeek) || previousWeek.length === 0) return;

  const hasAnyTimeData = previousWeek.some(day =>
    (day.from && day.from.trim()) ||
    (day.to && day.to.trim()) ||
    (day.breakMinutes && String(day.breakMinutes).trim()) ||
    (day.note && day.note.trim())
  );

  if (!hasAnyTimeData) return;
  if (previousConfirmation.customerSignature) return;

  const total = previousWeek.reduce((sum, entry) => sum + calcHours(entry.from, entry.to, entry.breakMinutes), 0);
  const payload = {
    employeeName: previousConfirmation.employeeName || state.employeeName || "",
    customerName: previousConfirmation.customerName || state.customerName || "",
    workLocation: previousConfirmation.workLocation || state.workLocation || "",
    employeePlace: previousConfirmation.employeePlace || state.employeePlace || "",
    employeeDate: previousConfirmation.employeeDate || state.employeeDate || formatDateDisplay(new Date()),
    customerSignerName: previousConfirmation.customerSignerName || "",
    customerSignerRole: previousConfirmation.customerSignerRole || "",
    week: previousWeek,
    employeeSignature: previousConfirmation.employeeSignature || "",
    customerSignature: "",
    weekHours: formatHours(total),
    weekLabel: getWeekLabel(previousWeek)
  };

  upsertArchiveEntry(payload, "Automatisch beim Periodenwechsel ins Archiv verschoben");
  addProtocol("Archiv", state.workerEmail?.trim() || "-", "ok", `Offener Wochenzettel ${payload.weekLabel} automatisch archiviert`);
}

function syncStaticFields() {
  el.employeeName.value = state.employeeName || "";
  el.customerName.value = state.customerName || "";
  el.workLocation.value = state.workLocation || "";
  el.employeePlace.value = state.employeePlace || "";
  el.employeeDate.value = state.employeeDate || formatDateDisplay(new Date());
  el.customerSignerName.value = state.customerSignerName || "";
  el.customerSignerRole.value = state.customerSignerRole || "";
  el.acceptAgb.checked = !!state.acceptAgb;
}

function setupInputs() {
  bindTextInput(el.employeeName, value => state.employeeName = value);
  bindTextInput(el.customerName, value => state.customerName = value);
  bindTextInput(el.workLocation, value => state.workLocation = value);
  bindTextInput(el.employeePlace, value => state.employeePlace = value);
  bindTextInput(el.employeeDate, value => state.employeeDate = value);
  bindTextInput(el.customerSignerName, value => state.customerSignerName = value);
  bindTextInput(el.customerSignerRole, value => state.customerSignerRole = value);

  el.acceptAgb.addEventListener("change", () => {
    state.acceptAgb = el.acceptAgb.checked;
    saveState();
    updateTotalsAndSendState();
  });

  el.openEmployeeSignature.addEventListener("click", () => openSignatureModal("employee"));
  el.openCustomerSignature.addEventListener("click", () => openSignatureModal("customer"));
  el.openArchiveBtn.addEventListener("click", () => {
    document.getElementById("archiveSection").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  el.clearEmployeeSignature.addEventListener("click", () => {
    state.employeeSignature = "";
    saveState();
    refreshSignaturePreviews();
    updateTotalsAndSendState();
  });

  el.clearCustomerSignature.addEventListener("click", () => {
    state.customerSignature = "";
    saveState();
    refreshSignaturePreviews();
    updateTotalsAndSendState();
  });

  el.sendBtn.addEventListener("click", handleSend);

  el.openArchiveCustomerSignature.addEventListener("click", () => {
    if (!state.selectedArchiveId) return;
    openSignatureModal("archive-customer");
  });
  el.clearArchiveCustomerSignature.addEventListener("click", () => {
    const entry = getSelectedArchiveEntry();
    if (!entry) return;
    entry.customerSignature = "";
    saveState();
    renderArchiveEditor();
  });
  bindTextInput(el.archiveCustomerSignerName, value => {
    const entry = getSelectedArchiveEntry();
    if (!entry) return;
    entry.customerSignerName = value;
    saveState();
  });
  bindTextInput(el.archiveCustomerSignerRole, value => {
    const entry = getSelectedArchiveEntry();
    if (!entry) return;
    entry.customerSignerRole = value;
    saveState();
  });
  el.finalizeArchiveBtn.addEventListener("click", finalizeArchiveEntry);
  el.closeArchiveEditorBtn.addEventListener("click", () => {
    state.selectedArchiveId = null;
    saveState();
    renderArchive();
  });
}

function bindTextInput(input, setter) {
  input.addEventListener("input", () => {
    setter(input.value);
    saveState();
    updateTotalsAndSendState();
  });
}

function renderWeek() {
  el.daysContainer.innerHTML = "";
  state.week.forEach((entry, index) => {
    const card = document.createElement("article");
    card.className = "day-card";
    card.innerHTML = `
      <div class="day-head">
        <div>
          <div class="day-title">${entry.day}</div>
          <div class="day-date">${entry.date}</div>
        </div>
      </div>

      <div class="day-grid">
        <label>
          <span>Von</span>
          <input type="text" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" value="${escapeHtml(entry.from)}" data-index="${index}" data-field="from" />
        </label>
        <label>
          <span>Bis</span>
          <input type="text" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" value="${escapeHtml(entry.to)}" data-index="${index}" data-field="to" />
        </label>
        <label>
          <span>Pause (Min.)</span>
          <input type="text" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" value="${escapeHtml(entry.breakMinutes)}" data-index="${index}" data-field="breakMinutes" />
        </label>
      </div>

      <label class="top-gap">
        <span>Art der Arbeit / Bemerkung</span>
        <textarea rows="2" data-index="${index}" data-field="note" placeholder="Kurz notieren">${escapeHtml(entry.note)}</textarea>
      </label>

      <div class="day-footer">
        <span class="status-text">Status: ${buildStatus(entry)}</span>
        <strong class="hours-text">${formatHours(calcHours(entry.from, entry.to, entry.breakMinutes))}</strong>
      </div>
    `;

    el.daysContainer.appendChild(card);
    const inputs = card.querySelectorAll("input[data-index], textarea[data-index]");
    inputs.forEach(input => {
      input.addEventListener("input", handleDayInput);
      input.addEventListener("blur", handleDayBlur);
    });
  });
}

function handleDayInput(event) {
  const input = event.target;
  const idx = Number(input.dataset.index);
  const field = input.dataset.field;

  if (field === "from" || field === "to") {
    const digitsBefore = input.value.slice(0, input.selectionStart || 0).replace(/\D/g, "").length;
    const formatted = formatTypingTime(input.value);
    input.value = formatted;
    state.week[idx][field] = formatted;
    const newPos = digitsBefore <= 2 ? digitsBefore : digitsBefore + 1;
    requestAnimationFrame(() => input.setSelectionRange(newPos, newPos));
  } else if (field === "breakMinutes") {
    const onlyDigits = String(input.value || "").replace(/\D/g, "").slice(0, 3);
    input.value = onlyDigits;
    state.week[idx][field] = onlyDigits;
  } else {
    state.week[idx][field] = input.value;
  }

  state.weekTouched = true;
  saveState();
  updateDayCard(input.closest(".day-card"), state.week[idx]);
  updateTotalsAndSendState();
}

function handleDayBlur(event) {
  const input = event.target;
  const idx = Number(input.dataset.index);
  const field = input.dataset.field;

  if (field === "from" || field === "to") {
    state.week[idx][field] = normalizeTime(input.value);
    input.value = state.week[idx][field];
  }
  if (field === "breakMinutes") {
    state.week[idx][field] = normalizeMinutes(input.value);
    input.value = state.week[idx][field];
  }

  saveState();
  updateDayCard(input.closest(".day-card"), state.week[idx]);
  updateTotalsAndSendState();
}

function updateDayCard(card, entry) {
  if (!card) return;
  const statusEl = card.querySelector(".status-text");
  const hoursEl = card.querySelector(".hours-text");
  if (statusEl) statusEl.textContent = `Status: ${buildStatus(entry)}`;
  if (hoursEl) hoursEl.textContent = formatHours(calcHours(entry.from, entry.to, entry.breakMinutes));
}

function buildStatus(entry) {
  if (entry.from && entry.to && entry.breakMinutes !== "") return "vollständig";
  if (entry.from || entry.to || entry.breakMinutes || entry.note) return "unvollständig";
  return "offen";
}

function formatTypingTime(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 4);
  if (!digits) return "";
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function normalizeTime(value) {
  const formatted = formatTypingTime(value);
  const digits = formatted.replace(/\D/g, "");
  if (digits.length !== 4) return formatted;
  const hh = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  if (hh > 23 || mm > 59) return "";
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function normalizeMinutes(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 3);
}

function calcHours(from, to, breakMinutes) {
  if (!from || !to || !from.includes(":") || !to.includes(":")) return 0;
  const [fh, fm] = from.split(":").map(Number);
  const [th, tm] = to.split(":").map(Number);
  if ([fh, fm, th, tm].some(Number.isNaN)) return 0;
  const totalMinutes = (th * 60 + tm) - (fh * 60 + fm) - Number(breakMinutes || 0);
  return Math.max(0, totalMinutes / 60);
}

function formatHours(value) {
  return value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " h";
}

function updateTotalsAndSendState() {
  const total = state.week.reduce((sum, entry) => sum + calcHours(entry.from, entry.to, entry.breakMinutes), 0);
  el.weekHours.textContent = formatHours(total);

  const ready = Boolean(
    state.employeePlace.trim() &&
    state.employeeDate.trim() &&
    state.employeeSignature &&
    state.customerSignature &&
    state.customerSignerName.trim() &&
    state.acceptAgb
  );

  el.sendBtn.disabled = !ready;
}

function setupSignatureModal() {
  canvas = el.signatureCanvas;
  ctx = canvas.getContext("2d", { willReadFrequently: true });

  const resizeCanvas = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
  };

  window.addEventListener("resize", resizeCanvas);
  window.__resizeSignatureCanvas = resizeCanvas;

  canvas.addEventListener("pointerdown", (evt) => {
    evt.preventDefault();
    canvas.setPointerCapture(evt.pointerId);
    const p = getCanvasPoint(evt);
    drawing = true;
    lastX = p.x;
    lastY = p.y;
  });

  canvas.addEventListener("pointermove", (evt) => {
    if (!drawing) return;
    evt.preventDefault();
    const p = getCanvasPoint(evt);
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastX = p.x;
    lastY = p.y;
  });

  const stopDrawing = (evt) => {
    if (evt) evt.preventDefault();
    drawing = false;
  };
  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointercancel", stopDrawing);
  canvas.addEventListener("pointerleave", stopDrawing);

  el.clearSignatureCanvas.addEventListener("click", clearCanvas);
  el.closeSignatureModal.addEventListener("click", closeSignatureModal);
  el.saveSignatureCanvas.addEventListener("click", saveCurrentSignature);
  resizeCanvas();
}

function getCanvasPoint(evt) {
  const rect = canvas.getBoundingClientRect();
  return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
}

function clearCanvas() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function openSignatureModal(mode) {
  signatureMode = mode;
  el.signatureTitle.textContent = mode === "employee"
    ? "Mitarbeiter unterschreibt"
    : mode === "customer"
    ? "Kunde unterschreibt"
    : "Kunden-Unterschrift nachholen";
  el.signatureModal.classList.remove("hidden");
  document.body.classList.add("no-scroll");
  requestAnimationFrame(() => {
    if (window.__resizeSignatureCanvas) window.__resizeSignatureCanvas();
    clearCanvas();
  });
}

function closeSignatureModal() {
  el.signatureModal.classList.add("hidden");
  document.body.classList.remove("no-scroll");
  drawing = false;
  signatureMode = null;
}

function isCanvasBlank() {
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 0) return false;
  }
  return true;
}

function saveCurrentSignature() {
  if (isCanvasBlank()) {
    alert("Bitte zuerst unterschreiben.");
    return;
  }
  const dataUrl = canvas.toDataURL("image/png");
  if (signatureMode === "employee") state.employeeSignature = dataUrl;
  if (signatureMode === "customer") state.customerSignature = dataUrl;
  if (signatureMode === "archive-customer") {
    const entry = getSelectedArchiveEntry();
    if (entry) entry.customerSignature = dataUrl;
  }
  saveState();
  refreshSignaturePreviews();
  renderArchiveEditor();
  updateTotalsAndSendState();
  closeSignatureModal();
}

function refreshSignaturePreviews() {
  toggleSignaturePreview(el.employeeSignaturePreview, state.employeeSignature);
  toggleSignaturePreview(el.customerSignaturePreview, state.customerSignature);
}

function toggleSignaturePreview(img, src) {
  if (!img) return;
  if (src) {
    img.src = src;
    img.classList.remove("hidden");
  } else {
    img.classList.add("hidden");
    img.removeAttribute("src");
  }
}

function refreshAgbLink() {
  el.agbLink.href = state.agbLink || "#";
}

function renderProtocol() {
  el.protocolList.innerHTML = "";
  if (!state.protocol.length) {
    const li = document.createElement("li");
    li.className = "protocol-item";
    li.textContent = "Noch kein Versand erfolgt.";
    el.protocolList.appendChild(li);
    return;
  }

  [...state.protocol].reverse().forEach(item => {
    const li = document.createElement("li");
    li.className = `protocol-item ${item.status === "ok" ? "protocol-ok" : "protocol-error"}`;
    li.innerHTML = `
      <strong>${escapeHtml(item.targetType)}</strong><br>
      <span>${escapeHtml(item.email)}</span><br>
      <small>${escapeHtml(item.timestamp)} · ${escapeHtml(item.message)}</small>
    `;
    el.protocolList.appendChild(li);
  });
}

function renderArchive() {
  el.archiveList.innerHTML = "";
  if (!state.archive.length) {
    const empty = document.createElement("div");
    empty.className = "archive-item";
    empty.textContent = "Keine offenen archivierten Wochenzettel.";
    el.archiveList.appendChild(empty);
    renderArchiveEditor();
    return;
  }

  [...state.archive].sort((a, b) => new Date(b.archivedAt) - new Date(a.archivedAt)).forEach(entry => {
    const item = document.createElement("div");
    item.className = "archive-item";
    const expires = formatDateDisplay(fromISODateString(entry.visibleUntil));
    item.innerHTML = `
      <div class="archive-item-head">
        <div>
          <strong>${escapeHtml(entry.weekLabel)}</strong><br>
          <small>${escapeHtml(entry.customerName)} · ${escapeHtml(entry.workLocation || "-")}</small>
        </div>
        <span class="archive-badge">Unterschrift fehlt</span>
      </div>
      <p class="hint">Gesendet am ${escapeHtml(entry.sentAtLabel)} · sichtbar bis ${escapeHtml(expires)}</p>
      <button class="btn btn-secondary open-archive-entry" type="button" data-id="${entry.id}">Zur Unterschrift öffnen</button>
    `;
    el.archiveList.appendChild(item);
  });

  el.archiveList.querySelectorAll(".open-archive-entry").forEach(btn => {
    btn.addEventListener("click", () => {
      state.selectedArchiveId = btn.dataset.id;
      saveState();
      renderArchiveEditor();
    });
  });

  renderArchiveEditor();
}

function renderArchiveEditor() {
  const entry = getSelectedArchiveEntry();
  if (!entry) {
    el.archiveEditor.classList.add("hidden");
    return;
  }
  el.archiveEditor.classList.remove("hidden");
  el.archiveMeta.textContent = `${entry.weekLabel} · ${entry.customerName} · gesendet am ${entry.sentAtLabel}`;
  el.archiveCustomerSignerName.value = entry.customerSignerName || "";
  el.archiveCustomerSignerRole.value = entry.customerSignerRole || "";
  toggleSignaturePreview(el.archiveCustomerSignaturePreview, entry.customerSignature || "");
  el.finalizeArchiveBtn.disabled = !(entry.customerSignature && entry.customerSignerName && entry.customerSignerName.trim());
}

function getSelectedArchiveEntry() {
  if (!state.selectedArchiveId) return null;
  return state.archive.find(item => item.id === state.selectedArchiveId) || null;
}

async function handleSend() {
  updateTotalsAndSendState();
  if (el.sendBtn.disabled) return;

  if (!state.customerSignature || !state.customerSignerName.trim()) {
    alert("Senden geht erst, wenn der Kunde unterschrieben hat und der Name in Druckbuchstaben eingetragen ist. Ohne Kunden-Unterschrift wandert der Wochenzettel beim Wochenwechsel automatisch ins Archiv.");
    return;
  }

  if (!canSendEmails()) {
    alert("Versand ist noch nicht vollständig eingerichtet. Die Empfänger und Versanddaten werden später zentral von der Zeitarbeitsfirma hinterlegt.");
    return;
  }

  try {
    window.emailjs.init({ publicKey: state.emailjsPublicKey.trim() });
  } catch (err) {
    console.error(err);
  }

  const payload = buildCurrentPayload();

  el.sendBtn.disabled = true;
  el.sendBtn.textContent = "Senden läuft ...";

  await sendSignedPayload(payload, false);
  el.sendBtn.textContent = "Senden";
  updateTotalsAndSendState();
  renderProtocol();
  saveState();
  alert("Versand abgeschlossen. Bitte Versandprotokoll prüfen.");
}

function canSendEmails() {
  return Boolean(
    state.workerEmail && state.workerEmail.trim() &&
    state.agencyEmail && state.agencyEmail.trim() &&
    state.emailjsPublicKey && state.emailjsPublicKey.trim() &&
    state.emailjsServiceId && state.emailjsServiceId.trim() &&
    state.emailjsTemplateId && state.emailjsTemplateId.trim() &&
    window.emailjs
  );
}

function buildCurrentPayload() {
  return {
    employeeName: state.employeeName || "",
    customerName: state.customerName || "",
    workLocation: state.workLocation || "",
    employeePlace: state.employeePlace || "",
    employeeDate: state.employeeDate || "",
    customerSignerName: state.customerSignerName || "",
    customerSignerRole: state.customerSignerRole || "",
    week: JSON.parse(JSON.stringify(state.week)),
    employeeSignature: state.employeeSignature || "",
    customerSignature: state.customerSignature || "",
    weekHours: el.weekHours.textContent || formatHours(0),
    weekLabel: getWeekLabel(state.week)
  };
}

function buildArchiveEntryFromPayload(payload, customSentLabel) {
  const now = new Date();
  return {
    id: `arch-${payload.weekLabel}-${payload.customerName}-${payload.employeeName}`.replace(/\s+/g, "-").toLowerCase(),
    weekLabel: payload.weekLabel,
    customerName: payload.customerName,
    employeeName: payload.employeeName,
    workLocation: payload.workLocation,
    employeePlace: payload.employeePlace,
    employeeDate: payload.employeeDate,
    customerSignerName: payload.customerSignerName || "",
    customerSignerRole: payload.customerSignerRole || "",
    week: payload.week,
    employeeSignature: payload.employeeSignature,
    customerSignature: "",
    weekHours: payload.weekHours,
    sentAt: toISODateString(now),
    sentAtLabel: customSentLabel || now.toLocaleString("de-DE"),
    archivedAt: toISODateString(now),
    visibleUntil: toISODateString(addDays(now, ARCHIVE_VISIBLE_DAYS))
  };
}

function upsertArchiveEntry(payload, customSentLabel) {
  const entry = buildArchiveEntryFromPayload(payload, customSentLabel);
  const existingIndex = state.archive.findIndex(item => item.id === entry.id);
  if (existingIndex >= 0) state.archive[existingIndex] = entry;
  else state.archive.push(entry);
}

async function finalizeArchiveEntry() {
  const entry = getSelectedArchiveEntry();
  if (!entry) return;
  if (!entry.customerSignature || !entry.customerSignerName || !entry.customerSignerName.trim()) {
    alert("Bitte Kunden-Unterschrift und Name in Druckbuchstaben ergänzen.");
    return;
  }
  if (!canSendEmails()) {
    alert("Versand ist noch nicht vollständig eingerichtet.");
    return;
  }

  try {
    window.emailjs.init({ publicKey: state.emailjsPublicKey.trim() });
  } catch (err) {
    console.error(err);
  }

  await sendSignedPayload(entry, true);
  state.archive = state.archive.filter(item => item.id !== entry.id);
  state.selectedArchiveId = null;
  saveState();
  renderArchive();
  renderProtocol();
  alert("Archiv-Zettel final versendet und aus dem Archiv entfernt.");
}

async function processArchiveVisibility() {
  if (!state.archive.length) return;
  const now = new Date();
  const stillVisible = [];

  for (const entry of state.archive) {
    const expires = fromISODateString(entry.visibleUntil);
    if (expires > now) {
      stillVisible.push(entry);
      continue;
    }

    if (canSendEmails()) {
      try {
        window.emailjs.init({ publicKey: state.emailjsPublicKey.trim() });
        await sendWorkerArchiveCopy(entry);
        addProtocol("Archiv-Ablauf", state.workerEmail.trim(), "ok", `Archiv-Eintrag ${entry.weekLabel} an Mitarbeiter gesendet und aus der App entfernt`);
      } catch (err) {
        console.error(err);
        addProtocol("Archiv-Ablauf", state.workerEmail.trim() || "-", "error", `Archiv-Eintrag ${entry.weekLabel} konnte nicht an den Mitarbeiter gesendet werden`);
      }
    } else {
      addProtocol("Archiv-Ablauf", state.workerEmail?.trim() || "-", "error", `Archiv-Eintrag ${entry.weekLabel} aus der App entfernt. Versand an Mitarbeiter war nicht konfiguriert.`);
    }
  }

  state.archive = stillVisible;
  if (state.selectedArchiveId && !state.archive.some(item => item.id === state.selectedArchiveId)) {
    state.selectedArchiveId = null;
  }
  saveState();
}

async function sendSignedPayload(payload, fromArchive) {
  const pdfBase64 = await buildPdfBase64FromPayload(payload);
  const common = buildMailCommon(payload, pdfBase64, fromArchive ? "Archiv-Zettel final versendet." : "Automatisch aus der App versendet.");
  const recipients = [
    { email: state.agencyEmail.trim(), targetType: "Leihfirma" },
    { email: state.customerEmail.trim(), targetType: "Kunde" },
    { email: state.workerEmail.trim(), targetType: "Mitarbeiter-Kopie" }
  ];
  await sendToRecipients(common, recipients);
}

async function sendWorkerArchiveCopy(entry) {
  const pdfBase64 = await buildPdfBase64FromPayload(entry);
  const common = buildMailCommon(entry, pdfBase64, "Archiv-Zettel nach 4 Wochen automatisch an den Mitarbeiter gesendet.");
  const recipients = [{ email: state.workerEmail.trim(), targetType: "Mitarbeiter-Archivkopie" }];
  await sendToRecipients(common, recipients);
}

function buildMailCommon(payload, pdfBase64, messageText) {
  return {
    subject: `Wochenzettel ${payload.employeeName || "Mitarbeiter"}`,
    employee_name: payload.employeeName || "",
    customer_name: payload.customerName || "",
    work_location: payload.workLocation || "",
    place_and_date: `${payload.employeePlace || "-"}, ${payload.employeeDate || "-"}`,
    week_hours: payload.weekHours || formatHours(0),
    attachment_name: "wochenzettel.pdf",
    attachment_content: pdfBase64,
    message_text: messageText
  };
}

async function sendToRecipients(common, recipients) {
  for (const rec of recipients) {
    try {
      await window.emailjs.send(
        state.emailjsServiceId.trim(),
        state.emailjsTemplateId.trim(),
        { ...common, to_email: rec.email, recipient_type: rec.targetType }
      );
      addProtocol(rec.targetType, rec.email, "ok", "Versand erfolgreich");
    } catch (err) {
      console.error(err);
      addProtocol(rec.targetType, rec.email, "error", "Versand fehlgeschlagen");
    }
    await delay(1200);
  }
}

function addProtocol(targetType, email, status, message) {
  state.protocol.push({
    targetType,
    email,
    status,
    message,
    timestamp: new Date().toLocaleString("de-DE")
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function buildPdfBase64FromPayload(payload) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = 14;
  doc.setFontSize(16);
  doc.text("Digitaler Wochenzettel", 14, y);
  y += 8;

  doc.setFontSize(11);
  doc.text(`Mitarbeiter: ${payload.employeeName || "-"}`, 14, y); y += 6;
  doc.text(`Kunde: ${payload.customerName || "-"}`, 14, y); y += 6;
  doc.text(`Arbeitsort: ${payload.workLocation || "-"}`, 14, y); y += 6;
  doc.text(`Ort / Datum: ${payload.employeePlace || "-"}, ${payload.employeeDate || "-"}`, 14, y); y += 9;

  doc.setFontSize(10);
  doc.text("Tag", 14, y);
  doc.text("Datum", 40, y);
  doc.text("Von", 70, y);
  doc.text("Bis", 90, y);
  doc.text("Pause", 110, y);
  doc.text("Std.", 132, y);
  doc.text("Bemerkung", 146, y);
  y += 3;
  doc.line(14, y, 196, y);
  y += 5;

  (payload.week || []).forEach(day => {
    const note = day.note || "-";
    doc.text(day.day, 14, y);
    doc.text(day.date, 40, y);
    doc.text(day.from || "-", 70, y);
    doc.text(day.to || "-", 90, y);
    doc.text(day.breakMinutes || "-", 110, y);
    doc.text(formatHours(calcHours(day.from, day.to, day.breakMinutes)).replace(" h", ""), 132, y);
    const wrapped = doc.splitTextToSize(note, 48);
    doc.text(wrapped, 146, y);
    y += Math.max(7, wrapped.length * 5);
    if (y > 240) {
      doc.addPage();
      y = 20;
    }
  });

  y += 4;
  doc.text(`Wochenstunden: ${payload.weekHours || formatHours(0)}`, 14, y);
  y += 10;

  doc.text("Mitarbeiter-Unterschrift", 14, y);
  if (payload.employeeSignature) doc.addImage(payload.employeeSignature, "PNG", 60, y - 7, 55, 18);
  y += 24;

  doc.text("Kunden-Unterschrift", 14, y);
  if (payload.customerSignature) doc.addImage(payload.customerSignature, "PNG", 60, y - 7, 55, 18);
  y += 24;

  doc.text(`Name in Druckbuchstaben: ${payload.customerSignerName || "-"}`, 14, y); y += 6;
  doc.text(`Funktion / Rolle: ${payload.customerSignerRole || "-"}`, 14, y);

  const dataUri = doc.output("datauristring");
  return dataUri.split(",")[1];
}

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
