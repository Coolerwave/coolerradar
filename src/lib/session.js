(function () {
  "use strict";
  var CR = globalThis.CR;

  /**
   * Decide whether the open x.com tab is logged in.
   * Missing side-nav selectors are not proof of being logged out.
   * "logged-out" is returned only when the tab URL is the login page.
   * A login button without a login URL is not enough.
   */
  CR.decideSession = function decideSession(signals) {
    var s = signals || {};
    if (s.onLoginUrl) {
      return {
        state: "logged-out",
        reason: "This tab's URL is the login page (" + (s.path || "/login") + ")."
      };
    }
    var found = [];
    if (s.accountSwitcher) found.push("SideNav_AccountSwitcher_Button");
    if (s.sidePostButton) found.push("SideNav_NewTweet_Button");
    if (s.profileNav) found.push("AppTabBar_Profile_Link");
    if (s.homeNav) found.push("AppTabBar_Home_Link");
    if (s.editProfile) found.push("editProfileButton");
    if (s.composeLink) found.push("compose/post link");
    if (s.cookieTwid) found.push("twid cookie");
    if (s.tweets > 0) found.push(s.tweets + " timeline post(s)");
    if (found.length) {
      return { state: "logged-in", reason: "Session signals: " + found.join(", ") + "." };
    }
    return {
      state: "unknown",
      reason: "This tab is not a login URL. Missing side-nav selectors do not block the check."
    };
  };

  /**
   * Own profile if any strong signal matches the page being viewed.
   * Edit profile controls win even when the side-nav handle is missing or different.
   */
  CR.decideOwnership = function decideOwnership(signals) {
    var s = signals || {};
    var page = String(s.pageHandle || "");
    var reasons = [];
    if (s.editProfileButton) reasons.push("editProfileButton");
    if (s.settingsProfileLink) reasons.push("link to /settings/profile");
    if (s.editProfileText) reasons.push('visible "Edit profile" control');
    if (s.navHandle && page && String(s.navHandle).toLowerCase() === page.toLowerCase()) {
      reasons.push("profile nav matches @" + page);
    }
    if (s.twidMatchesProfile) reasons.push("twid cookie matches this profile's user id");
    if (reasons.length) return { own: true, reason: reasons.join(", ") };
    return {
      own: false,
      reason: "No Edit profile control, matching profile nav, or matching twid. " + CR.ownershipSummary(s)
    };
  };

  CR.ownershipSummary = function ownershipSummary(signals) {
    var s = signals || {};
    return [
      "page=@" + (s.pageHandle || ""),
      "editButton=" + !!s.editProfileButton,
      "settingsLink=" + !!s.settingsProfileLink,
      "editText=" + !!s.editProfileText,
      "nav=@" + (s.navHandle || ""),
      "twid=" + !!s.twidPresent,
      "twidMatch=" + !!s.twidMatchesProfile
    ].join(" ");
  };

  CR.sessionSummary = function sessionSummary(signals) {
    var s = signals || {};
    return [
      "path=" + (s.path || ""),
      "loginUrl=" + !!s.onLoginUrl,
      "accountSwitcher=" + !!s.accountSwitcher,
      "sidePost=" + !!s.sidePostButton,
      "profileLink=" + !!s.profileNav,
      "profileHref=" + (s.profileNavHref || ""),
      "homeLink=" + !!s.homeNav,
      "editProfile=" + !!s.editProfile,
      "composeLink=" + !!s.composeLink,
      "tweets=" + (s.tweets || 0),
      "loginButton=" + !!s.loginButton,
      "twid=" + !!s.cookieTwid
    ].join(" ");
  };

  CR.loginBlockMessage = function loginBlockMessage(signals) {
    var s = signals || {};
    if (!s.onLoginUrl) return "";
    return (
      "Log in to x.com in this browser, then run the check. This tab's URL is " +
      (s.href || s.path || "/login") +
      ". Seen: " +
      CR.sessionSummary(s)
    );
  };
})();