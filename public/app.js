// KiyimBor — do'kon sahifasi
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  token: localStorage.getItem("kb_token") || "",
  user: JSON.parse(localStorage.getItem("kb_user") || "null"),
  products: [],
  orders: [],
  cart: JSON.parse(localStorage.getItem("kb_cart") || "[]"), // [{productId, qty}]
  filter: "all",
  sort: "new",
  current: null, // ochiq mahsulot
};

// ---------- Yordamchilar ----------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => Number(n || 0).toLocaleString("ru-RU").replace(/,/g, " ") + " so'm";
const fmtPhone = (p) => {
  const d = String(p || "");
  return d.length === 12 ? `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : "+" + d;
};
const fmtDate = (t) =>
  new Date(t).toLocaleString("uz-UZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const isOwner = () => state.user?.role === "owner";

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

async function api(path, opts = {}) {
  const res = await fetch("/api/" + path, {
    method: opts.method || "GET",
    headers: {
      "content-type": "application/json",
      ...(state.token ? { authorization: "Bearer " + state.token } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401 && state.token && !path.startsWith("login")) {
    logout();
    throw new Error("Iltimos, qaytadan kiring");
  }
  if (!res.ok) throw new Error(data.error || "Xatolik yuz berdi");
  return data;
}

// ---------- Kirish / ro'yxatdan o'tish ----------
function setSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem("kb_token", token);
  localStorage.setItem("kb_user", JSON.stringify(user));
}
function logout() {
  state.token = "";
  state.user = null;
  localStorage.removeItem("kb_token");
  localStorage.removeItem("kb_user");
  closeAll();
  showAuth();
}

$$(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("active", x === b));
    $("#loginForm").hidden = b.dataset.tab !== "login";
    $("#registerForm").hidden = b.dataset.tab !== "register";
  })
);

function bindAuthForm(form, path) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $(".form-error", form);
    const btn = $("button[type=submit]", form);
    err.hidden = true;
    btn.disabled = true;
    try {
      const data = await api(path, { method: "POST", body: Object.fromEntries(new FormData(form)) });
      setSession(data.token, data.user);
      form.reset();
      startApp();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}
bindAuthForm($("#loginForm"), "login");
bindAuthForm($("#registerForm"), "register");

function showAuth() {
  $("#app").hidden = true;
  $("#auth").hidden = false;
}

async function startApp() {
  $("#auth").hidden = true;
  $("#app").hidden = false;
  document.body.classList.toggle("is-owner", isOwner());
  document.body.classList.toggle("is-user", !isOwner());
  const first = isOwner() ? "Samir" : state.user.name.split(" ")[0];
  $("#whoami").textContent = first;
  $("#avatar").textContent = first[0].toUpperCase();
  $("#heroTitle").textContent = isOwner() ? `Salom, ${first}! Do'koningiz onlayn ishlayapti` : "Bolalar va butun oila uchun kiyimlar";
  $("#heroSub").textContent = isOwner()
    ? "Yangi mahsulot qo'ying va kelgan zakazlarni shu yerdan kuzating."
    : "Yoqqanini tanlang, zakaz bering — qolganini biz qilamiz.";
  $("#heroBtn").firstChild.textContent = isOwner() ? "Mahsulot qo'yish " : "Xaridni boshlash ";
  updateCartBadge();
  route();
  loadProducts();
  if (isOwner()) loadOrders(false);
}

// ---------- Sahifalar (hash) ----------
function route() {
  const onOrders = location.hash === "#/zakazlar";
  $("#shopView").hidden = onOrders;
  $("#ordersView").hidden = !onOrders;
  if (onOrders) {
    $("#ordersTitle").textContent = isOwner() ? "Zakazlar" : "Mening zakazlarim";
    loadOrders(true);
  }
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === (onOrders ? "orders" : "shop")));
  window.scrollTo(0, 0);
}
$("#heroBtn").addEventListener("click", () => {
  if (isOwner()) openAddProduct();
  else $("#catalog").scrollIntoView({ behavior: "smooth" });
});
window.addEventListener("hashchange", () => state.user && route());

// ---------- Mahsulotlar ----------
async function loadProducts() {
  const grid = $("#productGrid");
  if (!state.products.length) grid.innerHTML = '<div class="skeleton"></div>'.repeat(8);
  try {
    const { products } = await api("products");
    state.products = products;
    // savatdan o'chirilgan mahsulotlarni olib tashlash
    state.cart = state.cart.filter((c) => products.some((p) => p.id === c.productId));
    saveCart();
    renderProducts();
  } catch (ex) {
    grid.innerHTML = "";
    toast(ex.message);
  }
}

function renderProducts() {
  const q = $("#search").value.trim().toLowerCase();
  const list = state.products.filter((p) => !q || (p.name + " " + p.desc).toLowerCase().includes(q));
  if (state.sort === "cheap") list.sort((a, b) => a.price - b.price);
  else if (state.sort === "expensive") list.sort((a, b) => b.price - a.price);
  $("#productCount").textContent = list.length ? list.length + " ta mahsulot" : "";
  const week = Date.now() - 7 * 864e5;
  $("#productGrid").innerHTML = list
    .map(
      (p) => `
      <article class="card" data-id="${p.id}">
        <div class="card-img">
          <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" />
          ${p.createdAt > week ? `<span class="tag-new">Yangi</span>` : ""}
        </div>
        <div class="card-body">
          <div class="price">${money(p.price)}</div>
          <div class="card-name">${esc(p.name)}</div>
          ${
            isOwner()
              ? `<button class="card-btn ghost" data-act="open">Batafsil</button>`
              : `<button class="card-btn" data-act="add"><svg><use href="#i-cart"/></svg>Savatga</button>`
          }
        </div>
      </article>`
    )
    .join("");
  const empty = $("#productEmpty");
  empty.hidden = list.length > 0;
  empty.innerHTML =
    `<span class="empty-ico"><svg><use href="#i-${q ? "search" : "shirt"}"/></svg></span>` +
    (q
      ? `<b>Hech narsa topilmadi</b>Boshqa so'z bilan qidirib ko'ring`
      : isOwner()
      ? `<b>Hali mahsulot yo'q</b>«Mahsulot qo'yish» tugmasini bosing`
      : `<b>Hali mahsulot yo'q</b>Tez orada yangi kiyimlar qo'yiladi`);
}
$("#sortChips").addEventListener("click", (e) => {
  const c = e.target.closest(".chip");
  if (!c) return;
  state.sort = c.dataset.sort;
  $$(".chip", $("#sortChips")).forEach((x) => x.classList.toggle("active", x === c));
  renderProducts();
});
$("#search").addEventListener("input", () => {
  if (location.hash === "#/zakazlar") location.hash = "#/";
  renderProducts();
});

$("#productGrid").addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  const p = state.products.find((x) => x.id === card.dataset.id);
  if (e.target.closest("[data-act=add]")) {
    addToCart(p.id, 1);
    return;
  }
  openProduct(p);
});

function openProduct(p) {
  state.current = p;
  $("#pmImg").src = p.image;
  $("#pmImg").alt = p.name;
  $("#pmName").textContent = p.name;
  $("#pmPrice").textContent = money(p.price);
  $("#pmDesc").textContent = p.desc || "";
  $("#pmQty").textContent = "1";
  openModal("#productModal");
}
$$("#productModal [data-q]").forEach((b) =>
  b.addEventListener("click", () => {
    const el = $("#pmQty");
    el.textContent = Math.min(99, Math.max(1, +el.textContent + +b.dataset.q));
  })
);
$("#pmAdd").addEventListener("click", () => {
  addToCart(state.current.id, +$("#pmQty").textContent);
  closeAll();
});
$("#pmDelete").addEventListener("click", async () => {
  if (!confirm(`«${state.current.name}» o'chirilsinmi?`)) return;
  try {
    await api("products/" + state.current.id, { method: "DELETE" });
    state.products = state.products.filter((p) => p.id !== state.current.id);
    renderProducts();
    closeAll();
    toast("Mahsulot o'chirildi");
  } catch (ex) {
    toast(ex.message);
  }
});

// ---------- Mahsulot qo'yish ----------
let pickedImage = "";
function openAddProduct() {
  $("#addForm").reset();
  pickedImage = "";
  $("#dropPreview").hidden = true;
  $("#dropText").hidden = false;
  $(".form-error", $("#addForm")).hidden = true;
  openModal("#addModal");
}
$$(".js-add-product").forEach((b) => b.addEventListener("click", openAddProduct));

// Rasmni kichraytirib JPEG qilish (tez yuklanishi uchun)
function shrinkImage(file, max = 1200) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Bu faylni rasm sifatida ochib bo'lmadi"));
    img.src = URL.createObjectURL(file);
  });
}
async function pickFile(file) {
  if (!file || !file.type.startsWith("image/")) return toast("Iltimos, rasm tanlang");
  try {
    pickedImage = await shrinkImage(file);
    $("#dropPreview").src = pickedImage;
    $("#dropPreview").hidden = false;
    $("#dropText").hidden = true;
  } catch (ex) {
    toast(ex.message);
  }
}
const drop = $("#drop");
$("input[type=file]", drop).addEventListener("change", (e) => pickFile(e.target.files[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  pickFile(e.dataTransfer.files[0]);
});
// narxni yozganda bo'sh joy bilan ajratish: 150000 -> 150 000
$("#addForm [name=price]").addEventListener("input", (e) => {
  const d = e.target.value.replace(/\D/g, "").slice(0, 12);
  e.target.value = d ? Number(d).toLocaleString("ru-RU").replace(/,/g, " ") : "";
});

$("#addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const err = $(".form-error", form);
  const btn = $("button[type=submit]", form);
  err.hidden = true;
  if (!pickedImage) {
    err.textContent = "Rasm qo'ying";
    err.hidden = false;
    return;
  }
  const f = new FormData(form);
  btn.disabled = true;
  btn.textContent = "Yuklanmoqda...";
  try {
    const { product } = await api("products", {
      method: "POST",
      body: { name: f.get("name"), desc: f.get("desc"), price: f.get("price"), image: pickedImage },
    });
    state.products.unshift(product);
    renderProducts();
    closeAll();
    toast("Mahsulot saytga qo'yildi ✓");
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Saytga qo'yish";
  }
});

// ---------- Savat ----------
function saveCart() {
  localStorage.setItem("kb_cart", JSON.stringify(state.cart));
  updateCartBadge();
}
function updateCartBadge() {
  const n = state.cart.reduce((s, c) => s + c.qty, 0);
  $$(".js-cart-badge").forEach((b) => {
    b.textContent = n;
    b.hidden = !n;
  });
}
function addToCart(productId, qty) {
  const line = state.cart.find((c) => c.productId === productId);
  if (line) line.qty = Math.min(99, line.qty + qty);
  else state.cart.push({ productId, qty });
  saveCart();
  toast("Savatga qo'shildi");
}
function renderCart() {
  const lines = state.cart
    .map((c) => ({ ...c, p: state.products.find((p) => p.id === c.productId) }))
    .filter((c) => c.p);
  const total = lines.reduce((s, c) => s + c.p.price * c.qty, 0);
  $("#cartList").innerHTML = lines.length
    ? lines
        .map(
          (c) => `
      <div class="line" data-id="${c.productId}">
        <img src="${esc(c.p.image)}" alt="" />
        <div class="line-info">
          <div class="line-name">${esc(c.p.name)}</div>
          <div class="line-sub">${money(c.p.price)}</div>
          <div class="qty sm"><button data-q="-1">−</button><span>${c.qty}</span><button data-q="1">+</button></div>
        </div>
        <button class="line-del" title="Olib tashlash"><svg><use href="#i-trash"/></svg></button>
      </div>`
        )
        .join("")
    : `<div class="empty"><b>Savat bo'sh</b>Yoqqan kiyimni savatga qo'shing</div>`;
  $("#cartTotal").textContent = money(total);
  $("#cartFoot").hidden = !lines.length;
}
$$(".js-cart").forEach((b) => b.addEventListener("click", openCart));
function openCart() {
  renderCart();
  $("#cartError").hidden = true;
  openModal("#cartDrawer");
}
$("#cartList").addEventListener("click", (e) => {
  const row = e.target.closest(".line");
  if (!row) return;
  const line = state.cart.find((c) => c.productId === row.dataset.id);
  const q = e.target.closest("[data-q]");
  if (q) line.qty = Math.min(99, Math.max(1, line.qty + +q.dataset.q));
  else if (e.target.closest(".line-del")) state.cart = state.cart.filter((c) => c !== line);
  else return;
  saveCart();
  renderCart();
});
$("#checkoutBtn").addEventListener("click", async () => {
  const btn = $("#checkoutBtn");
  const err = $("#cartError");
  err.hidden = true;
  btn.disabled = true;
  btn.textContent = "Yuborilmoqda...";
  try {
    await api("orders", { method: "POST", body: { items: state.cart, note: $("#cartNote").value } });
    state.cart = [];
    $("#cartNote").value = "";
    saveCart();
    closeAll();
    toast("Zakazingiz qabul qilindi! Tez orada qo'ng'iroq qilamiz ✓");
    location.hash = "#/zakazlar";
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Zakaz berish";
  }
});

// ---------- Zakazlar ----------
async function loadOrders(render) {
  const grid = $("#ordersGrid");
  if (render && !state.orders.length) grid.innerHTML = '<div class="skeleton" style="aspect-ratio:2/1"></div>'.repeat(3);
  try {
    const { orders } = await api("orders");
    state.orders = orders;
    updateOrdersBadge();
    if (render || location.hash === "#/zakazlar") renderOrders();
  } catch (ex) {
    grid.innerHTML = "";
    toast(ex.message);
  }
}
function updateOrdersBadge() {
  const n = state.orders.filter((o) => o.status !== "bajarildi").length;
  $$(".js-orders-badge").forEach((b) => {
    b.textContent = n;
    b.hidden = !n;
  });
  const done = state.orders.filter((o) => o.status === "bajarildi");
  $("#stWait").textContent = n;
  $("#stDone").textContent = done.length;
  $("#stSum").textContent = money(done.reduce((s, o) => s + o.total, 0));
}
const statusLabel = (s) => (s === "bajarildi" ? "Bajarildi" : "Bajarilmadi");

function renderOrders() {
  const list = state.orders.filter((o) => state.filter === "all" || o.status === state.filter);
  $("#ordersGrid").innerHTML = list
    .map((o) => {
      const count = o.items.reduce((s, i) => s + i.qty, 0);
      const imgs = o.items.slice(0, 4).map((i) => `<img src="${esc(i.image)}" alt="" />`).join("");
      const more = o.items.length > 4 ? `<span class="more">+${o.items.length - 4}</span>` : "";
      return `
      <article class="ocard ${o.status !== "bajarildi" && isOwner() ? "new" : ""}" data-id="${o.id}">
        <div class="ocard-top">
          ${isOwner() ? `<span class="avatar">${esc(o.name.trim()[0] || "?").toUpperCase()}</span>` : ""}
          <div class="ocard-who">
            <div class="ocard-name">${isOwner() ? esc(o.name) : "Zakaz #" + o.id.slice(-5).toUpperCase()}</div>
            ${isOwner() ? `<div class="ocard-phone">${fmtPhone(o.phone)}</div>` : ""}
            <div class="ocard-date">${fmtDate(o.createdAt)}</div>
          </div>
          <span class="status ${o.status}">${statusLabel(o.status)}</span>
        </div>
        <div class="thumbs">${imgs}${more}</div>
        <div class="ocard-bottom"><span>${count} dona mahsulot</span><b>${money(o.total)}</b></div>
      </article>`;
    })
    .join("");
  const empty = $("#ordersEmpty");
  empty.hidden = list.length > 0;
  empty.innerHTML =
    `<span class="empty-ico"><svg><use href="#i-box"/></svg></span>` +
    (isOwner()
      ? `<b>Zakaz yo'q</b>Yangi zakaz kelsa shu yerda chiqadi`
      : `<b>Siz hali zakaz bermagansiz</b><a href="#/" class="link">Xarid qilishni boshlash →</a>`);
}
$("#orderFilters").addEventListener("click", (e) => {
  const c = e.target.closest(".chip");
  if (!c) return;
  state.filter = c.dataset.f;
  $$(".chip", $("#orderFilters")).forEach((x) => x.classList.toggle("active", x === c));
  renderOrders();
});
$("#ordersGrid").addEventListener("click", (e) => {
  const card = e.target.closest(".ocard");
  if (card) openOrder(state.orders.find((o) => o.id === card.dataset.id));
});

function openOrder(o) {
  const count = o.items.reduce((s, i) => s + i.qty, 0);
  $("#orderBody").innerHTML = `
    <div class="od" data-id="${o.id}">
      <h3>${isOwner() ? esc(o.name) : "Zakaz #" + o.id.slice(-5).toUpperCase()}</h3>
      <div class="od-meta">${fmtDate(o.createdAt)} · ${count} dona · <span class="status ${o.status}">${statusLabel(o.status)}</span></div>
      ${
        isOwner()
          ? `<div class="od-phone">
              <svg><use href="#i-phone"/></svg>
              <a href="tel:+${esc(o.phone)}">${fmtPhone(o.phone)}</a>
              <a class="call" href="tel:+${esc(o.phone)}">Qo'ng'iroq</a>
            </div>`
          : ""
      }
      ${o.note ? `<div class="od-note"><b>Izoh:</b> ${esc(o.note)}</div>` : ""}
      <div>
        ${o.items
          .map(
            (i) => `
          <div class="line">
            <img src="${esc(i.image)}" alt="" />
            <div class="line-info">
              <div class="line-name">${esc(i.name)}</div>
              <div class="line-sub">${money(i.price)} × ${i.qty} = <b>${money(i.price * i.qty)}</b></div>
            </div>
            <span class="line-qty">${i.qty} ta</span>
          </div>`
          )
          .join("")}
      </div>
      <div class="od-total"><span>Jami:</span><b>${money(o.total)}</b></div>
      ${
        isOwner()
          ? `<div class="od-actions">
              <button class="done ${o.status === "bajarildi" ? "on" : ""}" data-s="bajarildi"><svg><use href="#i-check"/></svg>Bajarildi</button>
              <button class="notdone ${o.status !== "bajarildi" ? "on" : ""}" data-s="bajarilmadi"><svg><use href="#i-x"/></svg>Bajarilmadi</button>
            </div>
            <button class="od-del">Zakazni butunlay o'chirish</button>`
          : ""
      }
    </div>`;
  openModal("#orderModal");
}

$("#orderBody").addEventListener("click", async (e) => {
  const box = e.target.closest(".od");
  if (!box) return;
  const o = state.orders.find((x) => x.id === box.dataset.id);
  const sBtn = e.target.closest("[data-s]");
  try {
    if (sBtn) {
      if (o.status === sBtn.dataset.s) return;
      const { order } = await api("orders/" + o.id, { method: "PATCH", body: { status: sBtn.dataset.s } });
      Object.assign(o, order);
      updateOrdersBadge();
      renderOrders();
      openOrder(o);
      toast(order.status === "bajarildi" ? "Bajarildi deb belgilandi ✓" : "Bajarilmadi deb belgilandi");
    } else if (e.target.closest(".od-del")) {
      if (!confirm("Bu zakaz butunlay o'chirilsinmi?")) return;
      await api("orders/" + o.id, { method: "DELETE" });
      state.orders = state.orders.filter((x) => x !== o);
      updateOrdersBadge();
      renderOrders();
      closeAll();
      toast("Zakaz o'chirildi");
    }
  } catch (ex) {
    toast(ex.message);
  }
});

// ---------- Oynalarni ochish/yopish ----------
function openModal(sel) {
  closeAll();
  $("#overlay").hidden = false;
  $(sel).hidden = false;
  document.body.style.overflow = "hidden";
}
function closeAll() {
  $$(".modal, .drawer").forEach((m) => (m.hidden = true));
  $("#overlay").hidden = true;
  document.body.style.overflow = "";
}
$("#overlay").addEventListener("click", closeAll);
$$("[data-close]").forEach((b) => b.addEventListener("click", closeAll));
document.addEventListener("keydown", (e) => e.key === "Escape" && closeAll());
$$(".js-logout").forEach((b) => b.addEventListener("click", () => confirm("Hisobdan chiqasizmi?") && logout()));

// Egasi uchun: har 30 soniyada yangi zakazlarni tekshirish
setInterval(() => {
  if (isOwner() && !document.hidden) loadOrders(false);
}, 30000);

// ---------- Boshlash ----------
$("#year").textContent = new Date().getFullYear();
if (state.token && state.user) {
  startApp();
  api("me").catch(() => {}); // token eskirgan bo'lsa chiqarib yuboradi
} else {
  showAuth();
}
