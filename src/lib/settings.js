(function () {
  "use strict";
  var CR = globalThis.CR;

  CR.DEFAULT_SETTINGS = {
    showProfileButton: false,
    showComposerButton: true
  };

  CR.settings = {
    showProfileButton: false,
    showComposerButton: true
  };

  CR.normalizeSettings = function normalizeSettings(raw) {
    var source = raw || {};
    return {
      showProfileButton: source.showProfileButton === true,
      showComposerButton: source.showComposerButton !== false
    };
  };

  CR.loadSettings = async function loadSettings() {
    try {
      var data = await CR.storageGet("cr:settings");
      CR.settings = CR.normalizeSettings(data["cr:settings"]);
    } catch (err) {
      CR.settings = CR.normalizeSettings(null);
    }
    return CR.settings;
  };

  CR.saveSettings = async function saveSettings(partial) {
    CR.settings = CR.normalizeSettings(Object.assign({}, CR.settings, partial || {}));
    await CR.storageSet({ "cr:settings": CR.settings });
    return CR.settings;
  };
})();