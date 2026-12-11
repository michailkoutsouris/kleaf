// Loaded by index.html before the first paint (see the comment there).
(function () {
  var root = document.documentElement;
  var theme = null;
  var borderRadius = null;

  try {
    // Preferences belong to this computer (there are no user accounts).
    var rawVisualPreferences = window.localStorage.getItem(
      "kleaf:visual-preferences",
    );
    var visualPreferences = rawVisualPreferences
      ? JSON.parse(rawVisualPreferences)
      : null;

    if (visualPreferences) {
      theme = visualPreferences.theme;
      borderRadius = visualPreferences.borderRadius;
    }
  } catch (_error) {
    // No stored preferences: the defaults below apply.
  }

  var prefersDark = false;
  if (theme === "system" && window.matchMedia) {
    prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  root.classList.toggle("dark", theme === "dark" || prefersDark);
  root.classList.toggle("sharp", borderRadius === "sharp");
})();

// Initialize title with page name based on current path and language
function updateTitle() {
  const path = window.location.pathname;
  // The language src/lib/i18n.ts starts in: the chosen one, else the computer's.
  const language =
    localStorage.getItem("language") || navigator.language.split("-")[0];

  // English titles
  const titlesEn = {
    "/": "Dashboard",
    "/dashboard": "Dashboard",
    "/core": "Core",
    "/settings/organization": "Settings",
    "/operations": "Operations",
    "/operations/accommodation": "Accommodation",
    "/operations/inventory": "Inventory",
    "/operations/customers": "Customers",
    "/operations/sales": "Sales",
    "/operations/suppliers-orders": "Suppliers & Orders",
    "/operations/products-services": "Products & Services",
  };

  // Greek titles
  const titlesEl = {
    "/": "Πίνακας Ελέγχου",
    "/dashboard": "Πίνακας Ελέγχου",
    "/core": "Βασικά",
    "/settings/organization": "Ρυθμίσεις",
    "/operations": "Λειτουργίες",
    "/operations/accommodation": "Καταλύματα",
    "/operations/inventory": "Αποθήκη",
    "/operations/customers": "Πελάτες",
    "/operations/sales": "Πωλήσεις",
    "/operations/suppliers-orders": "Προμηθευτές & Παραγγελίες",
    "/operations/products-services": "Προϊόντα & Υπηρεσίες",
  };

  const titles = language === "el" ? titlesEl : titlesEn;
  const pageName = titles[path];
  document.title = pageName ? `kleaf - ${pageName}` : "kleaf";
}

updateTitle();

// Listen for route changes
window.addEventListener("popstate", updateTitle);

// Observe history changes
const originalPushState = window.history.pushState;
const originalReplaceState = window.history.replaceState;

window.history.pushState = function () {
  originalPushState.apply(this, arguments);
  updateTitle();
};

window.history.replaceState = function () {
  originalReplaceState.apply(this, arguments);
  updateTitle();
};

// Listen for language changes in localStorage (cross-tab)
window.addEventListener("storage", (e) => {
  if (e.key === "language") {
    updateTitle();
  }
});

// Listen for custom language change events (same tab)
window.addEventListener("languageChanged", () => {
  updateTitle();
});
