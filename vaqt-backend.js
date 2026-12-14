/* Vaqt backend glue: connects the shop page to Firebase (or to this browser in DEMO mode).
   Needs vaqt-auth.js loaded first. You normally never edit this file. */
(function (w) {
  var A = w.VaqtAuth; if (!A) return;
  var cfg = A.CONFIG, configured = A.configured, SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var DEMO_SITE = "vaqt.demo.site", DEMO_ORD = "vaqt.demo.orders", CH = 250000;
  var cur = null, db = null, resolveAuth, authReady = new Promise(function (r) { resolveAuth = r; }), once = false;
  A.onChange(function (s) { cur = s; if (!once) { once = true; resolveAuth(s); } });

  function onReady(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn(); }
  function done() { document.documentElement.className = document.documentElement.className.replace(/\bvq-wait\b/, ""); }
  setTimeout(done, 6000);
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }

  /* ---- DEMO database (only used when Firebase is not set up) ---- */
  function localDb() {
    var subs = [];
    function read() { try { return JSON.parse(localStorage.getItem(DEMO_ORD)) || []; } catch (e) { return []; } }
    function write(a) { try { localStorage.setItem(DEMO_ORD, JSON.stringify(a)); } catch (e) {} subs.forEach(function (f) { f(); }); }
    return {
      collection: function () {
        return {
          orderBy: function () {
            return { onSnapshot: function (ok) {
              function push() { var a = read().sort(function (x, y) { return (y.t || 0) - (x.t || 0); }); ok({ docs: a.map(function (o) { return { id: o.id, data: function () { return o; } }; }) }); }
              subs.push(push); push(); return function () { subs = subs.filter(function (f) { return f !== push; }); };
            } };
          },
          add: function (o) { var a = read(); o = Object.assign({}, o, { id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) }); a.push(o); write(a); return Promise.resolve({ id: o.id }); }
        };
      },
      doc: function (p) {
        var id = String(p).split("/")[1];
        return {
          update: function (patch) { write(read().map(function (o) { return o.id === id ? Object.assign({}, o, patch) : o; })); return Promise.resolve(); },
          delete: function () { write(read().filter(function (o) { return o.id !== id; })); return Promise.resolve(); }
        };
      }
    };
  }
  function getDb() {
    if (db) return Promise.resolve(db);
    if (!configured) { db = localDb(); return Promise.resolve(db); }
    return authReady.then(function () { return (w.firebase && firebase.firestore) ? null : loadScript(SDK + "firebase-firestore-compat.js"); })
      .then(function () { db = firebase.firestore(); return db; });
  }

  /* ---- shop data (products and WhatsApp number) ---- */
  function parse(raw) { try { return JSON.parse(raw); } catch (e) { return null; } }
  function loadSite() {
    if (!configured) { var raw = null; try { raw = localStorage.getItem(DEMO_SITE); } catch (e) {} return Promise.resolve(raw ? parse(raw) : null); }
    return getDb().then(function (d) {
      return d.collection("site").doc("meta").get().then(function (m) {
        if (!m.exists) return null;
        var n = m.data().n || 0, jobs = [], i;
        for (i = 0; i < n; i++) jobs.push(d.collection("site").doc("c" + i).get());
        return Promise.all(jobs).then(function (docs) { return parse(docs.map(function (x) { return x.exists ? x.data().s : ""; }).join("")); });
      });
    });
  }
  function publishSite(html) {
    var m = html.match(/<script type="application\/json" id="vaqt-data">([\s\S]*?)<\/script>/);
    if (!m) return Promise.reject({ code: "failed" });
    var raw = m[1];
    if (!configured) {
      try { localStorage.setItem(DEMO_SITE, raw); } catch (e) { return Promise.reject({ code: "too_large" }); }
      setTimeout(function () { location.reload(); }, 300); return Promise.resolve();
    }
    return getDb().then(function (d) {
      return d.collection("site").doc("meta").get().then(function (old) {
        var oldN = old.exists ? (old.data().n || 0) : 0, n = Math.ceil(raw.length / CH), b = d.batch(), i;
        for (i = 0; i < n; i++) b.set(d.collection("site").doc("c" + i), { s: raw.slice(i * CH, (i + 1) * CH) });
        for (i = n; i < oldN; i++) b.delete(d.collection("site").doc("c" + i));
        b.set(d.collection("site").doc("meta"), { n: n, t: Date.now() });
        return b.commit();
      });
    }).then(function () { setTimeout(function () { location.reload(); }, 300); })
      .catch(function (e) { throw { code: (e && e.code === "permission-denied") ? "not_writer" : "failed" }; });
  }

  /* The shop page talks to "claude.use(...)": answer those calls from this site's own login and database. */
  w.claude = { use: function (name) {
    return authReady.then(function () {
      var owner = !!(cur && cur.role === "owner");
      if (name === "user") return { canEdit: function () { return Promise.resolve(owner); }, isOwner: function () { return Promise.resolve(owner); } };
      if (!owner) return null;
      if (name === "artifact") return { publish: publishSite };
      if (name === "db") return getDb();
      return null;
    });
  } };

  /* Customer orders are saved in the database so the owner sees them on the Orders page. */
  w.VaqtBackend = { addOrder: function (o) {
    return getDb().then(function (d) {
      var u = cur && cur.user;
      return d.collection("orders").add(Object.assign({ t: Date.now(), status: "new", uid: (u && u.uid) || "demo", authPhone: (cur && cur.phone) || "" }, o));
    }).catch(function () {});
  } };

  /* Visitors must log in first (switch off or change in vaqt-auth.js: gate) */
  if (cfg.gate === "site") {
    var here = (location.pathname.split("/").pop() || "index.html") + (location.hash || "");
    A.require("customer", "login.html?next=" + encodeURIComponent(here));
  }

  authReady.then(function () { return loadSite(); }).then(function (o) {
    if (o) onReady(function () { if (w.vaqtSetData) w.vaqtSetData(o); });
  }).catch(function () {}).then(done);

  onReady(function () {
    var b = document.getElementById("aSignOut");
    if (b) b.onclick = function () { A.signOut().then(function () { location.href = "login.html"; }); };
  });
})(window);
