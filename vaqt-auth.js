/* Vaqt login helper. Include this file on EVERY page that needs to know who is signed in.
   1) Fill in CONFIG below.  2) <script src="vaqt-auth.js"></script>
   Roles: "owner" = phone number listed in ownerPhones, "customer" = any other verified phone.
   IMPORTANT: this decides what to SHOW. Real protection of data must be done by server rules (see SETUP.txt). */
(function (w) {
  var CONFIG = {
    // From Firebase console > Project settings > Your apps > Web app (leave empty to run in DEMO mode)
    firebase: { apiKey: "", authDomain: "", projectId: "", appId: "" },
    // Owner phone number(s) in international format, for example "+919876543210"
    ownerPhones: [],
    countryCode: "+91",
    // "site" = visitors must log in with OTP before they can see the shop. "none" = anyone can look (orders then reach you on WhatsApp only).
    gate: "site",
    // Where to go after login. A ?next=page.html in the login link overrides this.
    afterLogin: { customer: "index.html", owner: "index.html#orders" },
    // DEMO mode only (no Firebase set): code accepted, and the phone that counts as owner
    demoOtp: "123456",
    demoOwnerPhone: "+919999999999"
  };
  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var configured = !!(CONFIG.firebase.apiKey && CONFIG.firebase.projectId);
  var auth = null, conf = null, verifier = null, ready = false, listeners = [], DK = "vaqt.demo.session";
  var state = { user: null, phone: "", role: null, demo: !configured, error: "" };

  function roleOf(p) {
    var owners = configured ? CONFIG.ownerPhones : [CONFIG.demoOwnerPhone];
    return owners.indexOf(p) >= 0 ? "owner" : "customer";
  }
  function snap() { return { user: state.user, phone: state.phone, role: state.role, demo: state.demo, error: state.error }; }
  function emit() { ready = true; listeners.slice().forEach(function (fn) { try { fn(snap()); } catch (e) {} }); }
  function setUser(u, phone) { state.user = u; state.phone = phone || ""; state.role = u ? roleOf(state.phone) : null; emit(); }
  function load(src) { return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }

  function normalize(input) {
    var s = String(input || "").trim(), plus = s.charAt(0) === "+", d = s.replace(/\D/g, "");
    if (plus) d = "+" + d;
    else if (d.length === 10) d = CONFIG.countryCode + d;
    else if (d.length === 11 && d.charAt(0) === "0") d = CONFIG.countryCode + d.slice(1);
    else if (d.length === 12 && d.indexOf("91") === 0) d = "+" + d;
    else return null;
    return /^\+\d{11,15}$/.test(d) ? d : null;
  }
  function nice(e) {
    var c = e && e.code || "";
    var m = { "auth/invalid-phone-number": "That phone number is not valid.", "auth/too-many-requests": "Too many tries. Please wait a while and try again.",
      "auth/captcha-check-failed": "Security check failed. Please reload the page and try again.", "auth/code-expired": "That code has expired. Please ask for a new one.",
      "auth/invalid-verification-code": "That code is not correct.", "auth/operation-not-allowed": "Phone login is not turned on in Firebase yet.",
      "auth/billing-not-enabled": "Phone login needs the Firebase Blaze plan (billing) to send SMS.", "auth/unauthorized-domain": "This website address is not added in Firebase authorized domains.",
      "auth/quota-exceeded": "The SMS limit was reached. Please try again later." };
    return m[c] || (e && e.message) || "Something went wrong. Please try again.";
  }

  var api = {
    CONFIG: CONFIG, normalize: normalize, roleOf: roleOf,
    onChange: function (fn) { listeners.push(fn); if (ready) fn(snap()); },
    sendOtp: function (phone, buttonId) {
      var full = normalize(phone);
      if (!full) return Promise.reject({ message: "Enter a valid phone number." });
      if (!configured) { conf = { demo: full }; return Promise.resolve(full); }
      try { if (verifier) verifier.clear(); } catch (e) {}
      verifier = new firebase.auth.RecaptchaVerifier(buttonId, { size: "invisible" });
      return auth.signInWithPhoneNumber(full, verifier).then(function (r) { conf = r; return full; })
        .catch(function (e) { try { verifier.clear(); } catch (x) {} verifier = null; throw { message: nice(e) }; });
    },
    verifyOtp: function (code) {
      code = String(code || "").replace(/\D/g, "");
      if (code.length !== 6) return Promise.reject({ message: "Enter the 6-digit code." });
      if (!conf) return Promise.reject({ message: "Please ask for a new code." });
      if (!configured) {
        if (code !== CONFIG.demoOtp) return Promise.reject({ message: "That code is not correct. In demo mode use " + CONFIG.demoOtp + "." });
        try { localStorage.setItem(DK, JSON.stringify({ phone: conf.demo })); } catch (e) {}
        setUser({ phoneNumber: conf.demo }, conf.demo); return Promise.resolve();
      }
      return conf.confirm(code).then(function () {}).catch(function (e) { throw { message: nice(e) }; });
    },
    signOut: function () {
      conf = null;
      if (!configured) { try { localStorage.removeItem(DK); } catch (e) {} setUser(null, ""); return Promise.resolve(); }
      return auth.signOut();
    },
    // Send visitors without the right role to another page
    require: function (role, redirectTo) {
      api.onChange(function (s) { if (s.role !== role && !(role === "customer" && s.role === "owner")) w.location.replace(redirectTo || "login.html"); });
    },
    destination: function () {
      var n = ""; try { n = new URLSearchParams(w.location.search).get("next") || ""; } catch (e) {}
      if (n && /^[\w\-./#?=&%]+$/.test(n) && n.indexOf("//") < 0 && n.indexOf(":") < 0 && n.charAt(0) !== "\\") return n;
      return state.role === "owner" ? CONFIG.afterLogin.owner : CONFIG.afterLogin.customer;
    }
  };
  api.configured = configured;
  api.current = snap;
  w.VaqtAuth = api;

  if (!configured) {
    try { var d = JSON.parse(localStorage.getItem(DK)); if (d && d.phone) { state.user = { phoneNumber: d.phone }; state.phone = d.phone; state.role = roleOf(d.phone); } } catch (e) {}
    setTimeout(emit, 0);
  } else {
    load(SDK + "firebase-app-compat.js").then(function () { return load(SDK + "firebase-auth-compat.js"); }).then(function () {
      firebase.initializeApp(CONFIG.firebase); auth = firebase.auth(); auth.useDeviceLanguage();
      auth.onAuthStateChanged(function (u) { setUser(u, u && u.phoneNumber); });
    }).catch(function () { state.error = "Could not load the login service. Check your internet and reload."; emit(); });
  }
})(window);
