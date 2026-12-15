
/* VaqtWatch Firebase authentication */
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
    gate: "none",
    afterLogin: {
      customer: "index.html",
      owner: "index.html#orders"
    }
  };

  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var listeners = [];
  var ready = false;
  var auth = null;
  var initError = "";

  var state = {
    user: null,
    email: "",
    role: null,
    demo: false,
    error: ""
  };

  function snap() {
    return {
      user: state.user,
      email: state.email,
      role: state.role,
      demo: false,
      error: state.error,
      emailVerified: !!(state.user && state.user.emailVerified)
    };
  }

  function emit() {
    ready = true;
    listeners.slice().forEach(function (fn) {
      try { fn(snap()); } catch (e) {}
    });
  }

  function load(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = function () {
        bad(new Error("Firebase SDK load failed. Check internet connection."));
      };
      document.head.appendChild(s);
    });
  }

  function message(e) {
    var c = e && e.code || "";
    var map = {
      "auth/email-already-in-use": "This email is already registered. Please sign in.",
      "auth/invalid-email": "Please enter a valid email address.",
      "auth/weak-password": "Use a stronger password (at least 6 characters).",
      "auth/user-not-found": "No account found. Create an account first.",
      "auth/wrong-password": "Incorrect email or password.",
      "auth/invalid-credential": "Email or password is incorrect.",
      "auth/popup-blocked": "The Google sign-in popup was blocked. Allow popups or try again.",
      "auth/unauthorized-domain": "Add vaqtwatchco.pages.dev in Firebase Authentication > Settings > Authorized domains.",
      "auth/operation-not-allowed": "Enable Email/Password and Google providers in Firebase Authentication.",
      "auth/too-many-requests": "Too many attempts. Please wait and try again."
    };
    return map[c] || (e && e.message) || "Something went wrong. Please try again.";
  }

  function roleOf(user) {
    if (!user) return null;

    var isOwner =
      String(user.email || "").toLowerCase() === CONFIG.ownerEmail &&
      (user.emailVerified ||
       user.providerData.some(function (p) {
         return p.providerId === "google.com";
       }));

    return isOwner ? "owner" : "customer";
  }

  function setUser(user) {
  state.user = user || null;
  state.email = user && user.email || "";
  state.role = roleOf(user);
  emit();

  if (user && user.email && !user.emailVerified) {
    user.reload().then(function () {
      state.user = auth.currentUser;
      state.email = auth.currentUser.email || "";
      state.role = roleOf(auth.currentUser);
      emit();
    }).catch(function () {});
  }
  }

  function readyAuth() {
    if (auth) return Promise.resolve(auth);
    if (initError) return Promise.reject(new Error(initError));
    return window.__vaqtAuthInit;
  }

  var api = {
    CONFIG: CONFIG,
    configured: true,
    current: snap,

    onChange: function (fn) {
      listeners.push(fn);
      if (ready) fn(snap());
    },

    signIn: function (email, password) {
  return readyAuth().then(function (a) {
    return a.signInWithEmailAndPassword(
      String(email || "").trim(),
      password || ""
    );
  }).then(function (cred) {
    if (
      String(cred.user.email || "").toLowerCase() === CONFIG.ownerEmail &&
      !cred.user.emailVerified
    ) {
      return cred.user.sendEmailVerification().then(function () {
        throw new Error("Verification email sent. Please check your Gmail inbox and verify your email.");
      });
    }
    return cred;
  }).catch(function (e) {
    throw new Error(message(e));
  });
},

    signUp: function (email, password) {
      return readyAuth().then(function (a) {
        return a.createUserWithEmailAndPassword(
          String(email || "").trim(),
          password || ""
        ).then(function (cred) {
          return cred.user.sendEmailVerification().then(function () {
            return cred;
          });
        });
      }).catch(function (e) {
        throw new Error(message(e));
      });
    },

    signInGoogle: function () {
      return readyAuth().then(function (a) {
        var provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({
          prompt: "select_account"
        });
        return a.signInWithRedirect(provider);
      }).catch(function (e) {
        throw new Error(message(e));
      });
    },
    signInAnonymously: function () {
      return readyAuth().then(function (a) {
        if (a.currentUser) return a.currentUser;
        return a.signInAnonymously().then(function (cred) {
          return cred.user;
        });
      }).catch(function (e) {
        throw new Error(message(e));
      });
    },
    resetPassword: function (email) {
      return readyAuth().then(function (a) {
        return a.sendPasswordResetEmail(
          String(email || "").trim()
        );
      }).catch(function (e) {
        throw new Error(message(e));
      });
    },

    reloadUser: function () {
      return readyAuth().then(function (a) {
        if (!a.currentUser) return;
        return a.currentUser.reload().then(function () {
          setUser(a.currentUser);
        });
      });
    },

    signOut: function () {
      return readyAuth().then(function (a) {
        return a.signOut();
      }).catch(function (e) {
        throw new Error(message(e));
      });
    },

    require: function (role, redirectTo) {
      api.onChange(function (s) {
        if (!s.user || (role === "owner" && s.role !== "owner")) {
          w.location.replace(redirectTo || "login.html");
        }
      });
    },

    destination: function () {
      var next = "";

      try {
        next = new URLSearchParams(w.location.search).get("next") || "";
      } catch (e) {}

      if (
        next &&
        /^[\w\-./#?=&%]+$/.test(next) &&
        next.indexOf("//") < 0 &&
        next.indexOf(":") < 0 &&
        next.charAt(0) !== "\\"
      ) {
        return next;
      }

      return state.role === "owner"
        ? CONFIG.afterLogin.owner
        : CONFIG.afterLogin.customer;
    }
  };

  w.VaqtAuth = api;

  window.__vaqtAuthInit = load(SDK + "firebase-app-compat.js")
    .then(function () {
      return load(SDK + "firebase-auth-compat.js");
    })
    .then(function () {
      if (!firebase.apps.length) {
        firebase.initializeApp(CONFIG.firebase);
      }

      auth = firebase.auth();
      auth.useDeviceLanguage();

      return auth.getRedirectResult().catch(function (e) {
        state.error = message(e);
        emit();
      }).then(function () {
        auth.onAuthStateChanged(setUser);
      });
    })
    .catch(function (e) {
      initError = message(e);
      state.error = initError;
      emit();
      throw e;
    });

})(window);
       
