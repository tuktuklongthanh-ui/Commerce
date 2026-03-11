/* global window */
(() => {
  const catalog = [
    {
      id: "ivsc-airbuds-lite",
      name: "AirBuds Lite Wireless Earbuds",
      category: "Accessories",
      price: 39.0,
      featured: true,
      stock: 24,
      image: "images/products/airbuds.svg",
      description: "Compact fit, solid battery life, and stable connection for everyday use.",
    },
    {
      id: "ivsc-smartwatch-s",
      name: "Smartwatch S",
      category: "Devices",
      price: 89.0,
      featured: true,
      stock: 12,
      image: "images/products/smartwatch.svg",
      description: "Activity tracking, call notifications, and a bright, clear display.",
    },
    {
      id: "ivsc-backpack-urban",
      name: "Urban Backpack 20L",
      category: "Fashion",
      price: 52.0,
      featured: true,
      stock: 18,
      image: "images/products/backpack.svg",
      description: "Light water resistance, multiple pockets, perfect for work or school.",
    },
    {
      id: "ivsc-mouse-pro",
      name: "Pro Wireless Mouse",
      category: "Accessories",
      price: 26.0,
      featured: false,
      stock: 40,
      image: "images/products/mouse.svg",
      description: "Comfortable grip, quiet clicks, long-lasting battery.",
    },
    {
      id: "ivsc-keyboard-compact",
      name: "Compact Keyboard",
      category: "Accessories",
      price: 64.0,
      featured: false,
      stock: 15,
      image: "images/products/keyboard.svg",
      description: "Desk-friendly size, satisfying typing feel, optimized layout.",
    },
    {
      id: "ivsc-bottle-thermo",
      name: "Insulated Bottle 17oz (500ml)",
      category: "Home",
      price: 21.0,
      featured: false,
      stock: 30,
      image: "images/products/bottle.svg",
      description: "Keeps drinks hot/cold, safe materials, easy to clean.",
    },
  ];

  window.IVSC_CATALOG = catalog;
})();
