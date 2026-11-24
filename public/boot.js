// Loaded by index.html before the first paint (see the comment there).
(function () {
  var root = document.documentElement;
  var theme = null;
  var borderRadius = null;
  var language = null;

  try {
    // Preferences belong to this computer (there are no user accounts).
    var rawVisualPreferences = window.localStorage.getItem(
      "korvin:visual-preferences",
    );
    var visualPreferences = rawVisualPreferences
      ? JSON.parse(rawVisualPreferences)
      : null;

    if (visualPreferences) {
      theme = visualPreferences.theme;
      borderRadius = visualPreferences.borderRadius;
      language = visualPreferences.language;
    }

    // The shipped languages, as registered in src/lib/i18n.ts.
    var shipped = ["el", "en", "de", "fr", "es", "it"];
    if (shipped.indexOf(language) < 0) {
      language = window.localStorage.getItem("language");
    }

    // Until a language is chosen, src/lib/i18n.ts starts from the computer's.
    if (shipped.indexOf(language) >= 0) {
      root.lang = language;
      root.setAttribute("data-language", language);
      window.sessionStorage.setItem("language", language);
      window.localStorage.setItem("language", language);
    }
  } catch (_error) {
    language = root.lang || "el";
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
  // Get language from localStorage, or from HTML lang attribute, default to "el"
  const language =
    localStorage.getItem("language") ||
    document.documentElement.lang ||
    "el";

  let pageName = "Dashboard";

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
  pageName =
    titles[path] || (language === "en" ? "LM Korvin" : "LM Korvin");

  const appName = language === "en" ? "LM Korvin" : "LM Korvin";
  document.title = appName + " - " + pageName;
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
