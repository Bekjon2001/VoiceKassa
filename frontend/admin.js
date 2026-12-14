// Sahifa qaysi manzildan ochildi — API ham shu joyga ulanadi.
const API_BASE = location.protocol.startsWith("http")
  ? `${location.protocol}//${location.host}`
  : "http://localhost:55983";
const SESSION_KEY = "vk_owner_session";
const VIEW_STORAGE_KEY = "vk_owner_view";
const JARVIS_KEY = "vk_owner_jarvis_enabled"; // Jarvis switch (doimiy eshitish) holati — refresh'da saqlanadi
const RESTAURANT_SELECTION_KEY = "vk_selected_restaurant";
const fallbackTableImage = "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=500&q=80";
const fallbackFoodImage = "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=700&q=80";
/* ---------- Kun/Tun rejimi ---------- */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  try { localStorage.setItem("vk_theme", theme === "dark" ? "dark" : "light"); } catch { /* ignore */ }
  const btn = document.getElementById("theme-toggle");
  if (btn) {
    btn.textContent = theme === "dark" ? "🌙" : "☀️";
    btn.title = theme === "dark" ? "Kun (yorugʻ) rejimga o‘tish" : "Tun (qorongʻi) rejimga o‘tish";
  }
}
applyTheme(document.documentElement.dataset.theme);
const themeToggleBtn = document.getElementById("theme-toggle");
if (themeToggleBtn) {
  themeToggleBtn.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
}

// Sahifa qaysi manzildan ochildi — API ham shu joyga ulanadi.

const VIEW_TITLES = {
  staff: ["Xodimlar", "Xodimlar ro‘yxati, profili va maosh tarixi."],
  tables: ["Stollar", "Restorandagi stollarni boshqaring."],
  kitchen: ["Oshxona", "Ochiq buyurtmalar va ularning tarkibi."],
  meals: ["Ovqatlar", "Menyu va ichimliklarni boshqaring."],
  "staff-detail": ["Xodim profili", "Xodim ma’lumotlari va maosh tarixi."],
  "table-detail": ["Stol profili", "Stol ma’lumotlari va holati."],
  "staff-add": ["Yangi xodim", "Yangi xodim qo‘shish."],
  "table-add": ["Yangi stol", "Yangi stol qo‘shish."],
  "meals-food": ["Taomlar", "Menyudagi taomlar ro‘yxati."],
  "meals-drink": ["Ichimliklar", "Menyudagi ichimliklar ro‘yxati."],
  "meals-fruit": ["Mevalar", "Menyudagi mevalar ro‘yxati."],
  "meals-dessert": ["Shirinliklar", "Menyudagi shirinliklar ro‘yxati."],
  "meals-add": ["Yangi mahsulot", "Menyuga yangi mahsulot qo‘shish."],
  supermarket: ["Supermarket", "Mahsulotlar, narxlar va ombor qoldig‘i shu bo‘limda boshqariladi."],
  shop: ["Do‘kon", "Tovarlar, narxlar va sotuvlar shu bo‘limda boshqariladi."],
  organization: ["Tashkilot", "Umumiy tashkilot ma’lumotlari shu bo‘limda boshqariladi."],
  ai: ["AI yordamchi", "Jarvis — ovozli buyruqlar va savollar (faqat sizning biznesingiz haqida)."],
  reservations: ["Bronlar", "Stol bronlarini boshqaring."],
};
const ROLE_NAMES = { 0: "Ega", 1: "Menejer", 2: "Kassir", 3: "Ofitsiant", 4: "Oshpaz" };
const LOGIN_ROLE_NAMES = {
  "restaurant-admin": "Restoran egasi",
  manager: "Menejer",
  cashier: "Kassir",
  waiter: "Ofitsiant",
  cook: "Oshpaz",
  "super-admin": "Super Admin",
};
const LOGIN_ROLE_AVATARS = {
  "restaurant-admin": "avatar--owner",
  manager: "avatar--manager",
  cashier: "avatar--cashier",
  waiter: "avatar--waiter",
  cook: "avatar--cook",
};
const ROLE_META = {
  0: { badge: "role-badge--owner", avatar: "avatar--owner" },
  1: { badge: "role-badge--manager", avatar: "avatar--manager" },
  2: { badge: "role-badge--cashier", avatar: "avatar--cashier" },
  3: { badge: "role-badge--waiter", avatar: "avatar--waiter" },
  4: { badge: "role-badge--cook", avatar: "avatar--cook" },
};
const STAFF_VIEWS = ["staff", "tables", "kitchen", "meals"];
// Restoran guruhiga tegishli barcha ko‘rinishlar (flyout bo‘limlari + ularning qo'shish/profil sahifalari)
const RESTAURANT_VIEWS = [...STAFF_VIEWS, "staff-detail", "table-detail", "staff-add", "table-add",
  "meals-food", "meals-drink", "meals-fruit", "meals-dessert", "meals-add", "reservations"];
// Menyu kategoriyalari — "Ovqatlar" flyout bo'limlari
const MEALS_VIEWS = ["meals-food", "meals-drink", "meals-fruit", "meals-dessert", "meals-add"];
const STAFF_ROLE_VIEWS = {
  cashier: ["kitchen"],
  waiter: ["tables", "kitchen", "reservations", "table-detail"],
  cook: ["kitchen"],
};

// ---------- Holat ----------
let ownerToken = "";
let tableRefreshTimer = null;
let activeBusinessId = "";
let activeRole = "restaurant-admin";
let superAdminBusinesses = [];
const tables = [];
const products = [];
const staff = [];
let staffFilter = "";
let staffRoleFilter = "all";
let staffStatusFilter = "all";
let staffSortKey = "name-asc";
let selectedStaffId = null;
let selectedRestaurantSub = "tables";
let selectedMealsSub = "meals-food";
let selectedTableId = null;

// ---------- Yordamchi funksiyalar ----------
function $(id) { return document.getElementById(id); }

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function fmtSum(value) {
  return Number(value || 0).toLocaleString("uz-UZ");
}

// ---------- Pul maydonlari: minglar ajratib yozish (1 500 000) ----------
function formatMoneyDigits(str) {
  return String(str || "").replace(/[^\d]/g, "");
}
function groupDigits(str) {
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
function wireMoneyInput(id) {
  const el = $(id);
  if (!el) return;
  el.addEventListener("input", () => {
    const digits = formatMoneyDigits(el.value);
    el.value = digits ? groupDigits(digits) : "";
  });
}
function moneyValue(el) {
  return Number(formatMoneyDigits(el.value));
}
wireMoneyInput("staff-salary");
wireMoneyInput("product-price");
wireMoneyInput("new-salary");

// ---------- Sana: ishga kirish bugun yoki kelajak bo'lishi kerak ----------
const HIRE_MIN_DATE = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();
const hireDateEl = $("staff-hired");
if (hireDateEl) hireDateEl.min = HIRE_MIN_DATE;

function setMsg(el, text, state) {
  if (!el) return;
  el.textContent = text;
  el.className = "form-message" + (state ? " " + state : "");
}

function flash(text, isError) {
  const el = $("workspace-flash");
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("err", Boolean(isError));
  el.hidden = false;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => { el.hidden = true; }, 6000);
}

async function api(url, options = {}) {
  const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
  if (ownerToken) headers.Authorization = "Bearer " + ownerToken;
  if (activeRole === "super-admin" && !["GET", "HEAD"].includes((options.method || "GET").toUpperCase()))
    throw new Error("Super Admin faqat ko‘rish huquqiga ega.");
  const response = await fetch(`${API_BASE}${url}`, Object.assign({}, options, { headers }));
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && ownerToken) {
      clearSession();
      try { sessionStorage.removeItem("vk_super_session"); } catch { /* ignore */ }
      location.reload();
    }
    throw new Error((data && data.error) || "So‘rov bajarilmadi (" + response.status + ").");
  }
  return data;
}
// ---------- Sessiya boshqaruvi (sahifa yangilanganda ham holat saqlanadi) ----------
function saveSession(sess) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(sess)); } catch { /* ignore */ }
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

function isFullAccessRole() {
  return ["restaurant-admin", "manager", "super-admin"].includes(activeRole);
}

function allowedRoleViews() {
  return isFullAccessRole()
    ? [...RESTAURANT_VIEWS, "supermarket", "shop", "organization", "ai"]
    : (STAFF_ROLE_VIEWS[activeRole] || []);
}

function configureRoleNavigation() {
  const allowed = allowedRoleViews();
  const canManage = ["restaurant-admin", "manager"].includes(activeRole);
  const canViewAll = isFullAccessRole();
  document.querySelectorAll(".nav-item[data-owner-view]").forEach(item => {
    item.hidden = !allowed.includes(item.dataset.ownerView);
  });
  document.querySelectorAll("[data-manager-only]").forEach(item => {
    item.hidden = !canManage;
  });
  document.querySelectorAll("[data-manager-stat]").forEach(item => {
    item.hidden = !canViewAll;
  });
  const mealGroup = document.querySelector("[data-owner-group=\"meals\"]");
  if (mealGroup) mealGroup.hidden = !isFullAccessRole();
  document.querySelectorAll(".sidebar nav > .nav-item").forEach(item => {
    if (item.dataset.ownerView && !allowed.includes(item.dataset.ownerView)) item.hidden = true;
  });
}

async function enterWorkspace(session) {
  if (tableRefreshTimer) clearInterval(tableRefreshTimer);
  activeRole = session.role || "restaurant-admin";
  ownerToken = session.token || "";
  activeBusinessId = activeRole === "super-admin" ? "" : String(session.businessId || "");
  document.body.classList.toggle("super-admin-readonly", activeRole === "super-admin");
  document.body.dataset.role = activeRole;
  $("super-admin-picker-wrap").hidden = activeRole !== "super-admin";
  const signedInName = (session.fullName || session.ownerFullName || "").trim() || "Foydalanuvchi";
  $("signed-in-user-name").textContent = signedInName;
  $("signed-in-user-role").textContent = LOGIN_ROLE_NAMES[activeRole] || "Xodim";
  const userAvatar = $("signed-in-user-avatar");
  userAvatar.textContent = signedInName.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toLocaleUpperCase("uz-UZ") || "?";
  userAvatar.className = `avatar ${LOGIN_ROLE_AVATARS[activeRole] || ""}`;
  $("entry-stage").hidden = true;
  $("owner-area").hidden = false;
  configureRoleNavigation();
  try { sessionStorage.setItem("vk_role", activeRole); } catch { /* ignore */ }

  if (activeRole === "super-admin") {
    await showSuperAdminRestaurantSelection();
    return;
  }

  $("owner-restaurant-name").textContent = session.restaurantName || "Restoran";
  await loadWorkspaceData();
  const firstView = activeRole === "cashier" || activeRole === "cook"
    ? "kitchen"
    : activeRole === "waiter" ? "tables" : restoreOwnerView();
  setOwnerView(firstView);
  const jarvisToggle = $("jarvis-toggle");
  if (jarvisToggle) {
    let wasOn = false;
    try { wasOn = localStorage.getItem(JARVIS_KEY) === "1"; } catch { /* ignore */ }
    jarvisToggle.checked = wasOn;
    if (wasOn) startAlwaysListen();
  }
}

async function showSuperAdminRestaurantSelection() {
  const picker = $("super-admin-restaurant-picker");
  try {
    superAdminBusinesses = await loadAllBusinesses();
    picker.replaceChildren(new Option("Restoran tanlang", ""));
    superAdminBusinesses.forEach(business => picker.add(new Option(business.name, business.id)));
    if (!superAdminBusinesses.length) {
      flash("Restoranlar ro‘yxati bo‘sh.", true);
      return;
    }

    picker.value = superAdminBusinesses.some(b => String(b.id) === String(activeBusinessId))
      ? String(activeBusinessId)
      : String(superAdminBusinesses[0].id);
    await selectSuperAdminRestaurant(picker.value, superAdminBusinesses);
  } catch (error) {
    flash("Restoranlarni olib bo‘lmadi: " + error.message, true);
  }
}

async function loadAllBusinesses() {
  const businesses = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/Business/GetAll?page=${page}&pageSize=100`);
    businesses.push(...batch.filter(business => Number(business.type) === 0));
    if (batch.length < 100) return businesses;
  }
}

async function selectSuperAdminRestaurant(businessId, businesses) {
  if (!businessId) return;
  const selected = businesses.find(b => String(b.id) === String(businessId));
  if (!selected) return;
  activeBusinessId = String(selected.id);
  $("owner-restaurant-name").textContent = selected.name;
  $("owner-view-subtitle").textContent = "Super Admin — faqat ko‘rish rejimi.";
  await loadWorkspaceData();
  setOwnerView("tables");
}

const superAdminPicker = $("super-admin-restaurant-picker");
if (superAdminPicker) {
  superAdminPicker.addEventListener("change", async () => {
  try {
    await selectSuperAdminRestaurant(superAdminPicker.value, superAdminBusinesses);
  } catch (error) {
    flash("Restoran ma’lumotini olib bo‘lmadi: " + error.message, true);
    }
  });
}

function resetToEntry() {
  clearSession();
  location.reload();
}

// ---------- Auth: restoran egasi yoki xodim kirishi ----------
$("owner-login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("login-message");
  setMsg(message, "Kirilmoqda...");
  try {
    const loginAsStaff = $("login-kind").value === "staff";
    const result = await api(loginAsStaff
      ? "/Business/LoginStaff/staff/login"
      : "/Business/LoginOwner/owner/login", {
      method: "POST",
      body: JSON.stringify({
        login: $("login-value").value.trim(),
        password: $("password-value").value,
      }),
    });
    const session = {
      role: result.role || "restaurant-admin",
      token: result.accessToken,
      businessId: result.businessId,
      restaurantName: result.restaurantName,
      fullName: result.fullName || result.ownerFullName || "",
    };
    saveSession(session);
    await enterWorkspace(session);
  } catch (error) {
    setMsg(message, "Kirish amalga oshmadi: " + error.message, "err");
  }
});

// ---------- Ish maydoni ma'lumotlarini yuklash ----------
async function loadWorkspaceData() {
  tables.length = 0;
  products.length = 0;
  staff.length = 0;
  selectedTableId = null;
  $("table-detail-card").hidden = true;
  renderTables();
  renderProducts();
  renderStaff();
  if (isFullAccessRole()) {
    await Promise.allSettled([loadTablesFromApi(), loadProductsFromApi(), loadStaffFromApi()]);
    loadTodayStats();
  } else if (activeRole === "waiter") {
    await loadTablesFromApi();
    tableRefreshTimer = setInterval(loadTablesFromApi, 30000);
  } else if (activeRole === "cashier") {
    loadTodayStats();
  }
}

async function loadTablesFromApi() {
  tables.length = 0;
  try {
    const list = await api(`/Business/GetTables/${encodeURIComponent(activeBusinessId)}/tables`);
    (Array.isArray(list) ? list : []).forEach(table => {
      tables.push({ id: table.id, name: table.name, capacity: table.capacity, status: Number(table.status ?? 0), image: fallbackTableImage });
    });
  } catch (error) {
    flash("Stollarni yuklab bo‘lmadi: " + error.message, true);
  }
  renderTables();
}

$("table-refresh")?.addEventListener("click", loadTablesFromApi);

async function loadProductsFromApi() {
  try {
    const list = await api(`/Product/GetByBusiness?businessId=${encodeURIComponent(activeBusinessId)}`);
    (Array.isArray(list) ? list : []).forEach(product => {
      const aliases = Array.isArray(product.aliases) ? product.aliases : [];
      products.push({
        id: product.id,
        name: product.name,
        price: product.price,
                aliases,
                kind: aliases.includes("drink") ? "drink"
            : aliases.includes("fruit") ? "fruit"
            : aliases.includes("dessert") ? "dessert"
            : "food",
        image: fallbackFoodImage,
        isAvailable: product.isAvailable !== false,
      });
    });
  } catch (error) {
    flash("Menyuni yuklab bo‘lmadi: " + error.message, true);
  }
  renderProducts();
}

// Xodimlar ro'yxatini API'dan olish (owner token bilan).
async function loadStaffFromApi() {
  staff.length = 0;
  selectedStaffId = null;
  $("staff-detail-card").hidden = true;
  try {
    const list = await api(`/Business/GetStaff/${encodeURIComponent(activeBusinessId)}/staff`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    (Array.isArray(list) ? list : []).forEach(s => staff.push(s));
  } catch (error) {
    $("staff-list").innerHTML =
      `<tr><td colspan="9" style="text-align:center;color:var(--red)">${esc(error.message)}</td></tr>`;
    return;
  }
  renderStaff();
}

/// Bugungi kun statistikasi — backend Query hisobotidan olinadi.
async function loadTodayStats() {
  const salesEl = $("sales-today");
  const noteEl = $("orders-today-note");
  salesEl.textContent = "...";
  try {
    const summary = await api(
      `/Query/GetSummary/summary?businessId=${encodeURIComponent(activeBusinessId)}`);
    salesEl.textContent = fmtSum(summary.totalAmount) + " so‘m";
    noteEl.textContent = "buyurtmalar: " + (summary.orderCount ?? 0);
  } catch {
    salesEl.textContent = "—";
    noteEl.textContent = "buyurtmalar: —";
  }
}

// ---------- Oshxona: ochiq buyurtmalar (10s da bir yangilanadi) ----------
let kitchenTimer = null;
let kitchenOrders = [];

function kitchenPill(status) {
  if (Number(status) === 0) return ["Keldi", "pill--warn"];
  if (Number(status) === 1) return ["Tayyorlanmoqda", "pill--ok"];
  if (Number(status) === 4) return ["Tayyor", "pill--ok"];
  return ["—", "pill--off"];
}

function fmtOrderTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" });
}

async function loadKitchenOrders() {
  const listEl = $("kitchen-orders");
  const emptyEl = $("kitchen-empty");
  if (!listEl) return;
  if (!activeBusinessId) return;
  try {
    const orders = await api(`/Order/GetOpen/open/${encodeURIComponent(activeBusinessId)}`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    kitchenOrders = Array.isArray(orders) ? orders : [];
  } catch (error) {
    listEl.innerHTML = `<p class="empty">${esc(error.message)}</p>`;
    if (emptyEl) emptyEl.hidden = true;
    if ($("kitchen-count")) $("kitchen-count").textContent = "0";
    return;
  }
  renderKitchenOrders();
}

function renderKitchenOrders() {
  const listEl = $("kitchen-orders");
  const emptyEl = $("kitchen-empty");
  const countEl = $("kitchen-count");
  if (!listEl) return;
  if (countEl) countEl.textContent = String(kitchenOrders.length);
  if (emptyEl) {
    emptyEl.hidden = kitchenOrders.length > 0;
    emptyEl.textContent = "Hozircha ochiq buyurtma yo‘q.";
  }
  if (kitchenOrders.length === 0) { listEl.innerHTML = ""; return; }

  const canCookOrders = activeRole === "cook";
  const canTakePayment = ["restaurant-admin", "manager", "cashier"].includes(activeRole);
  listEl.innerHTML = kitchenOrders.map(order => {
    const [label, cls] = kitchenPill(order.status);
    const table = order.tableName || (order.tableId ? `Stol ${order.tableId}` : "—");
    const itemRows = (order.items || []).map(i =>
      `<tr><td class="cell-name">${esc(i.productNameSpoken)}</td><td class="cell-qty">${i.quantity}</td><td class="cell-sum">${fmtSum(i.unitPrice)} so'm</td><td class="cell-sum">${fmtSum(i.lineTotal)} so'm</td><td class="cell-act">${canCookOrders ? `<button class="btn btn-ghost btn-sm" type="button" data-kitchen-remove-item="${i.id}" data-kitchen-order="${order.id}" title="Bu taomni buyurtmadan o'chirish">✕</button>` : ""}</td></tr>`
    ).join("");
    const canStart = activeRole === "cook" && Number(order.status) === 0;
    const canReady = activeRole === "cook" && Number(order.status) === 1;
    const canClose = canTakePayment && Number(order.status) === 4;
    return `<div class="item kitchen-order">
      <div class="item-body">
        <strong>${esc(table)} — buyurtma №${order.id}</strong>
        <small class="muted">${fmtOrderTime(order.createdAt)} · <span class="pill ${cls}">${label}</span></small>
        <table class="order-items-table">
          <thead><tr><th>Nomi</th><th>Soni</th><th>Narxi</th><th>Sumasi</th><th></th></tr></thead>
          <tbody>${itemRows}</tbody>
          <tfoot><tr><td colspan="3">Jami</td><td>${fmtSum(order.totalAmount)} so'm</td><td></td></tr></tfoot>
        </table>
      </div>
      <span class="item-end">
        ${canStart ? `<button class="btn btn-primary btn-sm" type="button" data-kitchen-start="${order.id}">Qabul qildim</button>` : ""}
        ${canReady ? `<button class="btn btn-primary btn-sm" type="button" data-kitchen-ready="${order.id}">Tayyor</button>` : ""}
        ${canCookOrders ? `<button class="btn btn-danger btn-sm" type="button" data-kitchen-cancel="${order.id}">Bekor qilish</button>` : ""}
        ${canClose ? `<select class="ctl ctl--sm" data-kitchen-payment="${order.id}" aria-label="To‘lov turi">
          <option value="0">Naqd</option><option value="1">Karta</option><option value="2">Onlayn</option>
        </select><button class="btn btn-primary btn-sm" type="button" data-kitchen-close="${order.id}">To‘lovni yopish</button>` : ""}
      </span>
    </div>`;
  }).join("");

  listEl.querySelectorAll("[data-kitchen-start]").forEach(btn => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        // Controller: [Route("[controller]/[action]")] + [HttpPost("{orderId:long}/start")]
        // → /Order/Start/{id}/start
        await api(`/Order/Start/${btn.dataset.kitchenStart}/start`, { method: "POST" });
        flash("Buyurtma oshxonaga qabul qilindi.");
        await loadKitchenOrders();
      } catch (error) {
        flash("Buyurtmani boshlab bo‘lmadi: " + error.message, true);
        btn.disabled = false;
      }
    });
  });

  listEl.querySelectorAll("[data-kitchen-ready]").forEach(btn => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await api(`/Order/Ready/${btn.dataset.kitchenReady}/ready`, { method: "POST" });
        flash("Buyurtma tayyor deb belgilandi.");
        await loadKitchenOrders();
      } catch (error) {
        flash("Tayyor holatiga o‘tkazib bo‘lmadi: " + error.message, true);
        btn.disabled = false;
      }
    });
  });

  listEl.querySelectorAll("[data-kitchen-close]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const orderId = btn.dataset.kitchenClose;
      const paymentEl = listEl.querySelector(`[data-kitchen-payment="${orderId}"]`);
      const paymentType = Number(paymentEl.value);
      if (!confirm(`Buyurtma №${orderId} uchun to‘lov olindi va stolni tozalashga beramizmi?`)) return;
      btn.disabled = true;
      try {
        await api(`/Order/Close/${orderId}/close`, {
          method: "POST",
          body: JSON.stringify({ paymentType }),
        });
        flash(`Buyurtma №${orderId} yopildi. Stol tozalash navbatiga qo‘shildi.`);
        await loadKitchenOrders();
      } catch (error) {
        flash("To‘lovni yopib bo‘lmadi: " + error.message, true);
        btn.disabled = false;
      }
    });
  });

  listEl.querySelectorAll("[data-kitchen-cancel]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const orderId = btn.dataset.kitchenCancel;
      const reasonInput = prompt("Buyurtma bekor qilinmoqda. Sababini yozing (masalan: taom tugadi):", "Taom tugadi");
      if (reasonInput === null) return; // prompt yopildi — hech narsa qilmaymiz
      const reason = reasonInput;
      btn.disabled = true;
      try {
        // Controller: [HttpPost("{orderId:long}/cancel")] + action "Cancel"
        // → /Order/Cancel/{id}/cancel
        await api(`/Order/Cancel/${orderId}/cancel`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        flash(`Buyurtma №${orderId} bekor qilindi.`);
        await loadKitchenOrders();
      } catch (error) {
        flash("Bekor qilib bo‘lmadi: " + error.message, true);
        btn.disabled = false;
      }
    });
  });

  listEl.querySelectorAll("[data-kitchen-remove-item]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const orderId = btn.dataset.kitchenOrder;
      const itemId = btn.dataset.kitchenRemoveItem;
      // Ba'zan API javobi camelCase bo'lmasa ham — bo'sh/undefined id bilan
      // so'rov yuborilsa ASP.NET 404 qaytaradi. Oldindan tekshiramiz.
      if (!orderId || !itemId || itemId === "undefined") {
        flash("O'chirib bo‘lmadi: taom qatori ID topilmadi. Sahifani yangilab qayta urining.", true);
        return;
      }
      if (!confirm("Bu taom buyurtmadan o'chirilsinmi?")) return;
      btn.disabled = true;
      try {
        // Controller: [HttpDelete("{orderId:long}/items/{orderItemId:long}")] + action "RemoveItem"
        // → /Order/RemoveItem/{orderId}/items/{itemId}
        await api(`/Order/RemoveItem/${orderId}/items/${itemId}`, { method: "DELETE" });
        flash("Taom buyurtmadan o'chirildi.");
        await loadKitchenOrders();
      } catch (error) {
        flash("O'chirib bo‘lmadi: " + error.message + " (API qayta ishga tushmagan bo'lsa — dotnet run qiling).", true);
        btn.disabled = false;
      }
    });
  });
}

function startKitchenPolling() {
  stopKitchenPolling();
  loadKitchenOrders();
  kitchenTimer = setInterval(loadKitchenOrders, 10000);
}

function stopKitchenPolling() {
  if (kitchenTimer) { clearInterval(kitchenTimer); kitchenTimer = null; }
}

$("kitchen-refresh")?.addEventListener("click", loadKitchenOrders);
// ---------- Ish maydoni navigatsiyasi ----------
function setOwnerView(view) {
  const allowedViews = allowedRoleViews();
  if (!allowedViews.includes(view)) {
    view = activeRole === "cashier" || activeRole === "cook"
      ? "kitchen"
      : activeRole === "waiter" ? "tables" : "tables";
  }
  const isRestaurantView = RESTAURANT_VIEWS.includes(view);
  const restaurantGroup = document.querySelector(".nav-group[data-owner-group=\"restaurant\"]");
  const toggleBtn = restaurantGroup ? restaurantGroup.querySelector("[data-owner-toggle]") : null;
  // Bo'limga kirilganda flyout yopiladi, lekin "Restoran" tugmasi faol holatda qoladi
  if (restaurantGroup && isRestaurantView) restaurantGroup.classList.remove("open");
  if (toggleBtn) toggleBtn.classList.toggle("active", isRestaurantView);

  // "Ovqatlar" ichki (nested) flyoutini boshqarish
  const mealsGroup = document.querySelector(".nav-group[data-owner-group=\"meals\"]");
  const mealsToggle = mealsGroup ? mealsGroup.querySelector("[data-owner-toggle]") : null;
  const isMealsView = MEALS_VIEWS.includes(view);
  if (mealsGroup && isMealsView) mealsGroup.classList.remove("open");
  if (mealsToggle) mealsToggle.classList.toggle("active", isMealsView);

  // Nav itemlarini belgilash
  document.querySelectorAll(".nav-item[data-owner-view]")
    .forEach(nav => nav.classList.toggle("active", nav.dataset.ownerView === view));

  // Panellarni ko'rsatish/yashirish (data-owner-panel vergul bilan bir nechta qiymat oladi)
  document.querySelectorAll("[data-owner-panel]").forEach(panel => {
    const keys = (panel.dataset.ownerPanel || "").split(/\s+/);
    panel.hidden = !keys.includes(view);
  });

  const pair = VIEW_TITLES[view] || (STAFF_VIEWS.includes(view) ? ["Restoran", ""] : [view, ""]);
  $("owner-view-title").textContent = pair[0];
  $("owner-view-subtitle").textContent = pair[1];
  if (view === "kitchen" && activeRole === "cashier") {
    $("owner-view-title").textContent = "Kassa";
    $("owner-view-subtitle").textContent = "Tayyor buyurtmalarni tekshiring, to‘lovni qabul qilib buyurtmani yoping.";
  } else if (view === "kitchen" && activeRole === "waiter") {
    $("owner-view-title").textContent = "Tayyor buyurtmalar";
    $("owner-view-subtitle").textContent = "Ofitsiantga chiqarilgan tayyor buyurtmalar.";
  } else if (view === "kitchen" && activeRole === "cook") {
    $("owner-view-title").textContent = "Oshxona";
    $("owner-view-subtitle").textContent = "Buyurtmalarni qabul qiling va tayyor bo‘lganda belgilang.";
  }

  // Oshxona bo'limi ochilganda — avto-yangilanish, yopilganda to'xtaydi.
  if (view === "kitchen") startKitchenPolling();
  else stopKitchenPolling();

  // Oxirgi ochilgan sahifani yodda saqlash (refresh'da ham o'sha sahifa ochiladi)
  try { sessionStorage.setItem(VIEW_STORAGE_KEY, view); } catch { /* ignore */ }

  if (view === "reservations") setupReservations();
}

// Refresh'da o'sha sahifa ochilib qolishi uchun eslab qolingan ko'rinishni tiklash.
// Profil/qo'shish sahifalari ma'lumotga bog'liq bo'lgani uchun ular ro'yxat sahifasiga qaytariladi.
function restoreOwnerView() {
  try {
    const saved = sessionStorage.getItem(VIEW_STORAGE_KEY);
    if (!saved) return "tables";
    const detailMap = {
      "staff-detail": "staff",
      "staff-add": "staff",
      "table-detail": "tables",
      "table-add": "tables",
      "meals-add": "meals-food",
    };
    const target = detailMap[saved] || saved;
    const known = [...RESTAURANT_VIEWS, "supermarket", "shop", "organization", "ai"];
    return known.includes(target) ? target : "tables";
  } catch { return "tables"; }
}

document.querySelectorAll(".nav-item[data-owner-view]").forEach(item => {
  item.addEventListener("click", () => setOwnerView(item.dataset.ownerView));
});

// Ichki bo'limlar bosilganda — oxirgi ochilgan sahifani yodda saqlaymiz
document.querySelectorAll(".nav-item.sub[data-owner-view]").forEach(item => {
  item.addEventListener("click", () => {
    const view = item.dataset.ownerView;
    if (view.startsWith("meals")) selectedMealsSub = view;
    selectedRestaurantSub = view;
    setOwnerView(view);
  });
});

// "Restoran"/"Ovqatlar" tugmasi bosilganda — pastga/yon tomonga ochiladigan
// ro'yxat ochiladi/yopiladi. Bosish ORQALI ishlaydi; sichqoncha hoveri emas.
document.querySelectorAll("[data-owner-toggle]").forEach(btn => {
  btn.addEventListener("click", event => {
    event.stopPropagation();
    const group = btn.closest(".nav-group");
    group.classList.toggle("open", !group.classList.contains("open"));
  });
});

// Flyout tashqarisiga bosilsa — yopiladi
document.addEventListener("click", event => {
  document.querySelectorAll(".nav-group.open").forEach(group => {
    if (!group.contains(event.target)) group.classList.remove("open");
  });
});

// Birinchi ochishda oxirgi ochilgan bo'limni ko'rsatish (refresh'da ham qoladi)
window.addEventListener("DOMContentLoaded", () => {
  if (!(document.getElementById("owner-area") || {}).hidden) setOwnerView(restoreOwnerView());
});

// Alohida sahifalardan (profil) orqaga qaytish — tepada va pastdagi tugmalar
document.querySelectorAll(".back-to-staff").forEach(btn => btn.addEventListener("click", () => setOwnerView("staff")));
document.querySelectorAll(".back-to-tables").forEach(btn => btn.addEventListener("click", () => setOwnerView("tables")));

// ---------- Logout ----------
$("logout-button").addEventListener("click", resetToEntry);

// ---------- Rasm tanlanganda ko'rinishi ----------
function previewFile(inputId, previewId) {
  const input = $(inputId);
  const preview = $(previewId);
  input.addEventListener("change", () => {
    const file = input.files[0];
    if (!file) return;
    preview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Tanlangan rasm">`;
  });
}
previewFile("table-image", "table-preview");
previewFile("product-image", "product-preview");

// ---------- Chizish funksiyalari ----------
function tablePill(status) {
  if (status === 0) return ["Bo‘sh", "pill--ok"];
  if (status === 1) return ["Band", "pill--warn"];
  if (status === 2) return ["Bron qilingan", "pill--warn"];
  if (status === 3) return ["Tozalash kerak", "pill--off"];
  return ["—", "pill--off"];
}

function renderTables() {
  $("tables-empty").hidden = tables.length > 0;
  $("table-count").textContent = String(tables.length);
  const badge = $("table-count-badge");
  if (badge) badge.textContent = String(tables.length);

  // Tablitsa ko'rinishida chizish: № | Stol | Sig'imi | Holati | Ko'rish
  $("table-items").innerHTML = tables.map((table, index) => {
    const [label, cls] = tablePill(table.status);
    const img = table.image || fallbackTableImage;
    return `<tr class="rowlink" data-table-id="${table.id}">
      <td class="table-num">${index + 1}</td>
      <td><div class="staff-cell">
        <img class="item-thumb" src="${esc(img)}" alt="${esc(table.name)}">
        <div class="staff-name"><strong>${esc(table.name)}</strong><small>ID: ${esc(String(table.id))}</small></div>
      </div></td>
      <td><strong>${esc(String(table.capacity || 0))}</strong> <span class="muted">kishilik</span></td>
      <td><span class="pill ${cls}">${label}</span></td>
      <td style="text-align:right;white-space:nowrap"><button class="btn btn-ghost btn-sm" type="button">Ko‘rish →</button>${activeRole === "waiter" && table.status === 3 ? `<button class="btn btn-success btn-sm" type="button" data-action="table-clean" data-table-id="${table.id}">Tozaladi</button>` : ""}</td>
    </tr>`;
  }).join("");

  // Qator bosilganda — stol profili alohida sahifada ochiladi
  document.querySelectorAll("#table-items tr").forEach(row => {
    row.addEventListener("click", () => {
      const table = findTableById(Number(row.dataset.tableId));
      if (table) selectTable(table);
    });
  });

  document.querySelectorAll("#table-items button[data-action='table-clean']").forEach(btn => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      cleanTable(Number(btn.dataset.tableId));
    });
  });
}

async function cleanTable(tableId) {
  if (!requireOwner()) return;
  const btn = $(`button[data-action="table-clean"][data-table-id="${tableId}"]`);
  if (btn) btn.disabled = true;
  try {
    await api(`/Business/UpdateTableStatus/tables/${encodeURIComponent(tableId)}/status`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ status: 0 }),
    });
    await loadTablesFromApi();
    flash("Stol bo'shatildi (tozalandi).");
  } catch (error) {
    flash("Stolni bo'shatib bo'lmadi: " + error.message, true);
  } finally {
    const b = $(`button[data-action="table-clean"][data-table-id="${tableId}"]`);
    if (b) b.disabled = false;
  }
}

function findTableById(id) {
  return tables.find(t => t.id === id);
}

function selectTable(table) {
  selectedTableId = table.id;

  const card = $("table-detail-card");
  card.hidden = false;
  $("table-detail-img").src = table.image || fallbackTableImage;
  $("table-detail-name").textContent = table.name || "Stol";
  $("table-detail-capacity").textContent = `${table.capacity || 0} kishilik`;
  $("table-status-select").value = String(Number(table.status ?? 0));
  [...$("table-status-select").options].forEach(option => { option.hidden = false; });
  $("table-status-save").hidden = false;

  const [label, cls] = tablePill(table.status);
  $("table-detail-grid").innerHTML = [
    ["Stol nomi", esc(table.name || "Stol")],
    ["Stol ID", esc(String(table.id))],
    ["Sig‘imi", `${table.capacity || 0} kishilik`],
    ["Holati", `<span class="pill ${cls}">${label}</span>`],
  ].map(([k, v]) => `<div class="detail-item"><small>${k}</small><strong>${v}</strong></div>`).join("");

  // Stol profili alohida sahifada ochiladi
  setOwnerView("table-detail");
  // Faol buyurtmasi bor stolni tekshirib, Saqlash'ni bloklaymiz
  updateTableStatusLock(table);
}

// Stol profili ochilganda: shu stolda faol (Open/InProgress) buyurtma bo'lsa —
// holatni qo'lda o'zgartirib bo'lmaydi. Select + Saqlash bloklanadi va sababi
// ko'rsatiladi. Yopilgan/bekor qilingan buyurtma bo'lsa — bloklanmaydi.
async function updateTableStatusLock(table) {
  const selectEl = $("table-status-select");
  const saveBtn = $("table-status-save");
  let noteEl = $("table-status-lock-note");
  if (!noteEl) {
    noteEl = document.createElement("p");
    noteEl.id = "table-status-lock-note";
    noteEl.className = "form-message";
    noteEl.style.margin = "8px 0 0";
    saveBtn.insertAdjacentElement("afterend", noteEl);
  }
  noteEl.textContent = "";
  noteEl.classList.remove("err");
  if (selectEl) selectEl.disabled = false;
  if (saveBtn) saveBtn.disabled = false;

  // Holat hali tanlanmagan bo'lsa ham — profil ochilishi bilan tekshiramiz.
  let hasActive = Number(table.status) === 1;
  try {
    const orders = await api(`/Order/GetOpen/open/${encodeURIComponent(activeBusinessId)}`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    hasActive = (Array.isArray(orders) ? orders : [])
      .some(o => Number(o.tableId) === Number(table.id));
  } catch { /* API xatosida — tables.status dagi holatni ishlatamiz */ }

  if (!hasActive) return;

  if (selectEl) selectEl.disabled = true;
  if (saveBtn) saveBtn.disabled = true;
  noteEl.textContent = "⚠️ Bu stolda faol buyurtma bor (oshxonaga yuborilgan yoki kutilmoqda) — holatni o'zgartirib bo'lmaydi. Avval buyurtmani yoping (to'lov) yoki bekor qiling.";
  noteEl.classList.add("err");
}

function renderProducts() {
  const foods = products.filter(p => p.kind === "food");
  const drinks = products.filter(p => p.kind === "drink");
  const fruits = products.filter(p => p.kind === "fruit");
  const desserts = products.filter(p => p.kind === "dessert");
  $("products-empty").hidden = foods.length > 0;
  $("drinks-empty").hidden = drinks.length > 0;
  $("fruits-empty").hidden = fruits.length > 0;
  $("desserts-empty").hidden = desserts.length > 0;
  $("food-count").textContent = String(foods.length);
  $("drink-count").textContent = String(drinks.length);
  $("fruit-count").textContent = String(fruits.length);
  $("dessert-count").textContent = String(desserts.length);
  const badgeMap = { "food-count-badge": foods.length, "drink-count-badge": drinks.length, "fruit-count-badge": fruits.length, "dessert-count-badge": desserts.length };
  Object.entries(badgeMap).forEach(([id, n]) => { const el = $(id); if (el) el.textContent = String(n); });
  const canEditProducts = ["restaurant-admin", "manager"].includes(activeRole);
  const rowHtml = product => `<div class="item">
      <img class="item-thumb" src="${esc(product.image)}" alt="">
      <div class="item-body"><strong>${esc(product.name)}</strong><small>${product.isAvailable ? "Mavjud" : "Vaqtincha yo‘q"}</small></div>
      <span class="item-end"><strong>${fmtSum(product.price)} so‘m</strong>${canEditProducts ? `<button class="btn btn-ghost btn-sm" type="button" data-product-edit="${product.id}">Tahrirlash</button>` : ""}</span>
    </div>`;
  $("product-items").innerHTML = foods.map(rowHtml).join("");
  $("drink-items").innerHTML = drinks.map(rowHtml).join("");
  $("fruit-items").innerHTML = fruits.map(rowHtml).join("");
  $("dessert-items").innerHTML = desserts.map(rowHtml).join("");
  document.querySelectorAll("[data-product-edit]").forEach(button => {
    button.addEventListener("click", () => {
      const product = products.find(item => String(item.id) === button.dataset.productEdit);
      if (product) openProductForm(product);
    });
  });
}

function fmtDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("uz-UZ");
}

function staffPill(person) {
  if (person.isActive === false) return ["Bo‘shatilgan", "pill--bad"];
  return ["Ishlayapti", "pill--ok"];
}

function renderStaffStats() {
  const total = staff.length;
  const activeList = staff.filter(s => s.isActive !== false);
  const active = activeList.length;
  const fired = total - active;
  const payroll = staff.reduce((sum, s) => sum + Number(s.monthlySalary || 0), 0);
  const avgSalary = active ? Math.round(activeList.reduce((sum, s) => sum + Number(s.monthlySalary || 0), 0) / active) : 0;
  $("staff-total").textContent = String(total);
  $("staff-active").textContent = String(active);
  $("staff-fired").textContent = String(fired);
  $("staff-payroll").textContent = fmtSum(payroll) + " so‘m";
  $("staff-avg-salary").textContent = fmtSum(avgSalary) + " so‘m";
}

// Xodim ismidan bosh harflar (avatar uchun): "Ali Aliyev" -> "AA".
function initialsOf(person) {
  const parts = String(person.fullName || [person.firstName, person.lastName].filter(Boolean).join(" ") || "")
    .trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0][0] || "") + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

function dateMs(value) {
  if (!value) return 0;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

// Ish staji — ishga kirgandan to bugunga (yoki bo'shatilganga qadar).
function staffStaj(person) {
  const start = person.hireDate ? new Date(person.hireDate) : null;
  if (!start || Number.isNaN(start.getTime())) return "—";
  const end = (person.isActive === false && person.firedAt) ? new Date(person.firedAt) : new Date();
  if (Number.isNaN(end.getTime()) || end < start) return "—";
  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (end.getDate() < start.getDate()) months -= 1;
  if (months < 1) {
    const days = Math.max(1, Math.floor((end - start) / 86400000));
    return days + " kun";
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years >= 1) return years + " yil" + (rest > 0 ? " " + rest + " oy" : "");
  return rest + " oy";
}

// Qidiruv + lavozim + holat filtrlari va saralash natijasi.
function getFilteredStaff() {
  const query = staffFilter.trim().toLowerCase();
  const list = staff.filter(s => {
    if (staffStatusFilter === "active" && s.isActive === false) return false;
    if (staffStatusFilter === "fired" && s.isActive !== false) return false;
    if (staffRoleFilter !== "all" && String(s.role) !== staffRoleFilter) return false;
    if (!query) return true;
    return [s.fullName, s.firstName, s.lastName, s.login, s.phoneNumber, ROLE_NAMES[s.role]]
      .filter(Boolean).join(" ").toLowerCase().includes(query);
  });

  const byName = (a, b, dir) => dir * String(a.fullName || "").localeCompare(String(b.fullName || ""), "uz");
  switch (staffSortKey) {
    case "name-desc": return [...list].sort((a, b) => byName(a, b, -1));
    case "salary-desc": return [...list].sort((a, b) => Number(b.monthlySalary || 0) - Number(a.monthlySalary || 0));
    case "salary-asc": return [...list].sort((a, b) => Number(a.monthlySalary || 0) - Number(b.monthlySalary || 0));
    case "hire-desc": return [...list].sort((a, b) => dateMs(b.hireDate) - dateMs(a.hireDate));
    case "hire-asc": return [...list].sort((a, b) => dateMs(a.hireDate) - dateMs(b.hireDate));
    default: return [...list].sort((a, b) => byName(a, b, 1));
  }
}

function emptyStaffHtml() {
  const filtered = staff.length > 0;
  return '<div class="staff-empty">'
    + '<span class="staff-empty__icon">' + (filtered ? "🔍" : "👤") + "</span>"
    + "<strong>" + (filtered ? "Mos xodim topilmadi" : "Ro‘yxat bo‘sh") + "</strong>"
    + "<p>" + (filtered
      ? "Qidiruv yoki filtrlarni o‘zgartirib ko‘ring."
      : "Hali xodim qo‘shilmagan. “＋ Xodim qo‘shish” tugmasini bosing.") + "</p>"
    + "</div>";
}

function renderStaff() {
  renderStaffStats();
  const list = getFilteredStaff();

  const tbody = $("staff-list");
  const badge = $("staff-count-badge");
  if (badge) badge.textContent = String(list.length) + " / " + String(staff.length);

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="9">' + emptyStaffHtml() + "</td></tr>";
    return;
  }

  tbody.innerHTML = "";
  list.forEach(person => {
    const [label, cls] = staffPill(person);
    const meta = ROLE_META[person.role] || {};
    const row = document.createElement("tr");
    row.className = "rowlink";
    row.__staffId = person.id;
    if (person.id === selectedStaffId) row.classList.add("row-selected");
    row.innerHTML =
      `<td><div class="staff-cell">
        <span class="avatar ${esc(meta.avatar || "")}">${esc(initialsOf(person))}</span>
        <span class="staff-name"><strong>${esc(person.fullName || "—")}</strong><small>Ishga kirgan: ${fmtDate(person.hireDate)}</small></span>
      </div></td>`
      + `<td>${esc(person.login || "—")}</td>`
      + `<td>${esc(person.phoneNumber || "-")}</td>`
      + `<td><span class="role-badge ${esc(meta.badge || "")}">${ROLE_NAMES[person.role] || "Xodim"}</span></td>`
      + `<td>${person.age ? esc(person.age) : "—"}</td>`
      + `<td class="salary-cell"><strong>${fmtSum(person.monthlySalary)}</strong> <span class="muted">so‘m</span></td>`
      + `<td><span class="staj-cell"><span>${staffStaj(person)}</span></span></td>`
      + `<td><span class="pill ${cls}">${label}</span></td>`
      + '<td><button class="btn btn-ghost btn-sm row-action" type="button">Ko‘rish</button></td>';
    row.addEventListener("click", () => selectStaff(person));
    tbody.appendChild(row);
  });
}

function selectStaff(person) {
  selectedStaffId = person.id;
  // highlighted row
  document.querySelectorAll("#staff-list .rowlink").forEach(row => {
    row.classList.toggle("row-selected", row.__staffId === person.id);
  });

  const card = $("staff-detail-card");
  card.hidden = false;
  $("staff-detail-name").textContent = person.fullName || "Xodim";
  const meta = ROLE_META[person.role] || {};
  const avatar = $("staff-detail-avatar");
  avatar.textContent = initialsOf(person);
  avatar.className = "avatar avatar--lg " + (meta.avatar || "");
  $("staff-detail-role").innerHTML = `<span class="role-badge ${esc(meta.badge || "")}">${ROLE_NAMES[person.role] || "Xodim"}</span>`;

  const [label, cls] = staffPill(person);
  const fireBtn = $("staff-fire-btn");
  fireBtn.textContent = person.isActive === false ? "Qayta faollashtirish" : "Ishdan bo‘shatish";

  $("staff-detail-grid").innerHTML = [
    ["Ism", esc(person.firstName || "—")],
    ["Familiya", esc(person.lastName || "—")],
    ["Yosh", person.age ? `${person.age} yosh` : "—"],
    ["Telefon", esc(person.phoneNumber || "—")],
    ["Lavozim", ROLE_NAMES[person.role] || "—"],
    ["Login", esc(person.login || "Sozlanmagan")],
    ["Ishga kirgan", fmtDate(person.hireDate)],
    ["Hozirgi oylik", fmtSum(person.monthlySalary) + " so‘m"],
    ["Holati", `<span class="pill ${cls}">${label}</span>` + (person.firedAt ? `<small>Bo‘shatilgan: ${fmtDate(person.firedAt)}</small>` : "")],
  ].map(([k, v]) => `<div class="detail-item"><small>${k}</small><strong>${v}</strong></div>`).join("");

  $("new-salary").value = person.monthlySalary || 0;
  $("sal-reason").value = "";
  $("salary-message").textContent = "";
  $("staff-salary-form").hidden = true;
  $("staff-credentials-login").value = person.login || "";
  $("staff-credentials-password").value = "";
  $("staff-credentials-message").textContent = "";
  $("staff-credentials-form").hidden = true;

  renderSalaryHistory(person);

  // Xodim profili alohida sahifada ochiladi
  setOwnerView("staff-detail");
}

function renderSalaryHistory(person) {
  const tbody = $("salary-history");
  const history = person.salaryHistory || [];
  if (!history.length) {
    tbody.innerHTML =
      '<tr><td colspan="4" style="text-align:center;color:var(--muted)">Hali maosh o‘zgarishi yo‘q.</td></tr>';
    return;
  }
  tbody.innerHTML = history.map(h => `
    <tr>
      <td>${fmtDate(h.changedAt)}</td>
      <td>${fmtSum(h.oldSalary)} so‘m</td>
      <td><strong>${fmtSum(h.newSalary)} so‘m</strong></td>
      <td>${esc(h.reason || "—")}</td>
    </tr>`).join("");
}

function findStaffById(id) {
  return staff.find(s => s.id === id);
}

function requireOwner() {
  if (ownerToken && activeBusinessId) return true;
  flash("Avval restoran egasi yoki xodim sifatida tizimga kiring.", true);
  return false;
}
function requireProductEditor() {
  if (!["restaurant-admin", "manager"].includes(activeRole)) {
    flash("Menyuni faqat restoran egasi yoki menejer tahrirlashi mumkin.", true);
    return false;
  }
  return requireOwner();
}
// ---------- CRUD: Stol ----------
// "＋ Stol qo'shish" — alohida sahifada ochiladi
$("table-add-toggle").addEventListener("click", () => {
  $("table-form-message").textContent = "";
  setOwnerView("table-add");
});

$("table-form").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("table-name").value.trim();
  const capacity = Number($("table-capacity").value);
  const preview = document.querySelector("#table-preview img");
  if (!name || !capacity) return;
  createTable(name, capacity, preview ? preview.src : fallbackTableImage, event.target);
});

async function createTable(name, capacity, image, form) {
  if (!requireOwner()) return;
  try {
    const saved = await api("/Business/CreateTable/tables", {
      method: "POST",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ businessId: Number(activeBusinessId), name, capacity }),
    });
    tables.push({
      id: saved.id,
      name: saved.name || name,
      capacity: saved.capacity || capacity,
      status: Number(saved.status ?? 0),
      image,
    });
    form.reset();
    $("table-preview").innerHTML = "<span>Stol rasmi</span>";
    renderTables();
    setOwnerView("tables"); // saqlangach ro'yxatga (getList) qaytish
    flash("Stol qo‘shildi.");
    } catch (error) {
    flash("Stolni saqlab bo‘lmadi: " + error.message, true);
  }
}

// Stol holatini (status) saqlash — detail kartadagi "Saqlash" tugmasi.
// Faol buyurtmasi bor stol backend'da ham bloklanadi (409) — xabari ko'rsatiladi.
$("table-status-save").addEventListener("click", async () => {
  const person = findTableById(selectedTableId);
  if (!person || !requireOwner()) return;
  const newStatus = Number($("table-status-select").value);
  if (newStatus === Number(person.status ?? 0) && newStatus !== 0) {
    flash("Holat o'zgarmadi — saqlash shart emas.");
    return;
  }
  const saveBtn = $("table-status-save");
  if (saveBtn) saveBtn.disabled = true;
  try {
    await api(`/Business/UpdateTableStatus/tables/${person.id}/status`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ status: newStatus }),
    });
    person.status = newStatus;
    renderTables();
    selectTable(person);
    flash("Stol holati yangilandi.");
  } catch (error) {
    flash("Holatni yangilab bo‘lmadi: " + error.message, true);
  } finally {
    // Bloklanmagan stol bo'lsa — tugma qayta yoqiladi; bloklangan bo'lsa
    // selectTable ichidagi updateTableStatusLock yana o'chiradi.
    const current = findTableById(selectedTableId);
    if (current && Number(current.status) !== 1) {
      const btn = $("table-status-save");
      if (btn) btn.disabled = false;
    }
  }
}); 
// ---------- CRUD: Mahsulot (taom/ichimlik) ----------
// "＋ Qo'shish" (menyu kategoriyalari) — alohida sahifada ochiladi; qaysi bo'limdan bosilgani eslab qolinadi
let mealsReturnView = "meals-food";
let editingProductId = null;

function openProductForm(product = null, returnView = "meals-food") {
  if (!requireProductEditor()) return;

  editingProductId = product ? product.id : null;
  mealsReturnView = product ? `meals-${product.kind}` : returnView;
  $("product-form").reset();
  $("product-form-message").textContent = "";
  $("product-name").value = product?.name || "";
  $("product-price").value = product ? fmtSum(product.price) : "";
  $("product-kind").value = product?.kind || returnView.replace("meals-", "") || "food";
  $("product-availability").value = product ? String(product.isAvailable !== false) : "true";
  $("product-form-title").textContent = product ? "MAHSULOTNI TAHRIRLASH" : "YANGI MAHSULOT";
  $("product-form-submit").textContent = product ? "Saqlash" : "＋ Saqlash";
  $("product-image-field").hidden = Boolean(product);
  $("product-preview-field").hidden = Boolean(product);
  $("product-preview").innerHTML = "<span>Taom rasmi</span>";
  setOwnerView("meals-add");
}

document.querySelectorAll("[data-product-add]").forEach(btn => {
  btn.addEventListener("click", () => {
    openProductForm(null, btn.dataset.returnView || "meals-food");
    $("product-kind").value = btn.dataset.kind || "food";
  });
});

$("product-back-btn").addEventListener("click", () => setOwnerView(mealsReturnView));
$("product-form-cancel").addEventListener("click", () => setOwnerView(mealsReturnView));

$("product-form").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("product-name").value.trim();
  const price = moneyValue($("product-price"));
  const kind = $("product-kind").value;
  const isAvailable = $("product-availability").value === "true";
  const preview = document.querySelector("#product-preview img");
  if (!name || price < 0) return;
  if (editingProductId !== null) {
    updateProduct(editingProductId, name, price, kind, isAvailable);
  } else {
    createProduct(name, price, kind, isAvailable, preview ? preview.src : fallbackFoodImage);
  }
});

async function createProduct(name, price, kind, isAvailable, image) {
  if (!requireProductEditor()) return;
  try {
    const saved = await api("/Product/Create", {
      method: "POST",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ businessId: Number(activeBusinessId), name, price, unit: "dona", aliases: [kind], isAvailable }),
    });
    products.push({
      id: saved.id,
      name: saved.name || name,
      price: saved.price ?? price,
      kind,
      aliases: saved.aliases || [kind],
      image,
      isAvailable: saved.isAvailable !== false,
    });
    resetProductForm();
    renderProducts();
    const returnView = mealsReturnView;
    setOwnerView(returnView);
        flash(kind === "drink" ? "Ichimlik menyuga qo‘shildi."
          : kind === "fruit" ? "Meva menyuga qo‘shildi."
          : kind === "dessert" ? "Shirinlik menyuga qo‘shildi."
          : "Taom menyuga qo‘shildi.");
  } catch (error) {
    flash("Mahsulotni saqlab bo‘lmadi: " + error.message, true);
  }
}

function resetProductForm() {
  editingProductId = null;
  $("product-form").reset();
  $("product-kind").value = "food";
  $("product-availability").value = "true";
  $("product-form-title").textContent = "YANGI MAHSULOT";
  $("product-form-submit").textContent = "＋ Saqlash";
  $("product-image-field").hidden = false;
  $("product-preview-field").hidden = false;
  $("product-preview").innerHTML = "<span>Taom rasmi</span>";
}

async function updateProduct(productId, name, price, kind, isAvailable) {
  if (!requireProductEditor()) return;
  const existing = products.find(product => String(product.id) === String(productId));
  if (!existing) {
    flash("Tahrirlanadigan mahsulot topilmadi.", true);
    return;
  }

  const categoryAliases = new Set(["food", "drink", "fruit", "dessert"]);
  const aliases = (existing.aliases || [])
    .filter(alias => !categoryAliases.has(String(alias).toLowerCase()));
  aliases.push(kind);

  try {
    const saved = await api(`/Product/Update/${productId}`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ name, price, aliases, isAvailable }),
    });
    Object.assign(existing, {
      name: saved.name || name,
      price: saved.price ?? price,
      aliases: saved.aliases || aliases,
      kind,
      isAvailable: saved.isAvailable ?? isAvailable,
    });
    const returnView = mealsReturnView;
    resetProductForm();
    renderProducts();
    setOwnerView(returnView);
    flash("Mahsulot ma’lumoti yangilandi.");
  } catch (error) {
    flash("Mahsulotni yangilab bo‘lmadi: " + error.message, true);
  }
}

// ---------- CRUD: Xodimlar ----------
// Holat bo'yicha filtrlash chiplari (Barchasi / Faol / Bo'shatilgan)
document.querySelectorAll("#staff-status-chips .chip").forEach(chip => {
  chip.addEventListener("click", () => {
    staffStatusFilter = chip.dataset.staffStatus || "all";
    document.querySelectorAll("#staff-status-chips .chip").forEach(c => c.classList.toggle("active", c === chip));
    renderStaff();
  });
});

// Lavozim bo'yicha filtrlash
$("staff-role-filter").addEventListener("change", event => {
  staffRoleFilter = event.target.value;
  renderStaff();
});

// Saralash
$("staff-sort").addEventListener("change", event => {
  staffSortKey = event.target.value;
  renderStaff();
});

// Filtrlangan ro'yxatni CSV fayl sifatida yuklab olish (Excel uchun UTF-8 BOM bilan).
$("staff-export-btn").addEventListener("click", () => {
  const list = getFilteredStaff();
  if (!list.length) {
    flash("Eksport qilish uchun mos xodim yo‘q.", true);
    return;
  }
  const csvEscape = value => String(value ?? "").replace(/;/g, ",").replace(/\r?\n/g, " ");
  const lines = [["Ism", "Telefon", "Lavozim", "Yosh", "Oylik (so‘m)", "Ishga kirgan", "Staj", "Holat"]
    .join(";")];
  list.forEach(person => {
    lines.push([
      person.fullName || "",
      person.phoneNumber || "",
      ROLE_NAMES[person.role] || "Xodim",
      person.age || "",
      String(Number(person.monthlySalary || 0)),
      fmtDate(person.hireDate),
      staffStaj(person),
      person.isActive === false ? "Bo‘shatilgan" : "Ishlayapti",
    ].map(csvEscape).join(";"));
  });
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "xodimlar.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  flash("Xodimlar ro‘yxati CSV ko‘rinishida yuklab olindi.");
});

// "＋ Xodim qo'shish" — alohida sahifada ochiladi
$("staff-add-btn").addEventListener("click", () => {
  $("staff-create-message").textContent = "";
  setOwnerView("staff-add");
});

$("staff-search").addEventListener("input", event => {
  staffFilter = event.target.value;
  renderStaff();
});

$("staff-create-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("staff-create-message");
  if (!requireOwner()) return;
  // Majburiy maydonlar: ism, telefon, yosh, ishga kirgan sana
  const first = $("staff-first").value.trim();
  const phone = $("staff-phone2").value.trim();
  const ageRaw = $("staff-age").value;
  const hireRaw = $("staff-hired").value;
  const login = $("staff-login").value.trim();
  const password = $("staff-password").value;
  if (!first) { setMsg(message, "Ism majburiy maydon.", "err"); return; }
  if (!phone) { setMsg(message, "Telefon raqami majburiy maydon.", "err"); return; }
  const age = Number(ageRaw);
  if (!ageRaw || !Number.isFinite(age) || age < 14 || age > 100) { setMsg(message, "Yosh majburiy (14–100 oralig‘ida).", "err"); return; }
  if (!hireRaw) { setMsg(message, "Ishga kirgan sana majburiy maydon.", "err"); return; }
  if (hireRaw < HIRE_MIN_DATE) { setMsg(message, "Ishga kirgan sana bugungidan kichik bo‘lishi mumkin emas.", "err"); return; }
  if (login.length < 3) { setMsg(message, "Login kamida 3 ta belgidan iborat bo‘lishi kerak.", "err"); return; }
  if (!password) { setMsg(message, "Parol majburiy maydon.", "err"); return; }
  setMsg(message, "Saqlanmoqda...");
  try {
    const saved = await api("/Business/CreateStaff/staff", {
      method: "POST",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({
        businessId: Number(activeBusinessId),
        firstName: first,
        lastName: $("staff-last").value.trim(),
        phoneNumber: phone,
        age: age,
        login,
        password,
        monthlySalary: moneyValue($("staff-salary")),
        hireDate: hireRaw ? new Date(hireRaw + "T00:00:00").toISOString() : null,
        role: Number($("staff-role").value),
      }),
    });
    staff.push(savedToRow(saved));
    event.target.reset();
    $("staff-salary").value = "0";
    renderStaff();
    setMsg(message, "Xodim qo‘shildi.", "ok");
    setOwnerView("staff"); // saqlangach ro'yxatga (getList) qaytish
    flash("Xodim qo‘shildi.");
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

function savedToRow(saved) {
  return {
    id: saved.id,
    businessId: saved.businessId,
    fullName: saved.fullName || [saved.firstName, saved.lastName].filter(Boolean).join(" "),
    firstName: saved.firstName,
    lastName: saved.lastName,
    phoneNumber: saved.phoneNumber,
    role: saved.role,
    login: saved.login,
    isActive: saved.isActive !== false,
    age: saved.age,
    monthlySalary: saved.monthlySalary,
    hireDate: saved.hireDate,
    firedAt: saved.firedAt,
    salaryHistory: saved.salaryHistory || [],
  };
}

// Mavjud xodim uchun login yaratish yoki parolni yangilash.
$("staff-credentials-btn").addEventListener("click", () => {
  const form = $("staff-credentials-form");
  form.hidden = !form.hidden;
  $("staff-credentials-message").textContent = "";
});
$("staff-credentials-cancel").addEventListener("click", () => {
  $("staff-credentials-form").hidden = true;
  $("staff-credentials-password").value = "";
  $("staff-credentials-message").textContent = "";
});
$("staff-credentials-form").addEventListener("submit", async event => {
  event.preventDefault();
  const person = findStaffById(selectedStaffId);
  const message = $("staff-credentials-message");
  if (!person || !requireOwner()) return;
  const login = $("staff-credentials-login").value.trim();
  const password = $("staff-credentials-password").value;
  if (login.length < 3) { setMsg(message, "Login kamida 3 ta belgidan iborat bo‘lishi kerak.", "err"); return; }
  if (!password) { setMsg(message, "Yangi parol majburiy maydon.", "err"); return; }

  setMsg(message, "Saqlanmoqda...");
  try {
    const saved = await api(`/Business/UpdateStaffCredentials/staff/${person.id}/credentials`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ login, password }),
    });
    Object.assign(person, savedToRow(saved));
    renderStaff();
    selectStaff(person);
    flash("Xodim login-paroli yangilandi. Xodim qayta kirishi kerak.");
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

// Maosh o'zgartirish
$("staff-salary-btn").addEventListener("click", () => {
  $("staff-salary-form").hidden = !$("staff-salary-form").hidden;
  if (!$("staff-salary-form").hidden) $("new-salary").focus();
});

$("salary-cancel").addEventListener("click", () => {
  $("staff-salary-form").hidden = true;
});

$("staff-salary-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = $("salary-message");
  const person = findStaffById(selectedStaffId);
  if (!person || !requireOwner()) return;
  const newSalary = moneyValue($("new-salary"));
  if (newSalary < 0) { setMsg(message, "Yangi oylik manfiy bo‘lishi mumkin emas.", "err"); return; }
  setMsg(message, "Saqlanmoqda...");
  try {
    const updated = await api(`/Business/UpdateStaffSalary/staff/${person.id}/salary`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ newSalary, reason: $("sal-reason").value.trim() || null }),
    });
    const idx = staff.indexOf(person);
    if (idx >= 0) staff[idx] = savedToRow(updated);
    event.target.hidden = true;
    renderStaff();
    selectStaff(staff[idx]);
    setMsg(message, "Maosh o‘zgartirildi.", "ok");
    flash("Maosh tarixga yozildi.");
  } catch (error) {
    setMsg(message, error.message, "err");
  }
});

// Ishdan bo'shatish / qayta faollashtirish
$("staff-fire-btn").addEventListener("click", async () => {
  const person = findStaffById(selectedStaffId);
  if (!person || !requireOwner()) return;
  const makeActive = person.isActive === false;
  const confirmed = window.confirm(
    makeActive ? "Bu xodimni qayta ishga olamanmi?" : "Bu xodimni ishdan bo‘shatib qo‘yamanmi?"
  );
  if (!confirmed) return;
  try {
    const updated = await api(`/Business/SetStaffActive/staff/${person.id}/active`, {
      method: "PUT",
      headers: { "X-Owner-Token": ownerToken },
      body: JSON.stringify({ isActive: makeActive }),
    });
    const idx = staff.indexOf(person);
    if (idx >= 0) staff[idx] = savedToRow(updated);
    renderStaff();
    selectStaff(staff[idx]);
    flash(makeActive ? "Xodim qayta faollashtirildi." : "Xodim ishdan bo‘shatildi.");
  } catch (error) {
    flash(error.message, true);
  }
});

// ---------- Boshlash: sessiyani tiklash ----------
const existingSession = loadSession();
if (existingSession && existingSession.token) enterWorkspace(existingSession, true);

// ======================= Jarvis — ovozli AI yordamchi (Admin) =======================
// Super Admin'dagi Jarvis bilan bir xil printsipda ishlaydi, lekin AI faqat
// shu biznesning (stollar, menyu, xodimlar, bugungi savdo) kontekstini ko'radi
// va buyruqlar faqat admin panel amallari bilan cheklangan.
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const canMic = typeof SpeechRec !== "undefined";
const canSpeak = typeof window.speechSynthesis !== "undefined";
const aiMsgEl = $("ai-message");
const aiChatEl = $("ai-messages");

let aiRecognition = null;
let aiListening = false;
let aiRecLang = "uz-UZ";
try { aiRecLang = localStorage.getItem("vk_ai_rec_lang") || "uz-UZ"; } catch { /* ignore */ }
let aiNoSpeechRetried = false;
let aiAlwaysListen = false; // Jarvis switch yoqilganmi (doimiy eshitish)
let aiSpeakingNow = false;  // Jarvis hozir ovoz chiqaryaptimi
let aiAlwaysErrors = 0;     // ketma-ket xatolar (cheksiz loop bo'lmasligi uchun)
let jarvisBusy = false;
let aiSpeakAbort = null;
let aiAudioEl = null;
let aiLastHeardCmd = "";    // so'nggi bajarilgan buyruq (takrorlanishni oldini olish)
let aiLastHeardAt = 0;
const aiLangBtn = $("ai-lang");

function aiLangLabel() { return aiRecLang.toLowerCase().startsWith("ru") ? "ru" : "uz"; }
if (aiLangBtn) {
  aiLangBtn.textContent = aiLangLabel();
  aiLangBtn.addEventListener("click", () => {
    aiRecLang = aiLangLabel() === "uz" ? "ru-RU" : "uz-UZ";
    try { localStorage.setItem("vk_ai_rec_lang", aiRecLang); } catch { /* ignore */ }
    aiLangBtn.textContent = aiLangLabel();
    if (aiMsgEl) setMsg(aiMsgEl, "Mikrofon tili: " + (aiLangLabel() === "uz" ? "o‘zbekcha (uz)" : "ruscha (ru)"), "");
    if (aiAlwaysListen && aiRecognition) { try { aiRecognition.stop(); } catch { /* onend qayta ishga tushiradi */ } }
  });
}

// Mikrofonga ruxsatni aniq so'raymiz (brauzer foydalanuvchi ish-harakatidan
// so'ng ruxsat olishi kerak). true — ruxsat bor; string — xato xabari.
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

// Chrome'da continuous=true ishonchsiz — continuous=false + onend qayta
// ishga tushirish ishlatiladi (super-admin'dagi bilan bir xil yondashuv).
function startAlwaysRecognition() {
  if (!aiAlwaysListen || !canMic || aiListening) return;
  aiRecognition = new SpeechRec();
  aiRecognition.lang = aiRecLang;
  aiRecognition.continuous = false;
  aiRecognition.interimResults = true;
  aiRecognition.maxAlternatives = 1;

  aiRecognition.onstart = () => {
    aiListening = true;
    aiAlwaysErrors = 0;
    updateJarvisUi();
  };

  aiRecognition.onresult = event => {
    let finalText = "", interimText = "";
    for (let i = 0; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interimText += r[0].transcript;
    }
    finalText = finalText.trim();
    if (!finalText && interimText.trim() && !aiSpeakingNow) {
      if (aiMsgEl) setMsg(aiMsgEl, "🔴 Eshtyapti: “" + interimText.trim() + "”", "");
      return;
    }
    if (!finalText || aiSpeakingNow) return;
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
        const toggle = $("jarvis-toggle");
        if (toggle) toggle.checked = false;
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

function jarvisShouldRun() {
  const toggle = document.getElementById("jarvis-toggle");
  return Boolean(toggle && toggle.checked && ownerToken && activeBusinessId);
}
// Jarvis javoblari har qanday bo'limda ko'rinishi uchun suzuvchi xabar (toast).
let jarvisToastTimer = null;
function jarvisToast(text, isError) {
  let current = "";
  try { current = sessionStorage.getItem(VIEW_STORAGE_KEY) || ""; } catch { /* ignore */ }
  if (current === "ai") return; // AI chatda allaqachon ko'rinadi
  let el = document.getElementById("jarvis-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "jarvis-toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.className = "jarvis-toast" + (isError ? " jarvis-toast--err" : "");
  el.style.display = "block";
  clearTimeout(jarvisToastTimer);
  jarvisToastTimer = setTimeout(() => { el.style.display = "none"; }, 4500);
}

function aiAddMessage(role, text) {
  if (!aiChatEl) return;
  const wrapEl = document.createElement("div");
  wrapEl.className = "ai-msg ai-msg--" + (role === "user" ? "user" : "bot");
  const head = document.createElement("div");
  head.className = "ai-msg__head";
  const label = document.createElement("span");
  label.className = "ai-msg__label";
  label.textContent = role === "user" ? "Siz" : "Jarvis";
  const stats = document.createElement("span");
  stats.className = "ai-msg__stats";
  stats.textContent = new Date().toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" });
  head.append(label, stats);
  const body = document.createElement("div");
  body.textContent = String(text || "");
  wrapEl.append(head, body);
  aiChatEl.append(wrapEl);
  aiChatEl.scrollTop = aiChatEl.scrollHeight;
}

// ---- Ovoz (TTS): Edge TTS backend proxy orqali, super-admin bilan bir xil ----
function selectedAiVoice(text) {
  const hasCyr = /[А-Яа-яЁё]/.test(String(text || ""));
  return "&voice=" + encodeURIComponent(hasCyr ? "ru-RU-SvetlanaNeural" : "uz-UZ-MadinaNeural");
}

function speechClean(text) {
  return String(text || "")
    .replace(/[*_`#>|]/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSpeechChunks(text, maxLen) {
  const clean = String(text || "").trim();
  if (clean.length <= maxLen) return clean ? [clean] : [];
  const words = clean.split(" ");
  const chunks = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxLen) {
      if (current) chunks.push(current.trim());
      current = w;
    } else {
      current = (current + " " + w).trim();
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}

function playAudioBlob(blob, signal) {
  return new Promise((resolve, reject) => {
    if (!aiAudioEl) aiAudioEl = new Audio();
    aiAudioEl.src = URL.createObjectURL(blob);
    const onEnd = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error("audio-play-error")); };
    const onAbort = () => { cleanup(); resolve(); };
    function cleanup() {
      aiAudioEl.removeEventListener("ended", onEnd);
      aiAudioEl.removeEventListener("error", onErr);
      aiAudioEl.removeEventListener("abort", onAbort);
      if (signal) signal.removeEventListener("abort", onAbort);
      try { URL.revokeObjectURL(aiAudioEl.src); } catch { /* ignore */ }
    }
    aiAudioEl.addEventListener("ended", onEnd);
    aiAudioEl.addEventListener("error", onErr);
    if (signal) {
      if (signal.aborted) { cleanup(); return resolve(); }
      signal.addEventListener("abort", onAbort);
    }
    aiAudioEl.play().catch(err => { cleanup(); reject(err); });
  });
}
async function aiSpeak(text) {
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
  updateJarvisUi();
  if (aiAlwaysListen && aiRecognition) {
    try { aiRecognition.onend = null; aiRecognition.stop(); } catch { /* ignore */ }
    aiListening = false;
  }
  if (canSpeak) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
  if (aiAudioEl) { try { aiAudioEl.pause(); } catch { /* ignore */ } }

  const chunks = splitSpeechChunks(clean, 800);
  const fetchChunk = async chunk => {
    const url = "/Query/SpeakOwner/speak-owner?businessId=" + encodeURIComponent(activeBusinessId) +
      "&text=" + encodeURIComponent(chunk) + selectedAiVoice(chunk);
    const doFetch = () => fetch(url, {
      headers: ownerToken
        ? { "Authorization": "Bearer " + ownerToken, "X-Owner-Token": ownerToken }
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
    // Zaxira: brauzer ovozi (speechSynthesis) — Edge TTS ishlamasa ham eshitadi
    if (canSpeak) {
      try {
        if (aiAudioEl) { try { aiAudioEl.pause(); } catch { /* ignore */ } }
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = "uz-UZ";
        utter.rate = 0.95;
        utter.pitch = 1;
        window.speechSynthesis.speak(utter);
      } catch { /* ignore */ }
    }
  } finally {
    aiSpeakingNow = false;
    updateJarvisUi();
    if (aiAlwaysListen) {
      setTimeout(() => { if (aiAlwaysListen && !aiListening && !aiSpeakingNow) startAlwaysRecognition(); }, 250);
    }
  }
}
// ---- AI konteksti: faqat SHU biznesning ma'lumotlari yig'iladi ----
async function buildOwnerJarvisContext() {
  const ctx = { businessId: Number(activeBusinessId), date: new Date().toISOString().slice(0, 10) };
  try {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    ctx.todaySummary = await api(
      `/Query/GetSummary/summary?businessId=${encodeURIComponent(activeBusinessId)}` +
      `&fromDate=${encodeURIComponent(from.toISOString())}&toDate=${encodeURIComponent(to.toISOString())}`);
  } catch { ctx.todaySummary = null; }
  try {
    const list = await api(`/Business/GetTables/${encodeURIComponent(activeBusinessId)}/tables`);
    ctx.tables = (list || []).map(t => ({ id: t.id, name: t.name, capacity: t.capacity, status: t.status, isActive: t.isActive }));
    ctx.tablesCount = ctx.tables.length;
  } catch { ctx.tables = []; }
  try {
    const list = await api(`/Product/GetByBusiness?businessId=${encodeURIComponent(activeBusinessId)}`);
    ctx.menu = (list || []).slice(0, 25).map(p => ({ id: p.id, name: p.name, price: p.price, unit: p.unit, stock: p.stockQuantity ?? p.stock }));
    ctx.menuCount = (list || []).length;
  } catch { ctx.menu = []; }
  try {
    const list = await api(`/Business/GetStaff/${encodeURIComponent(activeBusinessId)}/staff`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    ctx.staff = (list || []).map(s => ({ id: s.id, fullName: s.fullName, role: s.role, isActive: s.isActive, monthlySalary: s.monthlySalary }));
    ctx.staffCount = ctx.staff.length;
  } catch { ctx.staff = []; }
  return ctx;
}

// ---- Jarvis'ga matn yuborish (backend faqat owner token bilan) ----
async function askOwnerJarvis(text) {
  const res = await api("/Query/OwnerJarvisCommand/owner-jarvis", {
    method: "POST",
    headers: { "X-Owner-Token": ownerToken },
    body: JSON.stringify({ businessId: Number(activeBusinessId), text }),
  });
  return res;
}

// AI javobini panel amaliga aylantirish (super-admin'dagi executeJarvisAction'ning admin varianti)
function executeJarvisAction(res) {
  const action = String(res.action || "").toLowerCase();
  const view = String(res.view || "");
  if (action === "navigate" && view) {
    setOwnerView(view);
    flash("Bo'lim ochildi: " + view);
    return;
  }
  if (action === "open_form" && view) {
    const target = { "table-add": "table-add", "staff-add": "staff-add", "meals-add": "meals-add" }[view] || view;
    setOwnerView(target);
    flash("Forma ochildi: " + target);
    return;
  }
  aiAddMessage("bot", "Kechirasiz, bu buyruqni bajara olmadim.");
}
// ---- Buyruq/savolni to'liq ishlash: kontekst → AI → amal/javob ----
async function processOwnerJarvis(text) {
  if (!ownerToken || !activeBusinessId) {
    const msg = "Jarvis ishlashi uchun avval tizimga kiring.";
    if (aiMsgEl) setMsg(aiMsgEl, msg, "err");
    jarvisToast(msg, true);
    return;
  }
  if (jarvisBusy) return;
  jarvisBusy = true;
  if (aiMsgEl) setMsg(aiMsgEl, "Jarvis o'ylayapti...", "");
  try {
    const ctx = await buildOwnerJarvisContext();
    const res = await askOwnerJarvis(text);
    const kind = String(res.kind || "answer").toLowerCase();
    if (kind === "action" && res.action) {
      executeJarvisAction(res);
      const acted = "✅ Bajarildi: " + (res.view || res.action);
      if (aiMsgEl) setMsg(aiMsgEl, acted, "ok");
      aiSpeak("Bajarildi.");
    } else {
      const answer = String(res.answer || "").trim() || "Javob topilmadi.";
      aiAddMessage("bot", answer);
      if (aiMsgEl) setMsg(aiMsgEl, answer, "");
      aiSpeak(answer);
    }
  } catch (error) {
    const msg = "Jarvis xatosi: " + (error && error.message ? error.message : "noma'lum");
    if (aiMsgEl) setMsg(aiMsgEl, msg, "err");
    jarvisToast(msg, true);
  } finally {
    jarvisBusy = false;
  }
}

// Jarvis switch (doimiy eshitish) — pastki o'ng burchakdagi
document.getElementById("jarvis-toggle").addEventListener("change", async event => {
  const sessionReady = Boolean(ownerToken && activeBusinessId);
  if (!sessionReady) {
    event.target.checked = false;
    const msg = "Jarvisni yoqish uchun avval tizimga kiring.";
    if (aiMsgEl) setMsg(aiMsgEl, msg, "err");
    jarvisToast(msg, true);
    return;
  }
  // Holatni saqlaymiz — sahifa yangilanganda ham o'zgarishsiz qoladi
  try { localStorage.setItem(JARVIS_KEY, event.target.checked ? "1" : "0"); } catch { /* ignore */ }
  if (event.target.checked) await startAlwaysListen();
  else stopAlwaysListen();
});

// Doimiy eshitishdan kelgan matn: ko'p hollarda "jarvis"/"hey jarvis" prefiksi
// olib tashlanadi (super-admin'dagidek), keyin buyruq/savol sifatida yuboriladi.
function handleAlwaysHeard(rawText) {
  const text = String(rawText || "").replace(/^(hey\s+)?jarvis[,!.]?\s*/i, "").trim();
  const finalText = text || String(rawText || "").trim();
  if (!finalText) return;
  aiAddMessage("user", finalText);
  processOwnerJarvis(finalText);
}

// Bir martalik mikrofon (AI bo'limidagi 🎤 tugmasi)
function startSingleRecognition() {
  if (!canMic) {
    if (aiMsgEl) setMsg(aiMsgEl, "Bu brauzer mikrofonni qo‘llab-quvvatlamaydi. Chrome yoki Edge’dan foydalaning.", "err");
    return;
  }
  if (aiListening) return;
  const single = new SpeechRec();
  single.lang = aiRecLang;
  single.continuous = false;
  single.interimResults = true;
  single.maxAlternatives = 1;
  let gotFinal = false;
  single.onstart = () => {
    aiListening = true;
    if (aiMsgEl) setMsg(aiMsgEl, "🔴 Eshtyapti... gapiring.", "");
  };
  single.onresult = event => {
    let finalText = "", interimText = "";
    for (let i = 0; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interimText += r[0].transcript;
    }
    finalText = finalText.trim();
    if (!finalText && interimText.trim() && !aiSpeakingNow) {
      if (aiMsgEl) setMsg(aiMsgEl, "🔴 Eshtyapti: “" + interimText.trim() + "”", "");
      return;
    }
    if (!finalText) return;
    gotFinal = true;
    aiAddMessage("user", finalText);
    processOwnerJarvis(finalText);
  };
  single.onerror = event => {
    const code = event && event.error ? String(event.error) : "";
    if (/language-not-supported/i.test(code) && aiLangLabel() !== "ru") {
      aiRecLang = "ru-RU";
      try { localStorage.setItem("vk_ai_rec_lang", aiRecLang); } catch { /* ignore */ }
      if (aiLangBtn) aiLangBtn.textContent = aiLangLabel();
      return;
    }
    if (/not-allowed|permission|denied|audio-capture|service-not-allowed/i.test(code)) {
      if (aiMsgEl) setMsg(aiMsgEl, "Mikrofon ishlamadi: ruxsat berilmagan yoki mikrofon topilmadi.", "err");
      return;
    }
    if (/no-speech/i.test(code)) {
      if (aiMsgEl) setMsg(aiMsgEl, "Gap aniqlanmadi — yana bir bor urinib ko‘ring.", "");
      return;
    }
    if (aiMsgEl) setMsg(aiMsgEl, "Mikrofon xatosi: " + (code || "noma'lum"), "err");
  };
  single.onend = () => {
    aiListening = false;
    if (!gotFinal && aiMsgEl && !aiSpeakingNow) {
      // hech narsa tanilmagan bo'lsa — holat toza qoladi
    }
  };
  try { single.start(); }
  catch { if (aiMsgEl) setMsg(aiMsgEl, "Mikrofonni ishga tushirib bo‘lmadi. Qayta urinib ko‘ring.", "err"); }
}
// AI bo'limi tugmalari: mikrofon, yuborish, Enter
$("ai-mic").addEventListener("click", startSingleRecognition);
$("ai-send").addEventListener("click", () => {
  const input = $("ai-input");
  const text = (input.value || "").trim();
  if (!text) { if (aiMsgEl) setMsg(aiMsgEl, "Savol yoki buyruq yozing.", "err"); return; }
  input.value = "";
  aiAddMessage("user", text);
  processOwnerJarvis(text);
});
$("ai-input").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("ai-send").click();
  }
});

// Chatga boshlang'ich salom xabari
if (aiChatEl && !aiChatEl.children.length) {
  aiAddMessage("bot",
    "Salom! Men Jarvis — sizning yordamchingizman. Ovozli buyruqlar uchun pastdagi Jarvis switchni yoqing yoki 🎤 ni bosing. " +
    "Masalan: “stollarni och”, “yangi xodim qo‘sh”, “bugun qancha savdo bo‘ldi?”");
}
// ---------- Bronlar (admin panel) ----------
let selectedReservationTableId = null;

function setupReservations() {
  const form = $("reservation-form");
  const dateInput = $("res-date");
  const guestsInput = $("res-guests");
  const chips = $("available-tables");
  const message = $("reservation-message");
  const listBody = $("reservation-list");
  if (!form) return;
  form.hidden = activeRole === "waiter";

  dateInput.addEventListener("change", async () => {
    const date = dateInput.value;
    if (!date) return;
    selectedReservationTableId = null;
    chips.innerHTML = "";
    listBody.innerHTML = "";
    message.textContent = "";
    await loadAvailableAndReservations(Number(activeBusinessId), date, Number(guestsInput.value || 1));
  });

  guestsInput.addEventListener("change", async () => {
    const date = dateInput.value;
    if (!date) return;
    selectedReservationTableId = null;
    chips.innerHTML = "";
    await loadAvailableAndReservations(Number(activeBusinessId), date, Number(guestsInput.value || 1));
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!requireOwner()) return;
    const date = dateInput.value;
    const guests = Number(guestsInput.value || 1);
    const name = $("res-name") ? $("res-name").value.trim() : "";
    const phone = $("res-phone") ? $("res-phone").value.trim() : "";
    const start = $("res-start") ? ($("res-start").value || null) : null;
    const end = $("res-end") ? ($("res-end").value || null) : null;
    if (!date) { setMsg(message, "Sanani tanlang.", "err"); return; }
    if (!name) { setMsg(message, "Ism majburiy.", "err"); return; }
    if (!phone) { setMsg(message, "Telefon raqami majburiy.", "err"); return; }
    if (!selectedReservationTableId) { setMsg(message, "Avval bo'sh stollardan birini tanlang.", "err"); return; }

    message.textContent = "Bron yaratilmoqda...";
    try {
      await api("/Reservation/Create/create", {
        method: "POST",
        headers: { "X-Owner-Token": ownerToken },
        body: JSON.stringify({
          businessId: Number(activeBusinessId),
          tableId: selectedReservationTableId,
          bookingDate: date,
          startTime: start,
          endTime: end,
          customerName: name,
          customerPhone: phone,
          guestCount: guests,
        }),
      });
      if ($("res-guests")) $("res-guests").value = guests;
      selectedReservationTableId = null;
      if (chips) chips.innerHTML = "";
      message.textContent = "Bron yaratildi.";
      await loadAvailableAndReservations(Number(activeBusinessId), date, guests);
    } catch (error) {
      message.textContent = "Bronni yaratib bo'lmadi: " + error.message;
    }
  });
}

async function loadAvailableAndReservations(businessId, date, guests) {
  const chips = $("available-tables");
  const listBody = $("reservation-list");
  const message = $("reservation-message");
  try {
    const tables = await api(`/Reservation/GetAvailable/available?businessId=${encodeURIComponent(businessId)}&date=${encodeURIComponent(date)}&guests=${encodeURIComponent(guests)}`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    renderAvailableTables(tables || []);
  } catch (error) {
    chips.innerHTML = `<span style="color:var(--red)">${error.message}</span>`;
  }
  try {
    const list = await api(`/Reservation/GetList/list/${encodeURIComponent(businessId)}?bookingDate=${encodeURIComponent(date)}`, {
      headers: { "X-Owner-Token": ownerToken },
    });
    renderReservations(list || []);
  } catch (error) {
    message.textContent = "Bronlar ro'yxatini yuklab bo'lmadi: " + error.message;
  }
}

function renderAvailableTables(tables) {
  const chips = $("available-tables");
  if (!chips) return;
  chips.innerHTML = "";
  if (!tables.length) {
    chips.innerHTML = "<span style='color:var(--muted);font-size:0.9rem'>Bu sanada mavjud bo'sh stol yo'q.</span>";
    return;
  }
  tables.forEach(t => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = `${t.name} (${t.capacity} kishi)`;
    btn.title = `Sig'imi: ${t.capacity}`;
    btn.addEventListener("click", () => {
      document.querySelectorAll("#available-tables .chip").forEach(c => c.classList.remove("chip--active"));
      btn.classList.add("chip--active");
      selectedReservationTableId = t.id;
    });
    chips.appendChild(btn);
  });
}

function renderReservations(list) {
  const body = $("reservation-list");
  if (!body) return;
  body.innerHTML = "";
  if (!list.length) {
    body.innerHTML = "<tr><td colspan=\"7\" style=\"text-align:center;color:var(--muted)\">Bu sana uchun bronlar yo'q.</td></tr>";
    return;
  }
  const statusText = { 0: "Kutilmoqda", 1: "Keldi", 2: "Yopilgan", 3: "Bekor" };
  const statusColor = { 0: "#1e7a55", 1: "#1e7a55", 2: "#b3771f", 3: "#bb3a30" };
  const canCloseArrived = ["restaurant-admin", "manager", "waiter"].includes(activeRole);
  const todayUz = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  list.forEach(r => {
    const tr = document.createElement("tr");
    const st = Number(r.status ?? 0);
    const closeButton = canCloseArrived && st === 1 &&
      String(r.bookingDate).slice(0, 10) === todayUz
      ? `<button class="btn btn-ghost btn-sm" type="button" data-reservation-close data-table-id="${r.tableId}">Yopish</button>`
      : "";
    tr.innerHTML = `<td>${fmtDate(r.bookingDate)}</td><td>${esc(r.tableName)}</td><td>${esc(r.customerName || "—")}</td><td>${esc(r.customerPhone || "—")}</td><td>${r.guestCount ?? "—"}</td><td style="letter-spacing:2px;font-family:monospace">${esc(r.code)}</td><td><span style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;color:${statusColor[st] ?? '#667085'}">${statusText[st] ?? st}</span>${closeButton}</td>`;
    body.appendChild(tr);
  });

  body.querySelectorAll("[data-reservation-close]").forEach(button => {
    button.addEventListener("click", async () => {
      if (!confirm("Kelgan bron yopilib, stol bo'shatilsinmi?")) return;
      const tableId = button.dataset.tableId;
      button.disabled = true;
      try {
        await api(`/Business/UpdateTableStatus/tables/${encodeURIComponent(tableId)}/status`, {
          method: "PUT",
          headers: { "X-Owner-Token": ownerToken },
          body: JSON.stringify({ status: 0 }),
        });
        await loadTablesFromApi();
        await loadAvailableAndReservations(
          Number(activeBusinessId),
          $("res-date").value,
          Number($("res-guests").value || 1));
        flash("Kelgan bron yopildi, stol bo'shatildi.");
      } catch (error) {
        flash("Bronni yopib bo'lmadi: " + error.message, true);
        button.disabled = false;
      }
    });
  });
}
