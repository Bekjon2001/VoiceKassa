"use strict";

// Sahifa qaysi manzildan ochildi (https:55982 yoki http:55983) —
// API ham shu joyga ulanadi, "mixed content" bloki yo'q. Fayl sifatida
// ochildi (file://) bo'lsa standart portga tushadi.
const API_BASE = location.protocol.startsWith("http")
  ? `${location.protocol}//${location.host}`
  : "http://localhost:55983";
const SESSION_KEY = "vk_super_session";

const JARVIS_KEY = "vk_jarvis_enabled"; // Jarvis (AI buyruqlar) switch holati — localStorage

// JARVIS rejimi (ERKIN): switch yoqilgan bo'lsa — "AI"/"Jarvis" vaqf so'zi
// shart EMAS. Har qanday yozilgan/aytilgan matn avval buyruq sifatida
// tekshiriladi; tanilmagan matn oddiy AI savoliga aylanadi.
function isJarvisOn() { const el = $("jarvis-toggle"); return !!el && el.checked; }
function jarvisShouldRun() { return isJarvisOn(); }

// Jarvis switch holatini tiklash (sahifa yangilansa ham saqlanadi) va saqlash
(function () {
  const wrap = document.getElementById("jarvis-wrap");
  const el = document.getElementById("jarvis-toggle");
  if (!el) return;
  try { el.checked = localStorage.getItem(JARVIS_KEY) === "1"; } catch { /* ignore */ }
  const apply = () => { if (wrap) wrap.classList.toggle("jarvis-toggle--on", el.checked); };
  apply();
  el.addEventListener("change", () => {
    try { localStorage.setItem(JARVIS_KEY, el.checked ? "1" : "0"); } catch { /* ignore */ }
    apply();
    // Switch yoqilganda Jarvis doimiy eshitishni boshlaydi, o'chirilganda to'xtatadi
    if (el.checked) startAlwaysListen(); else stopAlwaysListen();
  });
})();

const VIEW_TITLES = {
  restaurants: ["Restoranlar", "Restoranlar va obunalarni boshqaring."],
  "restaurant-detail": ["Restoran ma’lumoti", "Tanlangan restoran batafsil ma’lumoti."],
  create: ["Yangi restoran", "Yangi restoran va uning egasini ro‘yxatdan o‘tkazing."],
  markets: ["Supermarketlar", "Supermarketlar va obunalarni boshqaring."],
  "market-detail": ["Supermarket ma’lumoti", "Tanlangan supermarket batafsil ma’lumoti."],
  "market-create": ["Yangi supermarket", "Yangi supermarket va uning egasini ro‘yxatdan o‘tkazing."],
  system: ["Tizim sozlamalari", "Platforma darajasidagi sozlamalar."],
  ai: ["AI yordamchi", "Ovozli AI yordamchi — platforma haqida savol bering."],
};

let superAdminToken = "";
let selectedRestaurantId = null;
let selectedRestaurant = null;
let restaurantsCache = [];
let selectedMarketId = null;
let selectedMarket = null;
let marketsCache = [];
let currentMarketFilter = "";
// Bir vaqtda bitta AI jarayoni (always-listen so'rovlari to'planib ketmasligi uchun).
// Fayl boshida e'lon qilinadi — fayl yuklanishining istalgan joyidagi runtime xato
// ham Jarvis ishlashini buzmaganligi uchun.
let jarvisBusy = false;

// ---------- Yordamchi funksiyalar ----------
function $(id) { return document.getElementById(id); }

// ---------- Kun/Tun (light/dark) rejim ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  try { localStorage.setItem("vk_theme", theme === "dark" ? "dark" : "light"); } catch { /* ignore */ }
  const btn = $("theme-toggle");
  if (btn) {
    btn.textContent = theme === "dark" ? "🌙" : "☀️";
    btn.title = theme === "dark" ? "Kun (yorugʻ) rejimga o‘tish" : "Tun (qorongʻi) rejimga o‘tish";
  }
}
// Sahifa ochilganda head'dagi inline skript qoʻllagan rejimni tugmaga aks ettiramiz
applyTheme(document.documentElement.dataset.theme);

const themeToggleBtn = $("theme-toggle");
if (themeToggleBtn) {
  themeToggleBtn.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
}

function tokenHeaders(headers = {}) {
  if (superAdminToken) headers.Authorization = "Bearer " + superAdminToken;
  return headers;
}

function openAdminWorkspace(token) {
  superAdminToken = token || "";
  try {
    sessionStorage.setItem("vk_owner_session", JSON.stringify({ role: "super-admin", token: superAdminToken }));
    sessionStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
  location.replace("admin.html");
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function fmtSum(value) {
  return Number(value || 0).toLocaleString("uz-UZ");
}

function formatDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("uz-UZ")
    : "-";
}

function toLocalDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function setMsg(el, text, state) {
  if (!el) return;
  el.textContent = text;
  el.className = "form-message" + (state ? " " + state : "");
}

function flash(text, isError) {
  const el = $("sa-flash");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("err", Boolean(isError));
  el.hidden = false;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => { el.hidden = true; }, 6000);
}

function saveToken(token) {
  superAdminToken = token || "";
  try {
    if (token) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token }));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
}

function restoreToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw).token || "") : "";
  } catch { return ""; }
}

async function getJson(url) {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: tokenHeaders({ "X-Super-Admin-Token": superAdminToken }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) {
      // Eski/yaroqsiz token — tozalab login ekraniga qaytamiz.
      saveToken("");
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
      if (location.pathname) location.reload();
    }
    throw new Error((data && data.error) || "Ma’lumotni yuklab bo‘lmadi (" + response.status + ").");
  }
  return data;
}
// ---------- POST so'rovlari ----------
async function postJson(url, body, headers = {}) {
  const response = await fetch(`${API_BASE}${url}`, {
    method: "POST",
    headers: tokenHeaders(Object.assign({ "Content-Type": "application/json" }, headers)),
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error((data && data.error) || "So‘rov bajarilmadi (" + response.status + ").");
  }
  return data;
}

// ---------- Ko'rinish almashtirish ----------
function setView(view) {
  document.querySelectorAll(".nav-item[data-view]")
    .forEach(nav => nav.classList.toggle("active", nav.dataset.view === view));
  document.querySelectorAll("[data-view-panel]")
    .forEach(panel => { panel.hidden = panel.dataset.viewPanel !== view; });
  const pair = VIEW_TITLES[view] || [view, ""];
  $("sa-view-title").textContent = pair[0];
  $("sa-view-subtitle").textContent = pair[1];
}

// Hozirgi ochiq bo'limni qaytaradi: nav-item.active dan olinadi,
// topilmasa birinchi ko'rinib turgan paneldan aniqlanadi.
function getCurrentView() {
  const nav = document.querySelector(".nav-item[data-view].active");
  if (nav && nav.dataset.view) return nav.dataset.view;

  const visible = [...document.querySelectorAll("[data-view-panel]")]
    .find(panel => !panel.hidden);
  return visible ? visible.dataset.viewPanel : "restaurants";
}

document.querySelectorAll(".nav-item[data-view]").forEach(item =>
  item.addEventListener("click", () => setView(item.dataset.view)));

$("show-create-view").addEventListener("click", () => setView("create"));

$("show-create-market-view").addEventListener("click", () => setView("market-create"));

// Alohida ma'lumot sahifalaridan orqaga qaytish — tepada va pastdagi tugmalar
$("restaurant-detail-back").addEventListener("click", () => setView("restaurants"));
$("restaurant-detail-back-foot").addEventListener("click", () => setView("restaurants"));
$("market-detail-back").addEventListener("click", () => setView("markets"));
$("market-detail-back-foot").addEventListener("click", () => setView("markets"));

$("sa-logout-button").addEventListener("click", () => {
  saveToken("");
  location.reload();
});

document.querySelectorAll('a[href="admin.html"]').forEach(link => {
  link.addEventListener("click", event => {
    event.preventDefault();
    openAdminWorkspace(superAdminToken);
  });
});

// ---------- Auth: Super Admin kirishi va birinchi akkaunt ----------
$("show-first-super-form").addEventListener("click", () => {
  const form = $("first-super-form");
  form.hidden = !form.hidden;
  if (!form.hidden) form.querySelector("input").focus();
});

$("super-login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("super-auth-message");
  setMsg(message, "Kirilmoqda...");
  // Eski/yaroqsiz tokenni tozalaymiz — 401 xatolikning oldini oladi.
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  superAdminToken = "";
  try {
    const result = await postJson("/Business/LoginSuperAdmin/super-admin/login", {
      login: $("sa-login").value.trim(),
      password: $("sa-password").value,
    });
    saveToken(result.accessToken);
    showDashboard();
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

$("first-super-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("super-auth-message");
  setMsg(message, "Yaratilmoqda...");
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  superAdminToken = "";
  try {
    const result = await postJson("/Business/CreateFirstSuperAdmin/super-admin/first", {
      fullName: event.target.elements.fullName.value.trim(),
      phoneNumber: event.target.elements.phoneNumber.value.trim(),
      login: event.target.elements.login.value.trim(),
      password: event.target.elements.password.value,
    }, event.target.elements.setupKey.value
      ? { "X-Setup-Key": event.target.elements.setupKey.value }
      : {});
    saveToken(result.accessToken);
    showDashboard();
    setMsg(message, "Super Admin yaratildi.", "ok");
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

// ---------- Yangi restoran yaratish formasi ----------
$("restaurant-create-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("restaurant-create-message");
  setMsg(message, "Saqlanmoqda...");
  try {
    const elements = event.target.elements;
    const subscriptionError = validateSubscriptionEnd(elements.paymentPaidAt.value, elements.subscriptionMonths.value);
    if (subscriptionError) {
      setMsg(message, subscriptionError, "err");
      return;
    }
    await postJson("/api/super-admin/restaurants", {
      restaurantName: elements.restaurantName.value.trim(),
      ownerFullName: elements.ownerFullName.value.trim(),
      ownerPhoneNumber: elements.ownerPhoneNumber.value.trim(),
      subscriptionAmount: Number(elements.subscriptionAmount.value),
      paymentPaidAt: new Date(elements.paymentPaidAt.value).toISOString(),
      subscriptionMonths: Number(elements.subscriptionMonths.value),
      login: elements.login.value.trim(),
      password: elements.password.value,
    }, { "X-Super-Admin-Token": superAdminToken });
    event.target.reset();
    setMsg(message, "Restoran yaratildi.", "ok");
    flash("Yangi restoran ro‘yxatga olindi.");
    setView("restaurants");
    loadRestaurants();
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

// ---------- Yangi supermarket yaratish formasi ----------
$("market-create-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("market-create-message");
  setMsg(message, "Saqlanmoqda...");
  try {
    const elements = event.target.elements;
    const subscriptionError = validateSubscriptionEnd(elements.paymentPaidAt.value, elements.subscriptionMonths.value);
    if (subscriptionError) {
      setMsg(message, subscriptionError, "err");
      return;
    }
    await postJson("/api/super-admin/markets", {
      marketName: elements.marketName.value.trim(),
      ownerFullName: elements.ownerFullName.value.trim(),
      ownerPhoneNumber: elements.ownerPhoneNumber.value.trim(),
      subscriptionAmount: Number(elements.subscriptionAmount.value),
      paymentPaidAt: new Date(elements.paymentPaidAt.value).toISOString(),
      subscriptionMonths: Number(elements.subscriptionMonths.value),
      login: elements.login.value.trim(),
      password: elements.password.value,
    }, { "X-Super-Admin-Token": superAdminToken });
    event.target.reset();
    setMsg(message, "Supermarket yaratildi.", "ok");
    flash("Yangi supermarket ro‘yxatga olindi.");
    setView("markets");
    loadMarkets();
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

// ---------- Restoranlar jadvali ----------
let currentFilter = "";

// Holat pill: Passiv > obuna muddati ustuvorligi bilan.
function statusPillHtml(owner, business) {
  if (business && business.isActive === false) return '<span class="pill pill--off">Arxivlangan</span>';
  if (owner.isActive === false) return '<span class="pill pill--off">Passiv</span>';
  const activeSub = new Date(owner.subscriptionEndsAt) > new Date();
  return activeSub
    ? '<span class="pill pill--ok">Aktiv</span>'
    : '<span class="pill pill--bad">Tugagan</span>';
}

function ownerCellsHtml(restaurant) {
  const owner = restaurant._owner;
  if (!owner) {
    return '<td class="cell-owner"><span class="cell-loading">...</span></td>'
      + '<td>-</td><td>-</td><td>-</td><td>-</td>'
      + '<td class="cell-status"><span class="cell-loading">...</span></td>';
  }
  return `<td class="cell-owner">${esc(owner.ownerFullName || "-")}</td>`
    + `<td>${esc(owner.ownerPhoneNumber || restaurant.phoneNumber || "-")}</td>`
    + `<td>${fmtSum(owner.subscriptionAmount)} so‘m</td>`
    + `<td>${formatDate(owner.paymentPaidAt)}</td>`
    + `<td>${owner.subscriptionMonths || 0} oy</td>`
    + `<td class="cell-status">${statusPillHtml(owner, restaurant)}</td>`;
}

// ---------- Sahifalash (pagination) ----------
const PAGE_SIZES = [10, 50, 100, 150, 200];
const restaurantPaging = { page: 1, size: 10 };
const marketPaging = { page: 1, size: 10 };

// Pagination panelini hasil qiladi va tugmalarini bog'laydi.
function renderPagination(containerId, state, total, onChanged) {
  const el = $(containerId);
  if (!el) return;
  const size = state.size;
  const maxPage = Math.max(1, Math.ceil(total / size));
  if (state.page > maxPage) state.page = maxPage;
  const page = state.page;
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  const start = Math.max(1, page - 2);
  const end = Math.min(maxPage, page + 2);

  const parts = [];
  parts.push(`<button class="pg-btn" data-pg="prev" ${page <= 1 ? "disabled" : ""}>◀ Oldingi</button>`);
  if (start > 1) parts.push('<span class="pg-ell">…</span>');
  for (let i = start; i <= end; i++) {
    parts.push(`<button class="pg-num${i === page ? " pg-current" : ""}" data-pg="${i}">${i}</button>`);
  }
  if (end < maxPage) parts.push('<span class="pg-ell">…</span>');
  parts.push(`<button class="pg-btn" data-pg="next" ${page >= maxPage ? "disabled" : ""}>Keyingi ▶</button>`);
  parts.push(`<span class="pg-info">Jami ${total} ta · ${from}–${to}</span>`);
  parts.push('<select class="pg-size" data-pg-size>'
    + PAGE_SIZES.map(s => `<option value="${s}" ${s === size ? "selected" : ""}>${s} ta</option>`).join("")
    + "</select>");
  el.innerHTML = parts.join("");

  el.querySelectorAll("[data-pg]").forEach(btn => btn.addEventListener("click", () => {
    if (btn.disabled) return;
    const v = btn.dataset.pg;
    if (v === "prev") state.page = Math.max(1, page - 1);
    else if (v === "next") state.page = Math.min(maxPage, page + 1);
    else state.page = Number(v);
    onChanged();
  }));
  const sel = el.querySelector("[data-pg-size]");
  if (sel) sel.addEventListener("change", () => {
    state.size = Number(sel.value);
    state.page = 1;
    onChanged();
  });
}

function renderRestaurantRows() {
  const tbody = $("restaurant-list");
  const query = currentFilter.trim().toLowerCase();
  const visible = restaurantsCache.filter(r => !query ||
    [r.name, r.address, r.phoneNumber].join(" ").toLowerCase().includes(query));

  if (!visible.length) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted)">'
      + (restaurantsCache.length ? "Mos restoran topilmadi." : "Restoranlar hali yo‘q.")
      + "</td></tr>";
    renderPagination("restaurant-pagination", restaurantPaging, 0, renderRestaurantRows);
    return;
  }

  const size = restaurantPaging.size;
  const maxPage = Math.ceil(visible.length / size);
  if (restaurantPaging.page > maxPage) restaurantPaging.page = maxPage;
  const page = restaurantPaging.page;
  const slice = visible.slice((page - 1) * size, page * size);

  tbody.innerHTML = "";
  slice.forEach(restaurant => {
    const row = document.createElement("tr");
    row.className = "rowlink";
    row.dataset.business = restaurant.id;
    if (restaurant.id === selectedRestaurantId) row.classList.add("row-selected");
    row.innerHTML =
      `<td>${restaurant.id}</td>`
      + `<td><strong>${esc(restaurant.name)}</strong><small>${esc(restaurant.address || "Manzil kiritilmagan")}</small></td>`
      + ownerCellsHtml(restaurant)
      + '<td><button class="btn btn-ghost btn-sm row-action" type="button">Ko‘rish</button></td>';
    row.addEventListener("click", () => selectRestaurant(restaurant, row));
    tbody.appendChild(row);
  });
  renderPagination("restaurant-pagination", restaurantPaging, visible.length, renderRestaurantRows);
}
// ---------- Restoranlarni yuklash va boyitish ----------
async function loadRestaurants() {
  selectedRestaurantId = null;
  selectedRestaurant = null;
  $("owner-actions").hidden = true;
  $("reset-credentials-form").hidden = true;
  restaurantsCache = [];
  renderStatsBar(0, 0, 0);
  try {
    const all = await getJson("/api/super-admin/businesses");
    // Faqat Restaurant (Type = 0) filtri — Supermarket alohida bo'limda.
    restaurantsCache = (Array.isArray(all) ? all : []).filter(b => Number(b.type) === 0);
  } catch (error) {
    restaurantsCache = [];
    $("restaurant-list").innerHTML =
      `<tr><td colspan="9" style="text-align:center;color:var(--red)">${esc(error.message)}</td></tr>`;
    return;
  }
  renderRestaurantRows();

  // Har bir restoran uchun egasini parallel olib kelamiz.
  await Promise.allSettled(restaurantsCache.map(r => enrichWithOwner(r)));
  renderRestaurantRows();
  updateSuperStats();
}

// ---------- Supermarketlarni yuklash va boyitish ----------
async function loadMarkets() {
  selectedMarketId = null;
  selectedMarket = null;
  $("market-owner-actions").hidden = true;
  $("market-reset-credentials-form").hidden = true;
  renderMarketStatsBar(0, 0, 0);
  marketsCache = [];
  try {
    const all = await getJson("/api/super-admin/businesses");
    // Faqat Market (1) turi — Supermarketlar bo‘limi.
    marketsCache = (Array.isArray(all) ? all : []).filter(b => Number(b.type) === 1);
  } catch (error) {
    marketsCache = [];
    $("market-list").innerHTML =
      `<tr><td colspan="9" style="text-align:center;color:var(--red)">${esc(error.message)}</td></tr>`;
    return;
  }
  renderMarketRows();

  // Har bir supermarket uchun egasini parallel olib kelamiz.
  await Promise.allSettled(marketsCache.map(m => enrichWithOwner(m)));
  renderMarketRows();
  updateMarketStats();
}

async function enrichWithOwner(restaurant) {
  try {
    restaurant._owner = await getJson(`/api/super-admin/businesses/${restaurant.id}/owner`);
  } catch {
    restaurant._owner = null; // ega topilmadi / xatolik
  }
}

function updateSuperStats() {
  let active = 0;
  let expired = 0;
  let passive = 0;
  restaurantsCache.forEach(r => {
    if (!r._owner) return;
    if (r.isActive === false || r._owner.isActive === false) passive++;
    else if (r._owner.subscriptionEndsAt) {
      new Date(r._owner.subscriptionEndsAt) > new Date() ? active++ : expired++;
    }
  });
  renderStatsBar(restaurantsCache.length, active, expired, passive);
}

function renderStatsBar(total, active, expired, passive) {
  $("sa-total").textContent = String(total);
  $("sa-active").textContent = String(active);
  $("sa-expired").textContent = String(expired);
  $("sa-passive").textContent = String(passive);
}

function updateMarketStats() {
  let active = 0;
  let expired = 0;
  let passive = 0;
  marketsCache.forEach(m => {
    if (!m._owner) return;
    if (m.isActive === false || m._owner.isActive === false) passive++;
    else if (m._owner.subscriptionEndsAt) {
      new Date(m._owner.subscriptionEndsAt) > new Date() ? active++ : expired++;
    }
  });
  renderMarketStatsBar(marketsCache.length, active, expired, passive);
}

function renderMarketStatsBar(total, active, expired, passive) {
  $("market-total").textContent = String(total);
  $("market-active").textContent = String(active);
  $("market-expired").textContent = String(expired);
  $("market-passive").textContent = String(passive);
}

// ---------- Supermarketlar jadvali ----------
function marketOwnerCellsHtml(market) {
  const owner = market._owner;
  if (!owner) {
    return '<td class="cell-owner"><span class="cell-loading">...</span></td>'
      + '<td>-</td><td>-</td><td>-</td><td>-</td>'
      + '<td class="cell-status"><span class="cell-loading">...</span></td>';
  }
  return `<td class="cell-owner">${esc(owner.ownerFullName || "-")}</td>`
    + `<td>${esc(owner.ownerPhoneNumber || market.phoneNumber || "-")}</td>`
    + `<td>${fmtSum(owner.subscriptionAmount)} so‘m</td>`
    + `<td>${formatDate(owner.paymentPaidAt)}</td>`
    + `<td>${owner.subscriptionMonths || 0} oy</td>`
    + `<td class="cell-status">${statusPillHtml(owner, market)}</td>`;
}

function renderMarketRows() {
  const tbody = $("market-list");
  const query = currentMarketFilter.trim().toLowerCase();
  const visible = marketsCache.filter(m => !query ||
    [m.name, m.address, m.phoneNumber].join(" ").toLowerCase().includes(query));

  if (!visible.length) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted)">'
      + (marketsCache.length ? "Mos supermarket topilmadi." : "Supermarketlar hali yo‘q.")
      + "</td></tr>";
    renderPagination("market-pagination", marketPaging, 0, renderMarketRows);
    return;
  }

  const size = marketPaging.size;
  const maxPage = Math.ceil(visible.length / size);
  if (marketPaging.page > maxPage) marketPaging.page = maxPage;
  const page = marketPaging.page;
  const slice = visible.slice((page - 1) * size, page * size);

  tbody.innerHTML = "";
  slice.forEach(market => {
    const row = document.createElement("tr");
    row.className = "rowlink";
    row.dataset.business = market.id;
    if (market.id === selectedMarketId) row.classList.add("row-selected");
    row.innerHTML =
      `<td>${market.id}</td>`
      + `<td><strong>${esc(market.name)}</strong><small>${esc(market.address || "Manzil kiritilmagan")}</small></td>`
      + marketOwnerCellsHtml(market)
      + '<td><button class="btn btn-ghost btn-sm row-action" type="button">Ko‘rish</button></td>';
    row.addEventListener("click", () => selectMarket(market, row));
    tbody.appendChild(row);
  });
  renderPagination("market-pagination", marketPaging, visible.length, renderMarketRows);
}

// ---------- Restoran tanlash (batafsil panel) ----------
async function selectRestaurant(restaurant, row) {
  document.querySelectorAll("#restaurant-list .row-selected")
    .forEach(other => other.classList.remove("row-selected"));
  row.classList.add("row-selected");

  selectedRestaurantId = restaurant.id;
  $("selected-restaurant").textContent = restaurant.name;
  const details = $("payment-details");
  details.innerHTML = '<p class="empty" style="margin-top:0">Yuklanmoqda...</p>';

  try {
    const owner = restaurant._owner || await getJson(`/api/super-admin/businesses/${restaurant.id}/owner`);
    restaurant._owner = owner;
    details.innerHTML = `<div class="detail-grid">
      <div class="detail-item"><small>Xo‘jayin</small><strong>${esc(owner.ownerFullName)}</strong></div>
      <div class="detail-item"><small>Telefon</small><strong>${esc(owner.ownerPhoneNumber || "-")}</strong></div>
      <div class="detail-item"><small>Login</small><strong>${esc(owner.login)}</strong></div>
      <div class="detail-item"><small>To‘lov summasi</small><strong>${fmtSum(owner.subscriptionAmount)} so‘m</strong></div>
      <div class="detail-item"><small>To‘lov sanasi</small><strong>${formatDate(owner.paymentPaidAt)}</strong></div>
      <div class="detail-item"><small>Obuna</small><strong>${owner.subscriptionMonths || 0} oy</strong></div>
      <div class="detail-item"><small>Tugash sanasi</small><strong>${formatDate(owner.subscriptionEndsAt)}</strong></div>
      <div class="detail-item"><small>Holati</small><strong>${statusPillHtml(owner, restaurant)}</strong></div>
    </div>`;
    // Harakat tugmalari: Passiv/Faollashtirish + login/parolni tiklash.
    selectedRestaurant = restaurant;
    $("owner-actions").hidden = false;
    $("toggle-owner-status").textContent = owner.isActive === false ? "Faollashtirish" : "Passiv qilish";
    $("archive-restaurant-business").textContent = restaurant.isActive === false ? "Arxivdan tiklash" : "Arxivlash";
    $("restaurant-business-name").value = restaurant.name || "";
    $("restaurant-business-address").value = restaurant.address || "";
    $("restaurant-business-phone").value = restaurant.phoneNumber || "";
    $("restaurant-business-form").hidden = true;
    $("restaurant-owner-name").value = owner.ownerFullName || "";
    $("restaurant-owner-phone").value = owner.ownerPhoneNumber || "";
    $("restaurant-owner-amount").value = owner.subscriptionAmount ?? 0;
    $("restaurant-owner-paid-at").value = toLocalDateTime(owner.paymentPaidAt);
    $("restaurant-owner-months").value = owner.subscriptionMonths || 1;
    $("restaurant-owner-ends-at").value = toDateInputValue(owner.subscriptionEndsAt);
    $("restaurant-owner-form").hidden = true;
    $("new-owner-login").value = owner.login || "";
    $("new-owner-password").value = "";
    setMsg($("reset-credentials-message"), "");
    updateSuperStats();
  } catch (error) {
    details.innerHTML = `<p class="empty" style="margin-top:0">${esc(error.message)}</p>`;
  }
  // "Ko'rish" bosilganda — ma'lumot ALOHIDA SAHIFADA ochiladi
  setView("restaurant-detail");
}

// ---------- Supermarket tanlash (batafsil panel) ----------
async function selectMarket(market, row) {
  document.querySelectorAll("#market-list .row-selected")
    .forEach(other => other.classList.remove("row-selected"));
  row.classList.add("row-selected");

  selectedMarketId = market.id;
  $("selected-market").textContent = market.name;
  const details = $("market-payment-details");
  details.innerHTML = '<p class="empty" style="margin-top:0">Yuklanmoqda...</p>';

  try {
    const owner = market._owner || await getJson(`/api/super-admin/businesses/${market.id}/owner`);
    market._owner = owner;
    details.innerHTML = `<div class="detail-grid">
      <div class="detail-item"><small>Xo‘jayin</small><strong>${esc(owner.ownerFullName)}</strong></div>
      <div class="detail-item"><small>Telefon</small><strong>${esc(owner.ownerPhoneNumber || "-")}</strong></div>
      <div class="detail-item"><small>Login</small><strong>${esc(owner.login)}</strong></div>
      <div class="detail-item"><small>To‘lov summasi</small><strong>${fmtSum(owner.subscriptionAmount)} so‘m</strong></div>
      <div class="detail-item"><small>To‘lov sanasi</small><strong>${formatDate(owner.paymentPaidAt)}</strong></div>
      <div class="detail-item"><small>Obuna</small><strong>${owner.subscriptionMonths || 0} oy</strong></div>
      <div class="detail-item"><small>Tugash sanasi</small><strong>${formatDate(owner.subscriptionEndsAt)}</strong></div>
      <div class="detail-item"><small>Holati</small><strong>${statusPillHtml(owner, market)}</strong></div>
    </div>`;
    // Harakat tugmalari: Passiv/Faollashtirish + login/parolni tiklash.
    selectedMarket = market;
    $("market-owner-actions").hidden = false;
    $("market-toggle-status").textContent = owner.isActive === false ? "Faollashtirish" : "Passiv qilish";
    $("archive-market-business").textContent = market.isActive === false ? "Arxivdan tiklash" : "Arxivlash";
    $("market-business-name").value = market.name || "";
    $("market-business-address").value = market.address || "";
    $("market-business-phone").value = market.phoneNumber || "";
    $("market-business-form").hidden = true;
    $("market-owner-name").value = owner.ownerFullName || "";
    $("market-owner-phone").value = owner.ownerPhoneNumber || "";
    $("market-owner-amount").value = owner.subscriptionAmount ?? 0;
    $("market-owner-paid-at").value = toLocalDateTime(owner.paymentPaidAt);
    $("market-owner-months").value = owner.subscriptionMonths || 1;
    $("market-owner-ends-at").value = toDateInputValue(owner.subscriptionEndsAt);
    $("market-owner-form").hidden = true;
    $("new-market-login").value = owner.login || "";
    $("new-market-password").value = "";
    setMsg($("market-reset-message"), "");
    updateMarketStats();
  } catch (error) {
    details.innerHTML = `<p class="empty" style="margin-top:0">${esc(error.message)}</p>`;
  }
  // "Ko'rish" bosilganda — ma'lumot ALOHIDA SAHIFADA ochiladi
  setView("market-detail");
}

// ---------- Qidiruv ----------
$("restaurant-search").addEventListener("input", event => {
  currentFilter = event.target.value;
  restaurantPaging.page = 1;
  renderRestaurantRows();
});

$("market-search").addEventListener("input", event => {
  currentMarketFilter = event.target.value;
  marketPaging.page = 1;
  renderMarketRows();
});

// ---------- Dashboardni ochish ----------
function showDashboard() {
  $("super-auth").hidden = true;
  $("super-dashboard").hidden = false;
  setView("restaurants");
  loadRestaurants();
}

// ---------- Boshlash: tokenni tiklash ----------
const savedToken = restoreToken();
if (savedToken) {
  superAdminToken = savedToken;
  showDashboard();
}

// ---------- PUT so'rovi (Super Admin huquqlari bilan) ----------
async function putJson(url, body) {
  const response = await fetch(`${API_BASE}${url}`, {
    method: "PUT",
    headers: tokenHeaders({ "Content-Type": "application/json", "X-Super-Admin-Token": superAdminToken }),
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error((data && data.error) || "So‘rov bajarilmadi (" + response.status + ").");
  }
  return data;
}

async function deleteJson(url) {
  const response = await fetch(`${API_BASE}${url}`, {
    method: "DELETE",
    headers: tokenHeaders({ "X-Super-Admin-Token": superAdminToken }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error((data && data.error) || "So‘rov bajarilmadi (" + response.status + ").");
  }
}

function bindBusinessEditor(formId, nameId, addressId, phoneId, messageId, getBusiness, renderRows) {
  const form = $(formId);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const business = getBusiness();
    if (!business) return;

    const message = $(messageId);
    setMsg(message, "Saqlanmoqda...");
    try {
      const updated = await putJson(`/api/super-admin/businesses/${business.id}`, {
        name: $(nameId).value.trim(),
        address: $(addressId).value.trim() || null,
        phoneNumber: $(phoneId).value.trim() || null,
      });
      Object.assign(business, updated);
      $(business.id === selectedRestaurantId ? "selected-restaurant" : "selected-market").textContent = business.name;
      form.hidden = true;
      renderRows();
      setMsg(message, "Biznes ma’lumotlari saqlandi.", "ok");
      flash("Biznes ma’lumotlari yangilandi.");
    } catch (error) {
      setMsg(message, error.message, "err");
    }
  });
}

function bindOwnerEditor(formId, fields, messageId, getBusiness, refreshSelection) {
  const form = $(formId);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const business = getBusiness();
    if (!business) return;

    const message = $(messageId);
    const subscriptionError = validateSubscriptionEnd(
      $(fields.paidAt).value,
      $(fields.months).value
    );
    if (subscriptionError) {
      setMsg(message, subscriptionError, "err");
      return;
    }
    setMsg(message, "Saqlanmoqda...");
    try {
      const owner = await putJson(`/api/super-admin/businesses/${business.id}/owner`, {
        ownerFullName: $(fields.name).value.trim(),
        ownerPhoneNumber: $(fields.phone).value.trim() || null,
        subscriptionAmount: Number($(fields.amount).value),
        paymentPaidAt: new Date($(fields.paidAt).value).toISOString(),
        subscriptionMonths: Number($(fields.months).value),
      });
      business._owner = owner;
      form.hidden = true;
      setMsg(message, "Ega va obuna ma’lumotlari saqlandi.", "ok");
      flash("Ega ma’lumotlari yangilandi.");
      await refreshSelection(business);
    } catch (error) {
      setMsg(message, error.message, "err");
    }
  });
}

async function refreshRestaurantSelection(business) {
  renderRestaurantRows();
  const row = document.querySelector(`#restaurant-list tr[data-business="${business.id}"]`);
  if (row) await selectRestaurant(business, row);
}

async function refreshMarketSelection(business) {
  renderMarketRows();
  const row = document.querySelector(`#market-list tr[data-business="${business.id}"]`);
  if (row) await selectMarket(business, row);
}

async function toggleBusinessArchive(business, button, renderRows, refreshSelection) {
  if (!business) return;
  const archive = business.isActive !== false;
  const action = archive ? "arxivlash" : "arxivdan tiklash";
  if (!confirm(`"${business.name}" biznesini ${action}ni tasdiqlaysizmi?`)) return;

  try {
    if (archive)
      await deleteJson(`/api/super-admin/businesses/${business.id}`);
    else
      await putJson(`/api/super-admin/businesses/${business.id}/restore`, {});
    business.isActive = !archive;
    button.textContent = business.isActive ? "Arxivlash" : "Arxivdan tiklash";
    renderRows();
    if (selectedRestaurant === business) {
      updateSuperStats();
      await refreshSelection(business);
    }
    if (selectedMarket === business) {
      updateMarketStats();
      await refreshSelection(business);
    }
    flash(archive ? "Biznes arxivlandi. Ma’lumotlar saqlandi." : "Biznes arxivdan tiklandi.");
  } catch (error) {
    flash(error.message, true);
  }
}

$("edit-restaurant-business").addEventListener("click", () => {
  $("restaurant-business-form").hidden = false;
  $("restaurant-business-name").focus();
});
$("cancel-restaurant-business-edit").addEventListener("click", () => {
  $("restaurant-business-form").hidden = true;
  setMsg($("restaurant-business-message"), "");
});
bindBusinessEditor("restaurant-business-form", "restaurant-business-name", "restaurant-business-address",
  "restaurant-business-phone", "restaurant-business-message", () => selectedRestaurant, renderRestaurantRows);
$("edit-restaurant-owner").addEventListener("click", () => {
  $("restaurant-owner-form").hidden = false;
  $("restaurant-owner-name").focus();
});
$("cancel-restaurant-owner-edit").addEventListener("click", () => {
  $("restaurant-owner-form").hidden = true;
  setMsg($("restaurant-owner-message"), "");
});
bindOwnerEditor("restaurant-owner-form", {
  name: "restaurant-owner-name", phone: "restaurant-owner-phone", amount: "restaurant-owner-amount",
  paidAt: "restaurant-owner-paid-at", months: "restaurant-owner-months",
}, "restaurant-owner-message", () => selectedRestaurant, refreshRestaurantSelection);
$("archive-restaurant-business").addEventListener("click", () =>
  toggleBusinessArchive(selectedRestaurant, $("archive-restaurant-business"), renderRestaurantRows, refreshRestaurantSelection));

$("edit-market-business").addEventListener("click", () => {
  $("market-business-form").hidden = false;
  $("market-business-name").focus();
});
$("cancel-market-business-edit").addEventListener("click", () => {
  $("market-business-form").hidden = true;
  setMsg($("market-business-message"), "");
});
bindBusinessEditor("market-business-form", "market-business-name", "market-business-address",
  "market-business-phone", "market-business-message", () => selectedMarket, renderMarketRows);
$("edit-market-owner").addEventListener("click", () => {
  $("market-owner-form").hidden = false;
  $("market-owner-name").focus();
});
$("cancel-market-owner-edit").addEventListener("click", () => {
  $("market-owner-form").hidden = true;
  setMsg($("market-owner-message"), "");
});
bindOwnerEditor("market-owner-form", {
  name: "market-owner-name", phone: "market-owner-phone", amount: "market-owner-amount",
  paidAt: "market-owner-paid-at", months: "market-owner-months",
}, "market-owner-message", () => selectedMarket, refreshMarketSelection);
$("archive-market-business").addEventListener("click", () =>
  toggleBusinessArchive(selectedMarket, $("archive-market-business"), renderMarketRows, refreshMarketSelection));

// ---------- Passiv qilish / Faollashtirish ----------
$("toggle-owner-status").addEventListener("click", async () => {
  if (!selectedRestaurant || !selectedRestaurant._owner) return;
  const owner = selectedRestaurant._owner;
  const makeActive = owner.isActive === false;
  try {
    const updated = await putJson("/api/super-admin/owners/status", {
      businessId: Number(selectedRestaurant.id),
      isActive: makeActive,
    });
    selectedRestaurant._owner = updated;
    flash(makeActive ? "Restoran faollashtirildi." : "Restoran passiv qilindi.");
    renderRestaurantRows();
    updateSuperStats();
    const selectedRow = document.querySelector("#restaurant-list .row-selected");
    if (selectedRow) selectRestaurant(selectedRestaurant, selectedRow);
  } catch (error) {
    flash(error.message, true);
  }
});

// ---------- Login/parolni tiklash (restoran qayta yaratmasdan) ----------
$("show-reset-form").addEventListener("click", () => {
  const form = $("reset-credentials-form");
  form.hidden = !form.hidden;
  if (!form.hidden) $("new-owner-login").focus();
});

$("cancel-reset-form").addEventListener("click", () => {
  $("reset-credentials-form").hidden = true;
  setMsg($("reset-credentials-message"), "");
});

$("reset-credentials-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!selectedRestaurant) return;
  const message = $("reset-credentials-message");
  const newLogin = $("new-owner-login").value.trim();
  const newPassword = $("new-owner-password").value;
  if (!newLogin && !newPassword) {
    setMsg(message, "Yangi login yoki parol kiritilishi kerak.", "err");
    return;
  }
  setMsg(message, "Saqlanmoqda...");
  try {
    const updated = await putJson("/api/super-admin/owners/credentials", {
      businessId: Number(selectedRestaurant.id),
      newLogin: newLogin || null,
      newPassword: newPassword || null,
    });
    selectedRestaurant._owner = updated;
    $("new-owner-password").value = "";
    setMsg(message, "Saqlandi. Endi egaga yangi login/parolni bering.", "ok");
    flash("Login/parol tiklandi.");
    renderRestaurantRows();
    updateSuperStats();
    const selectedRow = document.querySelector("#restaurant-list .row-selected");
    if (selectedRow) selectRestaurant(selectedRestaurant, selectedRow);
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});
// ---------- Passiv qilish / Faollashtirish (supermarket) ----------
$("market-toggle-status").addEventListener("click", async () => {
  if (!selectedMarket || !selectedMarket._owner) return;
  const owner = selectedMarket._owner;
  const makeActive = owner.isActive === false;
  try {
    const updated = await putJson("/api/super-admin/owners/status", {
      businessId: Number(selectedMarket.id),
      isActive: makeActive,
    });
    selectedMarket._owner = updated;
    flash(makeActive ? "Supermarket faollashtirildi." : "Supermarket passiv qilindi.");
    renderMarketRows();
    updateMarketStats();
    const selectedRow = document.querySelector("#market-list .row-selected");
    if (selectedRow) selectMarket(selectedMarket, selectedRow);
  } catch (error) {
    flash(error.message, true);
  }
});

// ======================= Ovozli buyruqlar (Super Admin) =======================
function normalizeVoiceText(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    // Ovoz tanib olish (SpeechRecognition) o'zbekcha so'zlarni ko'pincha
    // ʻ (U+02BB), ʼ (U+02BC) yoki ' ' (U+2018/2019) belgilari bilan qaytaradi
    // ("roʻyxatini", "oʻchir"). Ular qoidalarga mos kelmasligi uchun hamma
    // apostrof-navbatlarini olib tashlaymiz.
    .replace(/["'\u02BB\u02BC\u2018\u2019\u2032]/g, "")
    .replace(/[.,!?]+$/g, "")
    .replace(/\brestoranlar\b/g, "restoran")
    .replace(/\bpechlar\b/g, "restoran")
    .replace(/\bpech\b/g, "restoran")
    .replace(/\bmagazin\b/g, "supermarket")
    .replace(/\bmarket\b/g, "supermarket")
    // Ovoz (mikrofon) orqali kirgan keng tarqalgan imlo xatolari — Jarvis buyruqlari ularni ham taniydi:) Restoranlar/royxat turlari
    .replace(/\brestornlarni\b/g, "restoran")
    .replace(/\brestornlari\b/g, "restoran")
    .replace(/\brestornlar\b/g, "restoran")
    .replace(/\brestarnlar\b/g, "restoran")
    .replace(/\brestranlar\b/g, "restoran")
    .replace(/\brestornni\b/g, "restoran")
    .replace(/\brestorni\b/g, "restoran")
    .replace(/\brestarnni\b/g, "restoran")
    .replace(/\brestarni\b/g, "restoran")
    .replace(/\brestarn\b/g, "restoran")
    // "restorani" / "restoranni" — e'tiborsiz qolgan shakllar
    .replace(/\brestoranini\b/g, "restoran")
    .replace(/\brestoranlarni\b/g, "restoran")
    .replace(/\brestoranni\b/g, "restoran")
    .replace(/\brestorani\b/g, "restoran")
    // "ro'yxat"ning ovoz orqali buzilgan shakllari (suffikslar bilan ham: royxati, ruyxatini, ...)
    .replace(/\b(?:r[uo]yxat|ryyxat|rxxat|ro[uy]hat)[a-z]*\b/g, "ro'yxat");
}

function findRestaurantByVoice(text) {
  const clean = normalizeVoiceText(text);
  const idMatch = clean.match(/restoran\s*(\d+)/i);
  if (idMatch) {
    const id = Number(idMatch[1]);
    const found = restaurantsCache.find(r => Number(r.id) === id);
    if (found) return found;
  }

  const phrase = clean.replace(/^(restoran|supermarket)\s+/, "").trim();
  if (!phrase) return restaurantsCache[0] || null;

  // Ovozda "baxor" ko'pincha "bahor" (yoki aksincha) deb eshitiladi —
  // h/x almashtirilgan variantlarni ham sinab ko'ramiz.
  const variants = [...new Set([phrase, phrase.replace(/x/g, "h"), phrase.replace(/h/g, "x")])];
  const matches = (name) => variants.some(v => name.includes(v) || v.includes(name));

  const byName = restaurantsCache
    .filter(r => typeof r.name === "string")
    .sort((a, b) => b.name.length - a.name.length)
    .find(r => matches(r.name.toLowerCase()));
  if (byName) return byName;

  const byText = restaurantsCache.find(r => matches([r.name, r.address, r.phoneNumber].join(" ").toLowerCase()));
  return byText || null;
}

function findMarketByVoice(text) {
  const clean = normalizeVoiceText(text);
  const idMatch = clean.match(/supermarket\s*(\d+)/i);
  if (idMatch) {
    const id = Number(idMatch[1]);
    const found = marketsCache.find(m => Number(m.id) === id);
    if (found) return found;
  }

  const phrase = clean.replace(/^supermarket\s+/, "").trim();
  if (!phrase) return marketsCache[0] || null;

  const variants = [...new Set([phrase, phrase.replace(/x/g, "h"), phrase.replace(/h/g, "x")])];
  const matches = (name) => variants.some(v => name.includes(v) || v.includes(name));

  const byName = marketsCache
    .filter(m => typeof m.name === "string")
    .sort((a, b) => b.name.length - a.name.length)
    .find(m => matches(m.name.toLowerCase()));
  if (byName) return byName;

  return marketsCache.find(m => matches([m.name, m.address, m.phoneNumber].join(" ").toLowerCase())) || null;
}

async function performVoiceCommand(rawText) {
  const text = normalizeVoiceText(rawText);
  if (!text) return false;

  // 0) SAVOL himoyasi: savol so'zlari ishtirok etgan gap buyruq EMAS —
  //    AI javob beradi ("restoran haqida gapir", "qancha to'lov qildi").
  if (/(haqida|qancha|nechta|qanday|nima|kim\b|qayer|nega|qachon|ma'lumot|malumot|ayt\b|gapir|tushuntir|\?)/.test(text))
    return false;

  // 1) YARATISH buyruqlari — ro'yxat ochishdan OLDIN tekshiriladi.
  if (/(restoran|pech)/.test(text) && /(qo'sh|qosh|yarat|yangi|create|add)/.test(text)) {
    setView("create");
    aiSpeak("Restoran yaratish formasi ochildi.");
    return true;
  }
  if (/(supermarket|market|magazin)/.test(text) && /(qo'sh|qosh|yarat|yangi|create|add)/.test(text)) {
    setView("market-create");
    aiSpeak("Supermarket yaratish formasi ochildi.");
    return true;
  }

  // 2) ANIQ TANLASH — restoran/supermarket nomi yoki raqami aytilgan bo'lsa
  //    ("restoran baxorni och", "baxor", "restoran 2") aynan o'shani tanlaymiz.
  //    Bu UMUMIY "ro'yxat och" dan oldin turadi, aks holda nom yo'qoladi va
  //    har safar birinchi qator ochilib qolardi.
  const hasActionVerb = /(faollashtir|passiv|o'chir|yop\b|tugat|orqaga|qo'sh|qosh|yarat|yangi)/.test(text);
  if (!hasActionVerb && !/^\d+$/.test(text)) {
    const mentionsBusiness = /(restoran|supermarket|market|magazin|pech)/.test(text);
    const wordCount = text.split(" ").filter(Boolean).length;
    const shortText = wordCount <= 3;
    if (mentionsBusiness || shortText) {
      if (!restaurantsCache.length && (mentionsBusiness || getCurrentView() === "restaurants")) {
        try { await loadRestaurants(); } catch { /* kesh bo'sh qoladi */ }
      }
      if (!marketsCache.length && (/(supermarket|market|magazin)/.test(text) || getCurrentView() === "markets")) {
        try { await loadMarkets(); } catch { /* kesh bo'sh qoladi */ }
      }
      const restaurant = findRestaurantByVoice(text);
      const market = findMarketByVoice(text);
      const target = restaurant || market;
      if (target) {
        if (market && !restaurant) {
          setView("markets");
          const row = document.querySelector(`#market-list tr[data-business="${market.id}"]`);
          if (row) selectMarket(market, row);
          aiSpeak(`${market.name} supermarketi tanlandi.`);
        } else {
          setView("restaurants");
          const row = document.querySelector(`#restaurant-list tr[data-business="${restaurant.id}"]`);
          if (row) selectRestaurant(restaurant, row);
          aiSpeak(`${restaurant.name} restorani tanlandi.`);
        }
        return true;
      }
    }
  }

  // 3) UMUMIY RO'YXAT OCHISH — faqat aniq nom/raqam aytilmagan bo'lsa.
  //    "ochib", "oching" kabi qo'shimchalar ham tan olinadi (och[a-z]*).
  const openWords = /\b(?:och[a-z]*|korsat[a-z]*|ko'rsat[a-z]*|show|ro'yxat[a-z]*|royxat[a-z]*)\b/;
  if (/(restoran|pech)/.test(text) && openWords.test(text)) {
    setView("restaurants");
    if (!restaurantsCache.length) await loadRestaurants();
    // Gapda aniq restoran nomi aytilgan bo'lsa ("restoran bahorni och") —
    // umumiy ro'yxat o'rniga o'sha restoran tanlanadi.
    const specific = findRestaurantByVoice(text);
    if (specific) {
      const srow = document.querySelector(`#restaurant-list tr[data-business="${specific.id}"]`);
      if (srow) selectRestaurant(specific, srow);
      aiSpeak(`${specific.name} restorani tanlandi.`);
      return true;
    }
    const first = restaurantsCache[0];
    if (first) {
      const row = document.querySelector(`#restaurant-list tr[data-business="${first.id}"]`);
      if (row) selectRestaurant(first, row);
    }
    aiSpeak("Restoranlar ro‘yxati ochildi.");
    return true;
  }

  if (/(supermarket|market|magazin)/.test(text) && openWords.test(text)) {
    setView("markets");
    if (!marketsCache.length) await loadMarkets();
    const specific = findMarketByVoice(text);
    if (specific) {
      const srow = document.querySelector(`#market-list tr[data-business="${specific.id}"]`);
      if (srow) selectMarket(specific, srow);
      aiSpeak(`${specific.name} supermarketi tanlandi.`);
      return true;
    }
    const first = marketsCache[0];
    if (first) {
      const row = document.querySelector(`#market-list tr[data-business="${first.id}"]`);
      if (row) selectMarket(first, row);
    }
    aiSpeak("Supermarketlar ro‘yxati ochildi.");
    return true;
  }

  if (/(restoran|supermarket|pech|magazin).*(faollashtir|yoq|aktivlashtir|enable|activate)/.test(text)) {
    if (!selectedRestaurant && restaurantsCache.length) {
      const restaurant = findRestaurantByVoice(text) || restaurantsCache[0];
      if (restaurant) {
        const row = document.querySelector(`#restaurant-list tr[data-business="${restaurant.id}"]`);
        if (row) selectRestaurant(restaurant, row);
      }
    }
    if (!selectedRestaurant) {
      aiSpeak("Faollashtirish uchun avval restoran tanlang.");
      return true;
    }
    const owner = selectedRestaurant._owner;
    if (!owner) {
      aiSpeak("Tanlangan restoran ma’lumotlari yuklanmagan. Qayta urinib ko‘ring.");
      return true;
    }
    if (owner.isActive === false) {
      const selectedRow = document.querySelector("#restaurant-list .row-selected");
      const updated = await putJson("/api/super-admin/owners/status", {
        businessId: Number(selectedRestaurant.id),
        isActive: true,
      });
      selectedRestaurant._owner = updated;
      renderRestaurantRows();
      updateSuperStats();
      if (selectedRow) selectRestaurant(selectedRestaurant, selectedRow);
      aiSpeak(`${selectedRestaurant.name} restorani faollashtirdim.`);
      return true;
    }
    aiSpeak(`${selectedRestaurant.name} restorani allaqachon faol.`);
    return true;
  }

  if (/(restoran|supermarket|pech|magazin).*(passiv|o'chir|yop|deactivate|disable)/.test(text)) {
    if (!selectedRestaurant && restaurantsCache.length) {
      const restaurant = findRestaurantByVoice(text) || restaurantsCache[0];
      if (restaurant) {
        const row = document.querySelector(`#restaurant-list tr[data-business="${restaurant.id}"]`);
        if (row) selectRestaurant(restaurant, row);
      }
    }
    if (!selectedRestaurant) {
      aiSpeak("Passiv qilish uchun avval restoran tanlang.");
      return true;
    }
    const owner = selectedRestaurant._owner;
    if (!owner) {
      aiSpeak("Tanlangan restoran ma’lumotlari yuklanmagan.");
      return true;
    }
    if (owner.isActive !== false) {
      const selectedRow = document.querySelector("#restaurant-list .row-selected");
      const updated = await putJson("/api/super-admin/owners/status", {
        businessId: Number(selectedRestaurant.id),
        isActive: false,
      });
      selectedRestaurant._owner = updated;
      renderRestaurantRows();
      updateSuperStats();
      if (selectedRow) selectRestaurant(selectedRestaurant, selectedRow);
      aiSpeak(`${selectedRestaurant.name} restorani passiv qildim.`);
      return true;
    }
    aiSpeak(`${selectedRestaurant.name} restorani allaqachon passiv.`);
    return true;
  }

  if (/(qaysi|nimani|what).*(restoran|pech|supermarket)|((restoran|supermarket).*\?)/.test(text)) {
    const restaurant = selectedRestaurant || restaurantsCache[0];
    const market = selectedMarket || marketsCache[0];
    if (restaurant) {
      aiSpeak(`Tanlangan restoran: ${restaurant.name}.`);
      return true;
    }
    if (market) {
      aiSpeak(`Tanlangan supermarket: ${market.name}.`);
      return true;
    }
    aiSpeak("Hozir hech bir restoran tanlanmagan.");
    return true;
  }

  if (/\byordam\b|help|nima qila olasan|buyruq/.test(text)) {
    aiSpeak("Buyruqlar: restoranlar ro‘yxati, restoran qo‘sh, supermarketlar ro‘yxati, supermarket qo‘sh, tanlangan restoranni faollashtirish yoki passiv qilish, buni tugat, orqaga qaytish.");
    return true;
  }

  // "AI, buni tugat / yop / orqaga qayt" — asosiy ro'yxatga qaytish
  if (/(tugat|yop\b|orqaga)/.test(text)) {
    setView("restaurants");
    aiSpeak("Asosiy ro‘yxatga qaytdim. Buyruq bering.");
    return true;
  }

  // "AI, yordamchini och" — AI chat bo'limini ochish
  if (/yordamchi/.test(text) && /(och|ko'rsat|korsat|show)/.test(text)) {
    setView("ai");
    aiSpeak("AI yordamchi ochildi.");
    return true;
  }

  if (/^\d+$/.test(text)) {
    const idx = parseInt(text, 10) - 1;
    const view = getCurrentView();
    if (view === "restaurants" && restaurantsCache.length && idx >= 0 && idx < restaurantsCache.length) {
      const r = restaurantsCache[idx];
      const row = document.querySelector(`#restaurant-list tr[data-business="${r.id}"]`);
      if (row) selectRestaurant(r, row);
      aiSpeak(`${r.name} restorani tanlandi.`);
      return true;
    }
    if (view === "markets" && marketsCache.length && idx >= 0 && idx < marketsCache.length) {
      const m = marketsCache[idx];
      const row = document.querySelector(`#market-list tr[data-business="${m.id}"]`);
      if (row) selectMarket(m, row);
      aiSpeak(`${m.name} supermarketi tanlandi.`);
      return true;
    }
    aiSpeak("Bunday raqamda element topilmadi.");
    return true;
  }

  if (text.length >= 2) {
    const view = getCurrentView();
    if (view === "restaurants") {
      const r = findRestaurantByVoice(text);
      if (r) {
        await loadRestaurants();
        const row = document.querySelector(`#restaurant-list tr[data-business="${r.id}"]`);
        if (row) selectRestaurant(r, row);
        aiSpeak(`${r.name} restorani tanlandi.`);
        return true;
      }
    }
    if (view === "markets") {
      const m = findMarketByVoice(text);
      if (m) {
        await loadMarkets();
        const row = document.querySelector(`#market-list tr[data-business="${m.id}"]`);
        if (row) selectMarket(m, row);
        aiSpeak(`${m.name} supermarketi tanlandi.`);
        return true;
      }
    }
  }

  return false;
}

// ======================= Ovozli AI yordamchi =======================
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const canMic = typeof SpeechRec !== "undefined";
const canSpeak = typeof window.speechSynthesis !== "undefined";
const aiMsgEl = $("sa-ai-message");

let aiRecognition = null;
let aiListening = false;
// Mikrofon tan olish tili (uz-UZ / ru-RU) — sahifa yangilanganda saqlanadi
let aiRecLang = localStorage.getItem("vk_ai_rec_lang") || "uz-UZ";
let aiNoSpeechRetried = false;
const aiLangBtn = $("sa-ai-lang");
function aiLangLabel() { return aiRecLang.toLowerCase().startsWith("ru") ? "ru" : "uz"; }
if (aiLangBtn) {
  aiLangBtn.textContent = aiLangLabel();
  aiLangBtn.addEventListener("click", () => {
    aiRecLang = aiLangLabel() === "uz" ? "ru-RU" : "uz-UZ";
    localStorage.setItem("vk_ai_rec_lang", aiRecLang);
    aiLangBtn.textContent = aiLangLabel();
    if (aiMsgEl) setMsg(aiMsgEl, "Mikrofon tili: " + (aiLangLabel() === "uz" ? "o‘zbekcha (uz)" : "ruscha (ru)"), "");
    // Jarvis doimiy eshitish yoqil bo'lsa — yangi til bilan qayta ishga tushiramiz
    if (aiAlwaysListen && aiRecognition) { try { aiRecognition.stop(); } catch { /* onend qayta ishga tushiradi */ } }
  });
}

// ======================= Jarvis doimiy eshitish rejimi =======================
// Jarvis switch yoqilganda mikrofon doim ochiq turadi. Foydalanuvchi 🎤 bosmasdan
// "AI, ..." yoki "Jarvis, ..." deb gapirsa — buyruq darhol bajariladi.
// Vaqf so'zisiz gaplar e'tiborga olinmaydi. Jarvis o'zi gapirayotganda mikrofon
// to'xtatiladi (o'z ovozini eshitib qolmasligi uchun).
let aiAlwaysListen = false; // Jarvis switch yoqilganmi (doimiy eshitish)
let aiSpeakingNow = false;  // Jarvis hozir ovoz chiqaryaptimi
let aiAlwaysErrors = 0;     // ketma-ket xatolar (cheksiz loop bo'lmasligi uchun)
let aiLastHeardCmd = "";    // so'nggi bajarilgan buyruq (takrorlanishni oldini olish)
let aiLastHeardAt = 0;      // so'nggi buyruq vaqti

// Mikrofonga ruxsatni aniq so'raymiz (SpeechRecognition ishga tushishi uchun
// brauzer aynan foydalanuvchi ish-harakatidan so'ng ruxsat olishi kerak).
// true — ruxsat bor; string — xato xabari.
async function requestMicPermission() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    return true;
  } catch (err) {
    const name = err && err.name ? String(err.name) : "";
    if (/NotAllowed|Permission|denied|security/i.test(name))
      return "Mikrofonga ruxsat berilmagan. Brauzer manzil qatoridagi qulf belgisini bosib → 'Mikrofon' → 'Ruxsat' ni tanlang, keyin Ctrl+F5 bilan sahifani yangilang.";
    if (/NotFound|Devices?|source/i.test(name))
      return "Mikrofon qurilmasi topilmadi. Mikrofon ulanganini va Windows Sozlamalar → Tizim → Ovoz → Kirish bo‘limida standart qilib tanlanganini tekshiring.";
    if (/NotReadable|in.use/i.test(name))
      return "Mikrofon boshqa dasturda ishlatilyapti (masalan Zoom). Uni yoping va qayta urinib ko‘ring.";
    return "Mikrofonga ulanishda xatolik: " + (name || "noma'lum") + ". Qayta urinib ko‘ring.";
  }
}

function updateJarvisUi() {
  const wrap = document.getElementById("jarvis-wrap");
  if (!wrap) return;
  const small = wrap.querySelector(".jarvis-toggle__label small");
  if (small) small.textContent = aiAlwaysListen ? (aiListening ? "eshityapti 🔴" : "ulanmoqda...") : "AI buyruqlar";
  wrap.classList.toggle("jarvis-toggle--listening", aiAlwaysListen && aiListening);
}

async function startAlwaysListen() {
  if (!canMic) {
    if (aiMsgEl) setMsg(aiMsgEl, "Bu brauzer mikrofonni qo‘llab-quvvatlamaydi. Chrome yoki Edge’dan foydalaning.", "err");
    return;
  }
  if (aiAlwaysListen) return;
  const perm = await requestMicPermission();
  if (perm !== true) {
    if (aiMsgEl) setMsg(aiMsgEl, "Jarvis eshita olmaydi: " + perm, "err");
    return;
  }
  aiAlwaysListen = true;
  updateJarvisUi();
  startAlwaysRecognition();
}

function stopAlwaysListen() {
  aiAlwaysListen = false;
  aiAlwaysErrors = 0;
  if (aiRecognition) { try { aiRecognition.onend = null; aiRecognition.stop(); } catch { /* ignore */ } }
  aiRecognition = null;
  aiListening = false;
  updateJarvisUi();
}

// DIQQAT: Chrome’da `continuous = true` rejimda final (yakuniy) natijalar
// ishonchli yetib kelmaydi — gaplar interim holatda qotib qoladi. Shuning uchun
// biz `continuous = false` dan foydalanamiz (gap tugagach final natija keladi va
// onend yuz beradi), keyin Jarvis o'zini qayta ishga tushiradi. Bu — ishonchli usul.
function startAlwaysRecognition() {
  if (!aiAlwaysListen || !canMic || aiListening) return;
  aiRecognition = new SpeechRec();
  aiRecognition.lang = aiRecLang;
  aiRecognition.continuous = false;     // qat'iy rejim — ishonchli eshitish
  aiRecognition.interimResults = true;  // jonli ko'rsatkich uchun
  aiRecognition.maxAlternatives = 1;

  aiRecognition.onstart = () => {
    aiListening = true;
    aiAlwaysErrors = 0;
    updateJarvisUi();
  };

  aiRecognition.onresult = event => {
    let finalText = "";
    let interimText = "";
    for (let i = 0; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interimText += r[0].transcript;
    }
    finalText = finalText.trim();

    // Jonli ko'rsatkich: brauzer nima eshitayotganini darhol ko'rsatamiz
    if (!finalText && interimText.trim() && !aiSpeakingNow) {
      if (aiMsgEl) setMsg(aiMsgEl, "🔴 Eshtyapti: “" + interimText.trim() + "”", "");
      return;
    }
    if (!finalText || aiSpeakingNow) return;

    // Bir xil buyruqning takrorlanmasligi (qisqa vaqt ichida ikki marta)
    const now = Date.now();
    if (finalText === aiLastHeardCmd && now - aiLastHeardAt < 4000) return;
    aiLastHeardCmd = finalText;
    aiLastHeardAt = now;

    handleAlwaysHeard(finalText);
  };

  aiRecognition.onerror = event => {
    const code = event && event.error ? String(event.error) : "";
    if (/language-not-supported/i.test(code) && aiLangLabel() !== "ru") {
      aiRecLang = "ru-RU";
      try { localStorage.setItem("vk_ai_rec_lang", aiRecLang); } catch { /* ignore */ }
      if (aiLangBtn) aiLangBtn.textContent = aiLangLabel();
      return; // onend qayta ishga tushiradi
    }
    if (/not-allowed|permission|denied|audio-capture|service-not-allowed/i.test(code)) {
      aiAlwaysErrors++;
      if (aiAlwaysErrors >= 2) {
        stopAlwaysListen();
        if (aiMsgEl) setMsg(aiMsgEl, "Doimiy eshitish to‘xtatildi: mikrofonga ruxsat yo‘q yoki mikrofon topilmadi. 🎤 tugmasi bilan bir martalik eshitish va matn yozish ishlaydi.", "err");
        return;
      }
    }
    // no-speech / network — jim o'tadi, onend qayta ishga tushiradi
  };

  aiRecognition.onend = () => {
    aiListening = false;
    updateJarvisUi();
    if (aiAlwaysListen && !aiSpeakingNow) {
      setTimeout(() => { if (aiAlwaysListen && !aiListening && !aiSpeakingNow) startAlwaysRecognition(); }, 250);
    }
  };

  try { aiRecognition.start(); }
  catch { setTimeout(() => { if (aiAlwaysListen && !aiListening && !aiSpeakingNow) startAlwaysRecognition(); }, 400); }
}

// Jarvis javoblari har qanday bo'limda ko'rinishi uchun suzuvchi xabar (toast).
// AI bo'limidan tashqarida buyruq bajarilsa, chat ko'rinmasligi mumkin —
// shu sababli tasdiq/xatolik ekranning pastki o'rtasida ham ko'rsatiladi.
let jarvisToastTimer = null;
function jarvisToast(text, isError) {
  if (typeof getCurrentView === "function" && getCurrentView() === "ai") return; // AI chatda allaqachon ko'rinadi
  let el = document.getElementById("jarvis-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "jarvis-toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.className = "jarvis-toast" + (isError ? " jarvis-toast--err" : "");
  clearTimeout(jarvisToastTimer);
  jarvisToastTimer = setTimeout(() => { el.style.display = "none"; }, 4500);
}

async function handleAlwaysHeard(text) {
  if (!jarvisShouldRun()) {
    if (aiMsgEl) setMsg(aiMsgEl, "Jarvis o‘chiq — pastki o‘ng burchakdagi ‘Jarvis’ tugmasini yoqing.", "");
    return;
  }






  // Bir vaqda bitta jarayon: AI band bo'lsa yangi eshitilgan gapni tashlab
  // yuboramiz — aks holda so'rovlar to'planib, panel "eshitmayapti" holatiga tushadi.
  if (jarvisBusy) {
    jarvisToast("Jarvis band — oldingi javob kelgach gapiring.", false);
    return;
  }
  try {
    aiAddMessage("user", text);
    const done = await performVoiceCommand(text);
    if (done) { aiAddMessage("bot", "✅ Buyruq bajarildi."); return; }
    // Lokal buyruq tanilmadi — AI'ga yuboramiz: buyruq bo'lsa bajaradi,
    // savol bo'lsa o'zi javob beradi (function calling). Ishlamasa — eski yo'l.
    jarvisBusy = true;
    try {
      if (await aiJarvisSmart(text)) return;
      await askBackend(text);
    } finally {
      jarvisBusy = false;
    }
  } catch (error) {
    const msg = "Jarvis xatosi: " + (error && error.message ? error.message : error);
    jarvisToast(msg, true);
    aiAddMessage("bot", msg);
  }
}

// Sahifa yuki vaqti Jarvisni AVTOMATIK ishga tushirmaymiz — brauzer mikrofonga
// ruxsat olmagan bo'lishi mumkin va foydalanuvchi o'zi yoqishni xohlaydi.
// Jarvis faqat pastki o'ng burchakdagi switch qo'lda yoqilganda boshlanadi.

// Chatda ko'rsatish uchun markdown belgilarni tozalash (qatorlar saqlanadi)
function mdDisplayClean(text) {
  return String(text || "")
    .replace(/```[a-zA-Z]*\n?/g, "")                // kod blok belgilari
    .replace(/`([^`]*)`/g, "$1")                    // inline kod
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")        // [havola](url) → matn
    .replace(/^#{1,6}\s*/gm, "")                    // sarlavha belgilari (#)
    .replace(/^\s*[-*•‣◦▪]{1,2}\s+/gm, "• ")        // ro'yxat belgisi (qalin '**' dan oldin!)
    .replace(/(\*\*\*|___)([^\*_]+?)\1/g, "$2")     // ***qalin kursiv***
    .replace(/(\*\*|__)([^\*_]+?)\1/g, "$2")        // **qalin**
    .replace(/(\*|_)([^\*_]+?)\1/g, "$2")           // *kursiv*
    .replace(/~~([^~]+)~~/g, "$1")                  // ~~o'chirilgan~~
    .trim();
}

// Vaqt matnini formatlash: 234 ms → "234 ms", 1500 ms → "1.5 s", 65000 ms → "1:05"
function fmtDuration(ms) {
  if (ms < 1000) return ms + " ms";
  if (ms < 60000) return (ms / 1000).toFixed(1).replace(/\.0$/, "") + " s";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return m + ":" + String(s).padStart(2, "0");
}

// Salvodagi sun'iy intellekt javobini chatga qo'shish.
// meta = { askMs, speakMs } — vaqt ko'rsatkichlari (faqat bot xabarlarida).
function aiAddMessage(who, text, meta) {
  const box = $("sa-ai-messages");
  if (!box) return;
  const div = document.createElement("div");
  div.className = "ai-msg " + (who === "user" ? "ai-msg--user" : "ai-msg--bot");
  const head = document.createElement("div");
  head.className = "ai-msg__head";
  const label = document.createElement("span");
  label.className = "ai-msg__label";
  label.textContent = who === "user" ? "Siz" : "AI";
  head.appendChild(label);
  if (meta) {
    const stats = document.createElement("span");
    stats.className = "ai-msg__stats";
    const parts = [];
    if (typeof meta.askMs === "number") parts.push("javob: " + fmtDuration(meta.askMs));
    if (typeof meta.speakMs === "number") parts.push("ovoz: " + fmtDuration(meta.speakMs));
    stats.textContent = parts.join(" · ");
    head.appendChild(stats);
  }
  const body = document.createElement("div");
  if (who === "user") body.textContent = text;
  else appendRichAiText(body, text);
  div.appendChild(head);
  div.appendChild(body);
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

// AI javobini boyitilgan ko'rinishda chizish: markdown jadval → HTML jadval,
// qolgan qatorlar → tozalangan matn.
function appendRichAiText(body, text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  let i = 0;
  const buf = [];
  const flush = () => {
    if (!buf.length) return;
    body.appendChild(document.createTextNode(buf.join("\n")));
    buf.length = 0;
  };
  while (i < lines.length) {
    if (isAiTableLine(lines[i])) {
      const rows = [];
      let j = i;
      while (j < lines.length && isAiTableLine(lines[j])) {
        if (!isAiTableSep(lines[j])) rows.push(lines[j]); // --- ajratgichni tashlab yuboramiz
        j++;
      }
      if (rows.length >= 2) {
        flush();
        body.appendChild(buildAiTable(rows));
        i = j;
        continue;
      }
    }
    buf.push(mdDisplayClean(lines[i]));
    i++;
  }
  flush();
}

function isAiTableLine(line) {
  return /^\s*\|.+\|/.test(String(line || ""));
}

function isAiTableSep(line) {
  const s = String(line || "");
  return /^\s*\|?[\s:|-]+\|?\s*$/.test(s) && s.includes("-");
}

function buildAiTable(rows) {
  const table = document.createElement("table");
  table.className = "ai-table";
  rows.forEach((row, idx) => {
    const tr = document.createElement("tr");
    const cells = row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
    cells.forEach(cell => {
      const el = document.createElement(idx === 0 ? "th" : "td");
      el.textContent = mdDisplayClean(cell).trim();
      tr.appendChild(el);
    });
    table.appendChild(tr);
  });
  return table;
}

// --- Ovoz tanlash: faqat ayol ovozlar (o'zbek va rus) ---
let aiVoice = null;
function pickFemaleVoice() {
  if (!window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const preferredNames = ["Madina", "Svetlana", "Zira", "Aynur", "Artemida", "Microsoft", "Google"];
  const allFemale = voices.filter(v => {
    const name = (v.name || "").toLowerCase();
    const lang = (v.lang || "").toLowerCase();
    return /(madina|svetlana|zira|aynur|female|woman|ayol)/i.test(name + " " + lang)
      || preferredNames.some(item => name.includes(item.toLowerCase()));
  });
  if (allFemale.length) return allFemale[0];
  return voices.find(v => /(uz|ru)/i.test(v.lang || "")) || voices[0] || null;
}

if (window.speechSynthesis) {
  aiVoice = pickFemaleVoice();
  window.speechSynthesis.onvoiceschanged = () => { aiVoice = pickFemaleVoice(); };
}

// Matnni ovozli o'qish uchun tozalash (markdown, emoji, kod, maxsus belgilarni olib tashlash → "imlo xatolari" yo'qoladi)
function speechClean(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\(https?:\/\/[^)\s]+\)/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_~]{1,}/g, " ")
    .replace(/^\s*[-•▪◦‣]\s*/gm, ". ")
    .replace(/^\s*(\d+)[.):]\s*/gm, ". ")
    .replace(/^[\s|:+\-]+$/gm, " ")
    .replace(/-{2,}/g, " ")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{2190}-\u{21FF}\u{2500}-\u{257F}\u{25A0}-\u{25FF}\u{2700}-\u{27BF}\u{1F680}]/gu, " ")
    .replace(/[│┃||]{1,}/g, " ")
    .replace(/[ \u00A0\u200B\u3000]+/g, " ")
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/\s*([;:])\s*/g, ". ")
    .replace(/\.{2,}/g, ".")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/([.,!?])([A-Za-z\u0400-\u04FF])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

// Uzoq javobni o'zbeka ovozga bo'laklash (har bir bo'lak ~180 belgi, gaplar kesishmasin)
function splitSpeechChunks(text, max) {
  const sentences = text.split(/(?<=[.!?…])\s+/);
  const chunks = [];
  let cur = "";
  for (const raw of sentences) {
    const piece = String(raw || "").trim();
    if (!piece) continue;
    if (cur && (cur + " " + piece).length > max) { chunks.push(cur); cur = piece; }
    else cur = cur ? cur + " " + piece : piece;
  }
  if (cur) chunks.push(cur);
  // Hali ham uzun bo'lak bo'lsa (juda uzun so'zlar) — kesib tashlaymiz
  const out = [];
  for (const chunk of chunks) {
    if (chunk.length <= max) { out.push(chunk); continue; }
    for (let i = 0; i < chunk.length; i += max) out.push(chunk.slice(i, i + max));
  }
  return out;
}

let aiAudioEl = null;      // yagona audio pleer
let aiSpeakAbort = null;   // joriy ovozni to'xtatish (yangi savol berilsa)

function playAudioBlob(blob, signal) {
  return new Promise((resolve, reject) => {
    if (!aiAudioEl) aiAudioEl = new Audio();
    const url = URL.createObjectURL(blob);
    const audio = aiAudioEl;
    let settled = false;
    let timer = null;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      audio.onended = null;
      audio.onerror = null;
      audio.onloadeddata = null;
      if (timer) { clearTimeout(timer); timer = null; }
    };
    const finish = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      signal.removeEventListener("abort", onAbort);
      if (err) reject(err); else resolve();
    };
    const onAbort = () => {
      try { audio.pause(); } catch { /* ignore */ }
      finish(new DOMException("aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error("audio playback"));
    // Har yangi bo'lakdan oldin eski listenerlarni tozalab, yangi url o'rnatamiz.
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    audio.src = url;
    audio.load();
    const start = () => {
      try { audio.currentTime = 0; } catch { /* ignore */ }
      const p = audio.play();
      if (p && typeof p.then === "function") {
        p.catch(err => finish(err));
      }
      timer = setTimeout(() => finish(), 30000);
    };
    if (audio.readyState >= 2) start();
    else audio.onloadeddata = start;
  });
}

function selectedAiVoice(text) {
  const hasCyr = /[А-Яа-яЁё]/.test(String(text || ""));
  return "&voice=" + encodeURIComponent(hasCyr ? "ru-RU-SvetlanaNeural" : "uz-UZ-MadinaNeural");
}

// Javobni o'qish: birinchi navbatda Edge TTS (backend proxy) — haqiqiy o'zbekcha
// nervli ovoz (uz-UZ-MadinaNeural); ishlamasa brauzerning speechSynthesis ovozi zaxira sifatida.
async function aiSpeak(text) {
  // Vizual tasdiq: AI bo'limidan boshqa bo'limda bo'lsa ham ko'rinadi
  try { jarvisToast(String(text || "").trim()); } catch { /* ignore */ }
  const toggle = $("ai-voice-toggle");
  if (toggle && !toggle.checked) return;
  if (aiSpeakAbort) aiSpeakAbort.abort(); // oldingi ovozni to'xtatamiz
  const control = new AbortController();
  aiSpeakAbort = control;

  const clean = speechClean(text);
  if (!clean) return;
  // Jarvis o'z ovozini eshitib qolmasligi uchun — gapirayotganda mikrofonni to'xtatamiz
  aiSpeakingNow = true;
  if (aiAlwaysListen && aiRecognition) {
    try { aiRecognition.onend = null; aiRecognition.stop(); } catch { /* ignore */ }
    aiListening = false;
    updateJarvisUi();
  }
  if (canSpeak) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
  if (aiAudioEl) { try { aiAudioEl.pause(); } catch { /* ignore */ } }

  const chunks = splitSpeechChunks(clean, 800);
  const fetchChunk = async chunk => {
    const doFetch = () =>
    fetch("/Query/SpeakSuper/speak-super?text=" + encodeURIComponent(chunk) + selectedAiVoice(chunk), {
        headers: superAdminToken
          ? tokenHeaders({ "X-Super-Admin-Token": superAdminToken })
          : {},
        signal: control.signal,
      }).then(res => {
        if (!res.ok) throw new Error("tts-status-" + res.status);
        return res.blob();
      });
    try {
      return await doFetch();
    } catch (err) {
      if (control.signal.aborted) throw err;
      // Server/Bing vaqtincha ishlamasa — bir marta qayta urinamiz
      return await doFetch();
    }
  };
  try {
    // Birinchi bo'lakni yuklaymiz; keyingisini hozirgi ovoz chalinayotgan
    // paytda oldindan yuklaymiz — bo'laklar orasida pauza qolmaydi.
    let nextPromise = fetchChunk(chunks[0]);
    for (let i = 0; i < chunks.length; i++) {
      if (control.signal.aborted) return;
      const blob = await nextPromise;
      nextPromise = i + 1 < chunks.length ? fetchChunk(chunks[i + 1]) : null;
      if (control.signal.aborted) return;
      await playAudioBlob(blob, control.signal);
    }
  } catch (error) {
    if (error && error.name === "AbortError") return;
    console.warn("AI ovoz yordamchi xatosi:", error);
    if (aiMsgEl) setMsg(aiMsgEl, "Ovoz xizmati javob bera olmadi. Qayta urinib ko'ring.", "err");
    // Zaxira: brauzer ovozi (eng oddiy speechSynthesis). Edge TTS ishlamasa,
    // foydalanuvchi hech bo'lmaganda brauzer ovozida eshitsin — ovoz sifati
    // pastroq, lekin yaxshiroq hech narsa yo'q.
    if (canSpeak) {
      try {
        if (aiAudioEl) { try { aiAudioEl.pause(); } catch { /* ignore */ } }
        const utter = new SpeechSynthesisUtterance(clean || "Javob topilmadi.");
        utter.lang = "uz-UZ";
        if (aiVoice) utter.voice = aiVoice;
        else {
          // Avval ayol/ru/uz ovozini topamiz — sifat yaxshiroq bo'ladi.
          const voices = window.speechSynthesis.getVoices() || [];
          utter.voice = voices.find(v => /(uz|ru)/i.test(v.lang || "")) || null;
        }
        utter.rate = 0.95;
        utter.pitch = 1;
        window.speechSynthesis.speak(utter);
      } catch { /* ignore */ }
    }
  } finally {
    // Ovoz tugadi — doimiy eshitishni qayta yoqamiz
    aiSpeakingNow = false;
    if (aiAlwaysListen) setTimeout(() => { if (aiAlwaysListen && !aiListening && !aiSpeakingNow) startAlwaysRecognition(); }, 400);
  }
}

// Savolni backendga yuborish va javobni ko'rsatish
async function aiAsk(question) {
  const q = String(question || "").trim();
  const input = $("sa-ai-input");
  if (input) input.value = "";
  if (!q) {
    if (aiMsgEl) setMsg(aiMsgEl, "Avval savolingizni yozing yoki mikrofonda gapiring.", "err");
    return;
  }
  aiAddMessage("user", q);

  // JARVIS rejimi (ERKIN): switch yoqilgan bo'lsa — "AI"/"Jarvis" so'zi shart emas.
  // 1) Tez lokal buyruqlar (regex) tekshiriladi; 2) taniolmasa — matn backend
  // AI'ga yuboriladi (function calling): buyruq bo'lsa bajariladi, savol
  // bo'lsa AI o'zi javob beradi.
  if (jarvisShouldRun()) {
    const handled = await performVoiceCommand(q);
    if (handled) {
      if (aiMsgEl) setMsg(aiMsgEl, "", "");
      aiAddMessage("bot", "✅ Buyruq bajarildi.");
      return;
    }
    if (!jarvisBusy && await aiJarvisSmart(q)) return;
  }

  await askBackend(q);
}

// Backend AI javobi (foydalanuvchi xabari chatga allaqon qo'shilgan bo'ladi).
// Jarvis doimiy eshitish rejimida ham shu funksiya ishlatiladi (user xabari takrorlanmaydi).
async function askBackend(q) {
  if (aiMsgEl) setMsg(aiMsgEl, "AI javob kutilmoqda...", "");
  const askStart = performance.now();
  try {
    // 20s timeout: AI sekin ishlaganda ham panel uzoq kutib qolmaydi.
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
    let res = null;
    try {
      const response = await fetch(`${API_BASE}/Query/AskSuperAdmin/ask-super`, {
        method: "POST",
        headers: tokenHeaders({ "Content-Type": "application/json", "X-Super-Admin-Token": superAdminToken }),
        body: JSON.stringify({ question: q }),
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (response.ok) res = await response.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
    const askMs = Math.round(performance.now() - askStart);
    if (aiMsgEl) setMsg(aiMsgEl, "", "");
    const answer = res && res.answer ? String(res.answer).trim() : "";
    if (answer) {
      // Chatga chiqarish va ovozlash — displayAiAnswer'da (Jarvis oqimi ham shuni ishlatadi).
      await displayAiAnswer(answer, askMs);
    } else {
      aiAddMessage("bot", "AI javob bermadi. Serverda AI xizmati (Gemini) sozlanmagan bo‘lishi mumkin.",
        { askMs });
    }
  } catch (error) {
    if (aiMsgEl) setMsg(aiMsgEl, "", "");
    const askMs = Math.round(performance.now() - askStart);
    aiAddMessage("bot", "Xatolik: " + error.message, { askMs });
  }
}

// ======================= Jarvis: AI buyruq tushunish (function calling) =======================
// Lokal regex buyruqlar taniolmagan matn backend AI'ga yuboriladi. Backend
// Gemini'ga panel amallari (tools) bilan yuboradi va javob qaytaradi:
//   { kind: "action", action: "navigate", view: "restaurants" }
//   { kind: "action", action: "activate_business", businessId: 3 }
//   { kind: "answer", answer: "Bugungi savdo ..." }
const JARVIS_VIEWS = ["restaurants", "markets", "create", "market-create", "system", "ai"];
// AI javobi 12s ichida kelmasa — so'rov bekor qilinadi va eski ask-super yo'liga
// qaytiladi: panel hech qachon uzoq "eshitmayapti" holatida qotib qolmaydi.
const JARVIS_SMART_TIMEOUT_MS = 12000;

// AI javobini chatga chiqarish va ovoz bilan o'qish (askBackend va Jarvis
// oqimlari uchun umumiy).
async function displayAiAnswer(answer, askMs) {
  const meta = { askMs, speakMs: null };
  aiAddMessage("bot", answer, meta);
  const lastBox = $("sa-ai-messages").lastElementChild;
  const lastStats = lastBox ? lastBox.querySelector(".ai-msg__stats") : null;
  const speakStart = performance.now();
  aiSpeak(answer).then(() => {
    const speakMs = Math.round(performance.now() - speakStart);
    if (lastStats) {
      meta.speakMs = speakMs;
      lastStats.textContent =
        "javob: " + fmtDuration(meta.askMs) + " · ovoz: " + fmtDuration(meta.speakMs);
    }
  }).catch(() => { /* ovoz xatosi — vaqt ko'rsatilmaydi */ });
}

// Matnni AI'ga yuboradi: buyruq bo'lsa bajaradi (true), savol bo'lsa o'zi
// javob beradi (true), taniolmasa yoki xatolik/timeout bo'lsa false —
// chaqiruvchi eski askBackend yo'liga qaytadi.
async function aiJarvisSmart(text) {
  if (aiMsgEl) setMsg(aiMsgEl, "Jarvis tahlil qilmoqda...", "");
  const askStart = performance.now();
  let res = null;
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), JARVIS_SMART_TIMEOUT_MS) : null;
    try {
      const response = await fetch(`${API_BASE}/Query/JarvisCommand/jarvis`, {
        method: "POST",
        headers: tokenHeaders({ "Content-Type": "application/json", "X-Super-Admin-Token": superAdminToken }),
        body: JSON.stringify({ text }),
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (response.ok) res = await response.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    res = null; // timeout yoki xato — eski ask-super yo'liga qaytamiz
  }
  const askMs = Math.round(performance.now() - askStart);
  if (aiMsgEl) setMsg(aiMsgEl, "", "");
  if (res && res.kind === "action") {
    try {
      await executeJarvisAction(res);
      aiAddMessage("bot", "✅ Buyruq bajarildi.", { askMs });
    } catch (error) {
      const msg = "Jarvis xatosi: " + (error && error.message ? error.message : error);
      jarvisToast(msg, true);
      aiAddMessage("bot", msg, { askMs });
    }
    return true;
  }
  const answer = res && res.answer ? String(res.answer).trim() : "";
  if (answer) {
    await displayAiAnswer(answer, askMs);
    return true;
  }
  return false;
}

// AI qaytargan amalni bajaradi: bo'lim ochish, biznes tanlash,
// faollashtirish/passiv qilish (UpdateOwnerStatus).
async function executeJarvisAction(res) {
  const action = String(res.action || "");
  if (action === "navigate") {
    const view = JARVIS_VIEWS.includes(String(res.view || "")) ? String(res.view) : "restaurants";
    setView(view);
    if (view === "restaurants" && !restaurantsCache.length) { try { await loadRestaurants(); } catch { /* ignore */ } }
    if (view === "markets" && !marketsCache.length) { try { await loadMarkets(); } catch { /* ignore */ } }
    aiSpeak((VIEW_TITLES[view] ? VIEW_TITLES[view][0] : "Bo‘lim") + " ochildi.");
    return;
  }

  const businessId = Number(res.businessId || 0);
  if (!businessId) throw new Error("AI biznesni aniqlay olmadi.");

  // Keshdan topamiz; topilmasa ro'yxatlarni yuklab qayta qidiradi.
  let target = restaurantsCache.find(r => Number(r.id) === businessId) || null;
  let isMarket = false;
  if (!target) target = marketsCache.find(m => Number(m.id) === businessId) || null;
  if (target) isMarket = marketsCache.indexOf(target) !== -1;
  if (!target) {
    if (!restaurantsCache.length) { try { await loadRestaurants(); } catch { /* ignore */ } }
    if (!marketsCache.length) { try { await loadMarkets(); } catch { /* ignore */ } }
    target = restaurantsCache.find(r => Number(r.id) === businessId) || null;
    if (!target) target = marketsCache.find(m => Number(m.id) === businessId) || null;
    if (target) isMarket = marketsCache.indexOf(target) !== -1;
  }
  if (!target) throw new Error("Biznes topilmadi (id=" + businessId + ").");

  const listId = isMarket ? "market-list" : "restaurant-list";
  setView(isMarket ? "markets" : "restaurants");
  const row = document.querySelector(`#${listId} tr[data-business="${businessId}"]`);
  if (row) { if (isMarket) await selectMarket(target, row); else await selectRestaurant(target, row); }

  if (action === "select_business") {
    aiSpeak(`${target.name} ${isMarket ? "supermarketi" : "restorani"} tanlandi.`);
    return;
  }

  if (action === "activate_business" || action === "deactivate_business") {
    const owner = target._owner;
    if (!owner) throw new Error("Biznes egasi ma’lumotlari yuklanmagan.");
    const isActive = action === "activate_business";
    // Allaqachon kerakli holatda bo'lsa — ortiqcha so'rov yubormaymiz.
    if (isActive && owner.isActive !== false) {
      aiSpeak(`${target.name} ${isMarket ? "supermarketi" : "restorani"} allaqachon faol.`);
      return;
    }
    if (!isActive && owner.isActive === false) {
      aiSpeak(`${target.name} ${isMarket ? "supermarketi" : "restorani"} allaqachon passiv.`);
      return;
    }
    const updated = await putJson("/api/super-admin/owners/status", { businessId, isActive });
    target._owner = updated;
    if (isMarket) renderMarketRows(); else renderRestaurantRows();
    updateSuperStats();
    const newRow = document.querySelector(`#${listId} tr[data-business="${businessId}"]`);
    if (newRow) { if (isMarket) await selectMarket(target, newRow); else await selectRestaurant(target, newRow); }
    aiSpeak(`${target.name} ${isMarket ? "supermarketi" : "restorani"} ${isActive ? "faollashtirildi." : "passiv qilindi."}`);
    return;
  }

  throw new Error("Noma’lum Jarvis amali: " + action);
}

// Mikrofon tugmasi
$("sa-ai-mic").addEventListener("click", () => {
  if (!canMic) return;
  if (aiAlwaysListen) {
    // Doimiy eshitish yoqil — qo'shimcha 🎤 bosish shart emas
    if (aiMsgEl) setMsg(aiMsgEl, "Jarvis doimiy eshityapti — 🎤 bosmasdan shunchaki ‘AI, ...’ deb gapiring.", "");
    return;
  }
  if (aiListening) {
    if (aiRecognition) aiRecognition.stop();
    aiListening = false;
    lockMicUi(false);
    if (aiMsgEl) setMsg(aiMsgEl, "", "");
    return;
  }
  aiNoSpeechRetried = false; // yangi urinish — qayta-urinish huquqi qayta beriladi
  startAiRecognition(false);
});

async function startAiRecognition(isRetry) {
  if (!isRetry) {
    const perm = await requestMicPermission();
    if (perm !== true) {
      lockMicUi(false);
      if (aiMsgEl) setMsg(aiMsgEl, perm, "err");
      return;
    }
  }
  aiRecognition = new SpeechRec();
  aiRecognition.lang = aiRecLang;
  aiRecognition.interimResults = true; // jonli ko'rsatkich: brauzer nima eshitayotganini darhol ko'rsatadi
  aiRecognition.continuous = false;
  aiRecognition.maxAlternatives = 1;
  aiRecognition.onstart = () => {
    aiListening = true; lockMicUi(true);
    if (aiMsgEl) setMsg(aiMsgEl, "🔴 Eshtyapti... gapiring (til: " + aiLangLabel() + ")", "");
  };
  aiRecognition.onresult = async event => {
    let finalText = "", interimText = "";
    for (let i = 0; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interimText += r[0].transcript;
    }
    const input = $("sa-ai-input");
    // Oraliq natija — foydalanuvchiga "meni eshityapti" degan jonli belgi
    if (!finalText.trim()) {
      if (input && interimText.trim()) input.value = interimText.trim();
      if (aiMsgEl && interimText.trim()) setMsg(aiMsgEl, "🔴 Eshtyapti: " + interimText.trim(), "");
      return;
    }
    finalText = finalText.trim();
    if (input) { input.value = finalText; input.focus(); }
    // Mikrofon: Jarvis yoqilgan bo'lsa — matn avval buyruq sifatida tekshiriladi,
    // tanilmagan bo'lsa oddiy AI savoli sifatida yuboriladi.
    if (jarvisShouldRun()) {
      let done = false;
      try { done = await performVoiceCommand(finalText); }
      catch (error) {
        jarvisToast("Jarvis xatosi: " + (error && error.message ? error.message : error), true);
      }
      if (done) return; // tasdiq ovozini performVoiceCommand o'zi aytadi
    }
    aiAsk(finalText);
  };
  aiRecognition.onerror = (event) => {
    aiListening = false; lockMicUi(false);
    const code = event && event.error ? String(event.error) : "";
    // Til qo'llanmasa — avtomatik rus tiliga o'tib qayta boshlash
    if (/language-not-supported/i.test(code) && aiLangLabel() !== "ru") {
      aiRecLang = "ru-RU";
      localStorage.setItem("vk_ai_rec_lang", aiRecLang);
      if (aiLangBtn) aiLangBtn.textContent = aiLangLabel();
      if (aiMsgEl) setMsg(aiMsgEl, "uz-UZ tili qo‘llanmadi — ruscha (ru) tanlandi. Yana gapiring.", "err");
      startAiRecognition(true);
      return;
    }
    // Ovoz eshitilmadi — bir marta avtomatik qayta urinish
    if (/no-speech/i.test(code) && !isRetry && !aiNoSpeechRetried) {
      aiNoSpeechRetried = true;
      if (aiMsgEl) setMsg(aiMsgEl, "Ovoz eshitilmadi — yana eshitishga urinilyapti, gapiring...", "err");
      startAiRecognition(true);
      return;
    }
    let msg = "Mikrofon ishlamadi. Qaytadan urinib ko‘ring.";
    if (/not-allowed|permission|denied/i.test(code))
      msg = "Mikrofonga ruxsat berilmagan. Brauzer manzil qatoridagi qulf belgisini bosib, 'Mikrofon → Ruxsat berish'ni tanlang, so‘ng qayta gapiring.";
    else if (/no-speech/i.test(code))
      msg = "Ovoz eshitilmadi. 1) 🎤 tugmasini bosib DARHOL gapira boshlang. 2) Windows: Sozlamalar → Tizim → Ovoz → Kirish (Input) bo‘limida to‘g‘ri mikrofon tanlanganini va ovoz darajasi yuqori ekanini tekshiring (siz gapirayotgan mikrofon standart bo‘lishi kerak). 3) Klaviatura orqali yozib ham so‘rashingiz mumkin.";
    else if (/audio-capture/i.test(code))
      msg = "Mikrofon qurilmasi topilmadi. Kompyuterga mikrofon ulanganini tekshiring.";
    else if (/language-not-supported/i.test(code))
      msg = "Tanlangan mikrofon tili qo‘llanmaydi. 🎤 yonidagi uz/ru tugmasi bilan tilni o‘zgartiring.";
    else if (/audio|service|network/i.test(code))
      msg = "Ovoz xizmati vaqtincha ishlamayapti (mikrofon tan olish uchun internet kerak). Qayta urinib ko‘ring.";
    if (aiMsgEl) setMsg(aiMsgEl, msg, "err");
  };
  aiRecognition.onend = () => { aiListening = false; lockMicUi(false); };
  try { aiRecognition.start(); } catch { /* ignore */ }
}

// ---------- Yangi obuna shakllari uchun tugash sanasini hisoblash va bugungi kundan oldingi tugash sanasini bloklash ----------
function todayForDateInput() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function todayForDateTimeInput() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function addMonthsToDate(value, months) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const end = new Date(date);
  end.setMonth(end.getMonth() + Number(months || 0));
  if (Number.isNaN(end.getTime())) return null;
  return end;
}

function toDateInputValue(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function setupSubscriptionEndFields(scopeId, paymentName, monthsName, endId) {
  const scope = $(scopeId);
  if (!scope) return;
  const payment = scope.querySelector(`[name="${paymentName}"]`);
  if (!payment) return;
  const end = $(endId);
  const months = scope.querySelector(`[name="${monthsName}"]`);
  payment.min = todayForDateTimeInput();

  const update = () => {
    const endDate = addMonthsToDate(payment.value, months ? months.value : 1);
    if (end) end.value = endDate ? toDateInputValue(endDate) : "";
  };
  payment.addEventListener("change", update);
  payment.addEventListener("input", update);
  if (months) {
    months.addEventListener("change", update);
    months.addEventListener("input", update);
  }
  update();
}

function setupOwnerSubscriptionEndFields(paymentId, monthsId, endId) {
  const payment = $(paymentId);
  const months = $(monthsId);
  const end = $(endId);
  if (!payment || !months || !end) return;
  payment.min = todayForDateTimeInput();
  const update = () => {
    const endDate = addMonthsToDate(payment.value, months.value);
    end.value = endDate ? toDateInputValue(endDate) : "";
  };
  payment.addEventListener("change", update);
  payment.addEventListener("input", update);
  months.addEventListener("change", update);
  months.addEventListener("input", update);
}

// Yangi restoran va supermarket yaratishda hisoblangan tugash sanasi bugun yoki undan keyin ekanini tekshirish.
function validateSubscriptionEnd(paymentValue, monthsValue) {
  const endDate = addMonthsToDate(paymentValue, monthsValue);
  if (!endDate) return "To‘lov sanasi va obuna muddatini tekshiring.";
  const today = new Date();
  today.setHours(0, 0, 0);
  if (endDate < today) return "Tugash sanasi bugungi kundan kichik bo‘lishi mumkin emas.";
  return "";
}
setupSubscriptionEndFields("restaurant-create-form", "paymentPaidAt", "subscriptionMonths", "restaurant-subscription-ends-at");
setupSubscriptionEndFields("market-create-form", "paymentPaidAt", "subscriptionMonths", "market-subscription-ends-at");
setupOwnerSubscriptionEndFields("restaurant-owner-paid-at", "restaurant-owner-months", "restaurant-owner-ends-at");
setupOwnerSubscriptionEndFields("market-owner-paid-at", "market-owner-months", "market-owner-ends-at");
