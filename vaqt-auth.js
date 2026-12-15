/* VaqtWatch owner authentication (Firebase Email/Password).
   - Customers never sign in. Only the owner signs in, on owner-login.html.
   - The checks in this file only decide what the page SHOWS.
     The real lock is the Firestore security rules (see firestore.rules). */
(function (w) {
  "use strict";

  var CONFIG = {
    firebase: {
      apiKey: "AIzaSyDResNSgP35mJe1ssjpvWgZzKeQqiO-miM",
      authDomain: "vaqt-watch.firebaseapp.com",
      projectId: "vaqt-watch",
      appId: "1:734450741061:web:83bd3631aece255542982c"
    },
    ownerEmail: "yashrohda32@gmail.com",
    siteUrl: "https://vaqtwatchcollection.github.io/",
    loginPage: "owner-login.html"
  };

  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var GENERIC_BAD = "Email or password is incorrect.";
  var listeners = [];
  var auth = null;
  var firstState = false;
  var resolveFirst;
  var firstPromise = new Promise(function (r) { resolveFirst = r; });
  var state = { user: null, email: "", role: null, pendingVerification: false, error: "" };
  var scriptCache = {};

  function isOwnerEmail(e) {
    return String(e || "").trim().toLowerCase() === CONFIG.ownerEmail;
  }

  /* The owner is: the owner email AND a verified email AND not an anonymous account. */
  function roleOf(user) {
    if (!user || user.isAnonymous) return null;
    return (isOwnerEmail(user.email) && user.emailVerified) ? "owner" : "customer";
  }

  function snap() {
    return {
      user: state.user,
      email: state.email,
      role: state.role,
      pendingVerification: state.pendingVerification,
      error: state.error,
      emailVerified: !!(state.user && state.user.emailVerified)
    };
  }

  function emit() {
    if (!firstState) { firstState = true; resolveFirst(snap()); }
    listeners.slice().forEach(function (fn) { try { fn(snap()); } catch (e) { /* a broken listener must not stop the others */ } });
  }

  function applyUser(user) {
    state.user = user || null;
    state.email = (user && user.email) || "";
    state.role = roleOf(user);
    state.pendingVerification = !!(user && !user.isAnonymous && isOwnerEmail(user.email) && !user.emailVerified);
  }

  function load(src) {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = function () { delete scriptCache[src]; bad(new Error("Could not load Firebase. Check your internet connection.")); };
      document.head.appendChild(s);
    });
    return scriptCache[src];
  }

  function message(e) {
    var c = (e && e.code) || "";
    var map = {
      "auth/invalid-email": "Please enter a valid email address.",
      "auth/user-not-found": GENERIC_BAD,
      "auth/wrong-password": GENERIC_BAD,
      "auth/invalid-credential": GENERIC_BAD,
      "auth/invalid-login-credentials": GENERIC_BAD,
      "auth/user-disabled": "This account has been disabled.",
      "auth/unauthorized-domain": "This website address is not allowed yet. In Firebase Console open Authentication > Settings > Authorized domains and add vaqtwatchcollection.github.io.",
      "auth/operation-not-allowed": "Email/Password sign-in is switched off. In Firebase Console open Authentication > Sign-in method and enable Email/Password.",
      "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
      "auth/network-request-failed": "Network problem. Check your internet connection and try again."
    };
    return map[c] || (e && e.message) || "Something went wrong. Please try again.";
  }

  /* Resolves with the Firebase auth object, or rejects if Firebase could not start. */
  var authInit = load(SDK + "firebase-app-compat.js")
    .then(function () { return load(SDK + "firebase-auth-compat.js"); })
    .then(function () {
      if (!firebase.apps.length) firebase.initializeApp(CONFIG.firebase);
      auth = firebase.auth();
      try { auth.useDeviceLanguage(); } catch (e) {}
      var P = firebase.auth.Auth.Persistence;
      /* Keep the owner signed in across refreshes and browser restarts (falls back gracefully). */
      return auth.setPersistence(P.LOCAL)
        .catch(function () { return auth.setPersistence(P.SESSION); })
        .catch(function () { return auth.setPersistence(P.NONE); })
        .then(function () {
          auth.onAuthStateChanged(function (user) {
            state.error = "";
            applyUser(user);
            emit();
            /* If the owner verified the email in another tab or device, pick that up and refresh the token
               (Firestore rules read the verified flag from the token). */
            if (state.pendingVerification && user) {
              user.reload()
                .then(function () { return user.getIdToken(true); })
                .then(function () {
                  if (auth.currentUser && auth.currentUser.uid === user.uid) { applyUser(auth.currentUser); emit(); }
                })
                .catch(function () {});
            }
          });
          return auth;
        });
    })
    .catch(function (e) {
      state.error = message(e);
      applyUser(null);
      emit();
      throw e;
    });
  authInit.catch(function () {}); /* error is already reported through state.error */

  function whenAuth() { return authInit; }

  var api = {
    CONFIG: CONFIG,
    configured: true,
    isOwnerEmail: isOwnerEmail,

    current: snap,

    /* Resolves once the first sign-in state is known (also resolves if Firebase failed to load). */
    whenReady: function () { return firstPromise; },

    /* Registers a listener. Returns a function that removes it. */
    onChange: function (fn) {
      listeners.push(fn);
      if (firstState) { try { fn(snap()); } catch (e) {} }
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    },

    /* Owner sign-in. Rejects with an Error whose message is safe to show. */
    signIn: function (email, password) {
      email = String(email || "").trim().toLowerCase();
      password = password || "";
      if (!email || !password) return Promise.reject(new Error("Please enter your email and password."));
      /* There are no customer accounts, so other emails are refused without contacting Firebase. */
      if (!isOwnerEmail(email)) return Promise.reject(new Error(GENERIC_BAD));
      return whenAuth().then(function (a) {
        return a.signInWithEmailAndPassword(email, password).then(function (cred) {
          var user = cred.user;
          if (user.emailVerified) return user;
          return user.sendEmailVerification()
            .catch(function () {})
            .then(function () { return a.signOut(); })
            .then(function () {
              var err = new Error("Your email is not verified yet. We sent a verification link to " + CONFIG.ownerEmail + ". Open it, then sign in again.");
              err.code = "vaqt/verify";
              throw err;
            });
        });
      }).catch(function (e) {
        if (e && e.code === "vaqt/verify") throw e;
        throw new Error(message(e));
      });
    },

    /* Always looks successful to the caller so the form cannot be used to probe which emails exist,
       and only the owner address is ever sent to Firebase. */
    resetPassword: function (email) {
      email = String(email || "").trim().toLowerCase();
      if (!email) return Promise.reject(new Error("Enter your email address first."));
      if (!isOwnerEmail(email)) return Promise.resolve();
      return whenAuth().then(function (a) { return a.sendPasswordResetEmail(email); })
        .catch(function (e) {
          var c = e && e.code;
          if (c === "auth/user-not-found") return;
          throw new Error(message(e));
        });
    },

    /* Re-reads the signed-in user from Firebase (for example after clicking the verification link). */
    reloadUser: function () {
      return whenAuth().then(function (a) {
        if (!a.currentUser) return null;
        return a.currentUser.reload()
          .then(function () { return a.currentUser.getIdToken(true); })
          .then(function () { applyUser(a.currentUser); emit(); return snap(); });
      });
    },

    signOut: function () {
      return whenAuth().then(function (a) { return a.signOut(); })
        .catch(function (e) { throw new Error(message(e)); });
    }
  };

  w.VaqtAuth = api;
})(window);
