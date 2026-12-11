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
