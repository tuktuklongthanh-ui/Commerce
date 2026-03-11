/* global window, document, localStorage, alert */
(() => {
  const CART_KEY = "ivsc_cart";
  const USERS_KEY = "ivsc_users";
  const SESSION_KEY = "ivsc_session";
  const ORDERS_KEY = "ivsc_orders";

  const formatCurrency = (value) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);

  const formatDate = (value) =>
    new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  const getCatalog = () => (Array.isArray(window.IVSC_CATALOG) ? window.IVSC_CATALOG : []);
  const getProduct = (id) => getCatalog().find((product) => product.id === id);

  const readJSON = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  const writeJSON = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  const getCart = () => {
    const cart = readJSON(CART_KEY, []);
    return Array.isArray(cart) ? cart : [];
  };

  const setCart = (cart) => writeJSON(CART_KEY, cart);

  const getUsers = () => {
    const users = readJSON(USERS_KEY, []);
    return Array.isArray(users) ? users : [];
  };

  const setUsers = (users) => writeJSON(USERS_KEY, users);

  const getOrders = () => {
    const orders = readJSON(ORDERS_KEY, []);
    return Array.isArray(orders) ? orders : [];
  };

  const setOrders = (orders) => writeJSON(ORDERS_KEY, orders);

  const getSession = () => readJSON(SESSION_KEY, null);
  const setSession = (session) => writeJSON(SESSION_KEY, session);
  const clearSession = () => localStorage.removeItem(SESSION_KEY);

  const countItems = (cart) => cart.reduce((sum, item) => sum + (item.qty || 0), 0);

  const deriveDisplayName = (email) => {
    const localPart = String(email || "").split("@")[0] || "shopper";
    return localPart
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  };

  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const getCurrentUser = () => {
    const session = getSession();
    if (!session?.email) return null;
    return getUsers().find((user) => user.email === session.email) || null;
  };

  const upsertUser = (profile) => {
    const users = getUsers();
    const nextUser = {
      email: String(profile.email || "").trim().toLowerCase(),
      name: String(profile.name || "").trim() || deriveDisplayName(profile.email),
      phone: String(profile.phone || "").trim(),
      address: String(profile.address || "").trim(),
      createdAt: profile.createdAt || new Date().toISOString(),
    };
    const index = users.findIndex((user) => user.email === nextUser.email);
    if (index >= 0) {
      users[index] = { ...users[index], ...nextUser };
    } else {
      users.push(nextUser);
    }
    setUsers(users);
    return users[index >= 0 ? index : users.length - 1];
  };

  const signInUser = (email) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail) return null;
    const user = upsertUser({ email: normalizedEmail });
    setSession({ email: normalizedEmail, signedInAt: new Date().toISOString() });
    return user;
  };

  const getUserOrders = (email) =>
    getOrders().filter((order) => order.userEmail === String(email || "").trim().toLowerCase());

  const getCartRows = (cart = getCart()) =>
    cart
      .map((item) => {
        const product = getProduct(item.id);
        if (!product) return null;
        const qty = Math.max(1, item.qty || 1);
        return { product, qty, line: product.price * qty };
      })
      .filter(Boolean);

  const getCartTotals = (rows) => {
    const subtotal = rows.reduce((sum, row) => sum + row.line, 0);
    const shipping = subtotal === 0 ? 0 : subtotal >= 50 ? 0 : 5.99;
    return { subtotal, shipping, total: subtotal + shipping };
  };

  const paymentLabels = {
    apple_pay: "Apple Pay",
    card: "Card",
    cod: "Cash on delivery",
    paypal: "PayPal",
  };

  const SHIPPING_STAGES = [
    { label: "Confirmed", minHours: 0 },
    { label: "Packed", minHours: 2 },
    { label: "Handed to carrier", minHours: 12 },
    { label: "Out for delivery", minHours: 36 },
    { label: "Delivered", minHours: 72 },
  ];

  const getPaymentLabel = (value) => paymentLabels[value] || "Card";
  const createOrderId = () => `IVS-${Date.now().toString(36).toUpperCase()}`;

  const getShipmentDetails = (order) => {
    const placedAt = new Date(order.createdAt).getTime();
    const elapsedHours = Math.max(0, (Date.now() - placedAt) / (1000 * 60 * 60));
    const currentStageIndex = SHIPPING_STAGES.reduce(
      (index, stage, stageIndex) => (elapsedHours >= stage.minHours ? stageIndex : index),
      0,
    );
    const currentStage = SHIPPING_STAGES[currentStageIndex];
    const etaDate = new Date(placedAt + 3 * 24 * 60 * 60 * 1000);
    const delivered = currentStage.label === "Delivered";
    const paymentStatus =
      order.paymentMethod === "cod"
        ? delivered
          ? "Paid on delivery"
          : "Due on delivery"
        : order.paymentStatus;

    return {
      currentStageIndex,
      currentStageLabel: currentStage.label,
      delivered,
      etaLabel: delivered ? `Delivered ${formatDate(order.createdAt)}` : `Estimated delivery ${formatDate(etaDate)}`,
      paymentStatus,
      progressPercent: Math.round((currentStageIndex / (SHIPPING_STAGES.length - 1)) * 100),
    };
  };

  const isReturnEligible = (order) => {
    if (order.returnStatus && order.returnStatus !== "none") return false;
    const ageInDays = (Date.now() - new Date(order.createdAt).getTime()) / (1000 * 60 * 60 * 24);
    return Number.isFinite(ageInDays) && ageInDays <= 30;
  };

  const updateCartBadges = () => {
    const cart = getCart();
    const total = countItems(cart);
    document.querySelectorAll("[data-cart-count]").forEach((node) => {
      node.textContent = String(total);
      node.style.display = total > 0 ? "inline-flex" : "none";
    });
  };

  const addToCart = (productId, qty = 1) => {
    const product = getProduct(productId);
    if (!product) return;
    const cart = getCart();
    const existing = cart.find((item) => item.id === productId);
    if (existing) {
      existing.qty = Math.min((existing.qty || 0) + qty, 99);
    } else {
      cart.push({ id: productId, qty: Math.min(qty, 99) });
    }
    setCart(cart);
    updateCartBadges();
  };

  const removeFromCart = (productId) => {
    setCart(getCart().filter((item) => item.id !== productId));
    updateCartBadges();
  };

  const setQty = (productId, qty) => {
    const cart = getCart();
    const item = cart.find((row) => row.id === productId);
    if (!item) return;
    item.qty = Math.max(1, Math.min(99, qty));
    setCart(cart);
    updateCartBadges();
  };

  const renderCard = (product) => {
    const stockText = product.stock > 0 ? `${product.stock} in stock` : "Out of stock";
    const disabled = product.stock > 0 ? "" : 'disabled aria-disabled="true"';
    return `
      <article class="product-card">
        <div class="product-media">
          <img src="${product.image}" alt="" loading="lazy" />
        </div>
        <div class="product-body">
          <div class="product-top">
            <div>
              <div class="product-name">${product.name}</div>
              <div class="product-meta muted">${product.category} • ${stockText}</div>
            </div>
            <div class="product-price">${formatCurrency(product.price)}</div>
          </div>
          <div class="product-desc muted">${product.description}</div>
          <div class="product-actions">
            <button class="btn primary" type="button" data-add-to-cart="${product.id}" ${disabled}>Add to cart</button>
            <a class="btn ghost" href="cart.html">View cart</a>
          </div>
        </div>
      </article>
    `;
  };

  const initNavToggle = () => {
    const toggle = document.querySelector("[data-nav-toggle]");
    const mobile = document.querySelector("[data-nav-mobile]");
    if (!toggle || !mobile) return;
    toggle.addEventListener("click", () => {
      const isOpen = mobile.classList.toggle("open");
      toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });
  };

  const initGlobalCartHandlers = () => {
    document.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-add-to-cart]");
      if (!btn) return;
      addToCart(btn.getAttribute("data-add-to-cart"), 1);
      alert("Added to cart.");
    });
  };

  const renderFeatured = () => {
    const host = document.querySelector("[data-featured-grid]");
    if (!host) return;
    host.innerHTML = getCatalog().filter((product) => product.featured).slice(0, 6).map(renderCard).join("");
  };

  const normalize = (value) => (value || "").trim().toLowerCase();

  const renderProductsPage = () => {
    const grid = document.querySelector("[data-products-grid]");
    const search = document.querySelector("[data-search]");
    const categorySelect = document.querySelector("[data-category]");
    const sortSelect = document.querySelector("[data-sort]");
    if (!grid || !search || !categorySelect || !sortSelect) return;

    const categories = Array.from(new Set(getCatalog().map((product) => product.category))).sort((a, b) =>
      a.localeCompare(b, "en"),
    );
    categories.forEach((cat) => {
      const option = document.createElement("option");
      option.value = cat;
      option.textContent = cat;
      categorySelect.appendChild(option);
    });

    const apply = () => {
      const query = normalize(search.value);
      const category = categorySelect.value;
      const sort = sortSelect.value;
      let list = getCatalog().slice();
      if (category !== "all") list = list.filter((product) => product.category === category);
      if (query) list = list.filter((product) => normalize(product.name).includes(query));
      if (sort === "price_asc") list.sort((a, b) => a.price - b.price);
      if (sort === "price_desc") list.sort((a, b) => b.price - a.price);
      if (sort === "name_asc") list.sort((a, b) => a.name.localeCompare(b.name, "en"));
      if (sort === "featured") list.sort((a, b) => Number(b.featured) - Number(a.featured));
      grid.innerHTML = list.map(renderCard).join("");
    };

    ["input", "change"].forEach((evt) => {
      search.addEventListener(evt, apply);
      categorySelect.addEventListener(evt, apply);
      sortSelect.addEventListener(evt, apply);
    });

    apply();
  };

  const renderCartPage = () => {
    const host = document.querySelector("[data-cart-items]");
    const subtotalNode = document.querySelector("[data-cart-subtotal]");
    const shippingNode = document.querySelector("[data-cart-shipping]");
    const totalNode = document.querySelector("[data-cart-total]");
    const checkoutForm = document.querySelector("[data-checkout-form]");
    const authNotice = document.querySelector("[data-checkout-auth]");
    const placeOrderButton = document.querySelector("[data-place-order]");
    if (!host || !subtotalNode || !shippingNode || !totalNode || !checkoutForm || !authNotice || !placeOrderButton) {
      return;
    }

    const user = getCurrentUser();
    const rows = getCartRows();
    const totals = getCartTotals(rows);
    const emailInput = checkoutForm.elements.namedItem("email");
    const nameInput = checkoutForm.elements.namedItem("name");
    const phoneInput = checkoutForm.elements.namedItem("phone");
    const addressInput = checkoutForm.elements.namedItem("address");

    if (emailInput) emailInput.value = user?.email || "";
    if (nameInput && !nameInput.value) nameInput.value = user?.name || "";
    if (phoneInput && !phoneInput.value) phoneInput.value = user?.phone || "";
    if (addressInput && !addressInput.value) addressInput.value = user?.address || "";

    subtotalNode.textContent = formatCurrency(totals.subtotal);
    shippingNode.textContent = formatCurrency(totals.shipping);
    totalNode.textContent = formatCurrency(totals.total);

    authNotice.classList.toggle("warning", !user);
    authNotice.textContent = user
      ? `Placing this order as ${user.email}. Payment and return history will appear in Account.`
      : "Sign in from the account page to place an order.";

    if (rows.length === 0) {
      host.innerHTML = `
        <div class="empty">
          <div class="empty-title">Your cart is empty</div>
          <div class="muted">Add a few products to get started.</div>
          <div class="empty-actions">
            <a class="btn primary" href="products.html">Shop products</a>
          </div>
        </div>
      `;
      placeOrderButton.disabled = true;
      return;
    }

    placeOrderButton.disabled = !user;
    host.innerHTML = rows
      .map(
        ({ product, qty, line }) => `
          <div class="cart-row">
            <div class="cart-thumb"><img src="${product.image}" alt="" /></div>
            <div class="cart-main">
              <div class="cart-name">${product.name}</div>
              <div class="muted small">${product.category}</div>
              <div class="cart-controls">
                <button class="btn icon" type="button" aria-label="Decrease" data-qty-dec="${product.id}">−</button>
                <input class="qty" inputmode="numeric" value="${qty}" data-qty-input="${product.id}" />
                <button class="btn icon" type="button" aria-label="Increase" data-qty-inc="${product.id}">+</button>
                <button class="btn ghost" type="button" data-remove="${product.id}">Remove</button>
              </div>
            </div>
            <div class="cart-price">
              <div>${formatCurrency(line)}</div>
              <div class="muted small">${formatCurrency(product.price)}/each</div>
            </div>
          </div>
        `,
      )
      .join("");

    const rerender = () => renderCartPage();
    host.querySelectorAll("[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        removeFromCart(btn.getAttribute("data-remove"));
        rerender();
      });
    });
    host.querySelectorAll("[data-qty-dec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-qty-dec");
        const item = getCart().find((row) => row.id === id);
        if (!item) return;
        setQty(id, Math.max(1, (item.qty || 1) - 1));
        rerender();
      });
    });
    host.querySelectorAll("[data-qty-inc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-qty-inc");
        const item = getCart().find((row) => row.id === id);
        if (!item) return;
        setQty(id, (item.qty || 1) + 1);
        rerender();
      });
    });
    host.querySelectorAll("[data-qty-input]").forEach((input) => {
      input.addEventListener("change", () => {
        const id = input.getAttribute("data-qty-input");
        const value = Number.parseInt(input.value, 10);
        if (!Number.isFinite(value)) {
          input.value = "1";
          return;
        }
        setQty(id, value);
        rerender();
      });
    });
  };

  const renderAccountStats = (user, orders) => {
    const host = document.querySelector("[data-account-stats]");
    const summaryText = document.querySelector("[data-account-summary-text]");
    if (!host || !summaryText) return;
    if (!user) {
      host.innerHTML = "";
      summaryText.textContent = "Sign in to unlock checkout, payment tracking, return requests, and order history.";
      return;
    }

    const totalSpent = orders.reduce((sum, order) => sum + (order.total || 0), 0);
    const requestedReturns = orders.filter((order) => order.returnStatus === "requested").length;
    summaryText.textContent = `Welcome back, ${user.name}. Your purchases and returns are saved on this device.`;
    host.innerHTML = `
      <div class="stat-card"><span class="stat-label">Orders</span><strong>${orders.length}</strong></div>
      <div class="stat-card"><span class="stat-label">Spent</span><strong>${formatCurrency(totalSpent)}</strong></div>
      <div class="stat-card"><span class="stat-label">Returns</span><strong>${requestedReturns}</strong></div>
    `;
  };

  const renderOrderCard = (order) => {
    const shipment = getShipmentDetails(order);
    const itemsMarkup = order.items
      .map(
        (item) => `
          <div class="order-item-row">
            <span>${escapeHtml(item.name)}</span>
            <span class="muted">${item.qty} × ${formatCurrency(item.price)}</span>
          </div>
        `,
      )
      .join("");

    const returnMarkup = order.returnStatus === "requested"
      ? `
          <div class="warning-block">
            Return requested: ${escapeHtml(order.returnReason)}
            ${order.returnDetails ? `<div class="muted small">${escapeHtml(order.returnDetails)}</div>` : ""}
          </div>
        `
      : isReturnEligible(order)
        ? `
          <form class="return-form" data-return-form data-order-id="${order.id}">
            <label class="field">
              <span class="field-label">Return reason</span>
              <select name="reason" required>
                <option value="Wrong item">Wrong item</option>
                <option value="Damaged on arrival">Damaged on arrival</option>
                <option value="No longer needed">No longer needed</option>
                <option value="Performance issue">Performance issue</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Details</span>
              <textarea name="details" rows="3" placeholder="Tell us what happened"></textarea>
            </label>
            <button class="btn ghost" type="submit">Request return</button>
          </form>
        `
        : '<div class="muted small">Return window closed or request already processed.</div>';

    return `
      <article class="order-card">
        <div class="order-head">
          <div>
            <div class="order-id">${order.id}</div>
            <div class="muted small">Placed ${formatDate(order.createdAt)}</div>
          </div>
          <div class="pill-row">
            <span class="status-pill ${shipment.delivered ? "tone-success" : "tone-neutral"}">${escapeHtml(shipment.currentStageLabel)}</span>
            <span class="status-pill ${shipment.paymentStatus === "Paid" || shipment.paymentStatus === "Paid on delivery" ? "tone-success" : "tone-warning"}">${escapeHtml(shipment.paymentStatus)}</span>
            <span class="status-pill ${order.returnStatus === "requested" ? "tone-warning" : "tone-neutral"}">${order.returnStatus === "requested" ? "Return requested" : "No return"}</span>
          </div>
        </div>
        <div class="shipping-block">
          <div class="shipping-head">
            <div>
              <div class="h4 shipping-title">Shipment progress</div>
              <div class="muted small">${escapeHtml(shipment.etaLabel)}</div>
            </div>
            <div class="shipping-percent">${shipment.progressPercent}%</div>
          </div>
          <div class="shipping-track" aria-hidden="true">
            <span class="shipping-track-bar" style="width: ${shipment.progressPercent}%"></span>
          </div>
          <div class="shipping-steps">
            ${SHIPPING_STAGES.map(
              (stage, index) => `
                <div class="shipping-step ${index <= shipment.currentStageIndex ? "is-active" : ""}">
                  <span class="shipping-dot"></span>
                  <span>${escapeHtml(stage.label)}</span>
                </div>
              `,
            ).join("")}
          </div>
        </div>
        <div class="order-meta">
          <div class="info-row"><span class="muted">Payment</span><span>${escapeHtml(getPaymentLabel(order.paymentMethod))}</span></div>
          <div class="info-row"><span class="muted">Ship to</span><span>${escapeHtml(order.shippingAddress)}</span></div>
          <div class="info-row"><span class="muted">Contact</span><span>${escapeHtml(order.customerName)} • ${escapeHtml(order.phone)}</span></div>
          <div class="info-row"><span class="muted">Total</span><span>${formatCurrency(order.total)}</span></div>
        </div>
        <div class="order-items">
          <h3 class="h4">Items</h3>
          ${itemsMarkup}
        </div>
        ${order.notes ? `<div class="muted small">Note: ${escapeHtml(order.notes)}</div>` : ""}
        <div class="order-returns">
          <h3 class="h4">Returns</h3>
          ${returnMarkup}
        </div>
      </article>
    `;
  };

  const renderAccountPage = () => {
    const signedOut = document.querySelector("[data-auth-signed-out]");
    const signedIn = document.querySelector("[data-auth-signed-in]");
    const greeting = document.querySelector("[data-account-greeting]");
    const emailNode = document.querySelector("[data-account-email]");
    const phoneNode = document.querySelector("[data-account-phone]");
    const addressNode = document.querySelector("[data-account-address]");
    const orderHistory = document.querySelector("[data-order-history]");
    if (!signedOut || !signedIn || !greeting || !emailNode || !phoneNode || !addressNode || !orderHistory) return;

    const user = getCurrentUser();
    const orders = user ? getUserOrders(user.email) : [];
    signedOut.hidden = Boolean(user);
    signedIn.hidden = !user;

    if (!user) {
      orderHistory.innerHTML = `
        <div class="empty">
          <div class="empty-title">No account session</div>
          <div class="muted">Sign in to see order history, payment status, and return requests.</div>
        </div>
      `;
      renderAccountStats(null, []);
      return;
    }

    greeting.textContent = `Signed in as ${user.name}. Orders on this device are linked to ${user.email}.`;
    emailNode.textContent = user.email;
    phoneNode.textContent = user.phone || "Not set";
    addressNode.textContent = user.address || "Not set";
    renderAccountStats(user, orders);
    orderHistory.innerHTML = orders.length
      ? orders.map(renderOrderCard).join("")
      : `
        <div class="empty">
          <div class="empty-title">No orders yet</div>
          <div class="muted">Place your first order from the cart and it will appear here.</div>
          <div class="empty-actions">
            <a class="btn primary" href="products.html">Start shopping</a>
          </div>
        </div>
      `;
  };

  const handleCheckoutSubmit = (form) => {
    const user = getCurrentUser();
    if (!user) {
      alert("Please sign in before placing an order.");
      window.location.href = "account.html";
      return;
    }

    const rows = getCartRows();
    if (rows.length === 0) {
      alert("Your cart is empty.");
      return;
    }

    const formData = new FormData(form);
    const profile = upsertUser({
      email: user.email,
      name: formData.get("name"),
      phone: formData.get("phone"),
      address: formData.get("address"),
      createdAt: user.createdAt,
    });
    const totals = getCartTotals(rows);
    const paymentMethod = String(formData.get("payment") || "card");
    const order = {
      id: createOrderId(),
      userEmail: profile.email,
      customerName: profile.name,
      phone: profile.phone,
      shippingAddress: profile.address,
      paymentMethod,
      paymentStatus: paymentMethod === "cod" ? "Pending payment" : "Paid",
      status: "Confirmed",
      notes: String(formData.get("notes") || "").trim(),
      returnStatus: "none",
      returnReason: "",
      returnDetails: "",
      subtotal: totals.subtotal,
      shipping: totals.shipping,
      total: totals.total,
      createdAt: new Date().toISOString(),
      items: rows.map(({ product, qty }) => ({ id: product.id, name: product.name, price: product.price, qty })),
    };
    const orders = getOrders();
    orders.unshift(order);
    setOrders(orders);
    setCart([]);
    updateCartBadges();
    renderCartPage();
    alert(`Order ${order.id} placed successfully.`);
    window.location.href = "account.html";
  };

  const handleAuthSubmit = (form) => {
    const email = String(new FormData(form).get("email") || "").trim().toLowerCase();
    const user = signInUser(email);
    if (!user) return;
    renderAccountPage();
    renderCartPage();
    alert(`Signed in as ${user.email}.`);
  };

  const handleReturnSubmit = (form) => {
    const user = getCurrentUser();
    const orderId = form.getAttribute("data-order-id");
    if (!user || !orderId) return;
    const formData = new FormData(form);
    const orders = getOrders();
    const order = orders.find((item) => item.id === orderId && item.userEmail === user.email);
    if (!order || !isReturnEligible(order)) return;
    order.returnStatus = "requested";
    order.returnReason = String(formData.get("reason") || "").trim();
    order.returnDetails = String(formData.get("details") || "").trim();
    setOrders(orders);
    renderAccountPage();
    alert(`Return request submitted for ${order.id}.`);
  };

  const initForms = () => {
    document.addEventListener("submit", (event) => {
      const checkout = event.target.closest("[data-checkout-form]");
      if (checkout) {
        event.preventDefault();
        handleCheckoutSubmit(checkout);
        return;
      }

      const auth = event.target.closest("[data-auth-form]");
      if (auth) {
        event.preventDefault();
        handleAuthSubmit(auth);
        return;
      }

      const returnsForm = event.target.closest("[data-return-form]");
      if (returnsForm) {
        event.preventDefault();
        handleReturnSubmit(returnsForm);
        return;
      }

      const contact = event.target.closest("[data-contact-form]");
      if (contact) {
        event.preventDefault();
        alert("Message sent (demo).");
      }
    });

    document.addEventListener("click", (event) => {
      const signOutButton = event.target.closest("[data-signout-btn]");
      if (!signOutButton) return;
      clearSession();
      renderAccountPage();
      renderCartPage();
      alert("Signed out.");
    });
  };

  const init = () => {
    initNavToggle();
    initGlobalCartHandlers();
    updateCartBadges();
    renderFeatured();
    renderProductsPage();
    renderCartPage();
    renderAccountPage();
    initForms();
  };

  document.addEventListener("DOMContentLoaded", init);
})();
