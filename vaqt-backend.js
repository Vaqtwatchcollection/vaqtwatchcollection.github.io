/* Vaqt backend glue: connects the shop page to Firebase (Firestore).
   Needs vaqt-auth.js loaded first. You normally never edit this file.
   - Everyone can READ the shop data (products, WhatsApp number).
   - Only the signed-in owner can WRITE shop data and READ orders.
   - Customers can place an order without an account (create-only, see firestore.rules).
   The checks here only decide what the page shows; Firestore rules are the real lock. */
(function (w) {
  "use strict";
  var A = w.VaqtAuth; if (!A) return;
  var SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
  var CH = 250000; /* characters per stored chunk (Firestore documents are limited to 1 MB) */
  var cur = A.current(), db = null, dbPromise = null;
  A.onChange(function (s) { cur = s; });

  function isOwner() { return !!(cur && cur.role === "owner"); }
  function loadScript(src) { return new Promise(function (ok, bad) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error("load failed")); }; document.head.appendChild(s); }); }
  function onReady(fn) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn); else fn(); }

  /* Firestore is loaded after the sign-in state is known, so it always uses the right user. */
  function getDb() {
    if (db) return Promise.resolve(db);
    if (dbPromise) return dbPromise;
    dbPromise = A.whenReady()
      .then(function () { return (w.firebase && firebase.firestore) ? null : loadScript(SDK + "firebase-firestore-compat.js"); })
      .then(function () {
        if (!w.firebase || !firebase.apps || !firebase.apps.length) throw new Error("Firebase is not available");
        db = firebase.firestore();
        return db;
      })
      .catch(function (e) { dbPromise = null; throw e; });
    return dbPromise;
  }

  /* ---- shop data (products and WhatsApp number) ---- */
  function parse(raw) { try { return JSON.parse(raw); } catch (e) { return null; } }

  function loadSite() {
    return getDb().then(function (d) {
      return d.collection("site").doc("meta").get().then(function (m) {
        if (!m.exists) return null;
        var n = m.data().n || 0, jobs = [], i;
        for (i = 0; i < n; i++) jobs.push(d.collection("site").doc("c" + i).get());
        return Promise.all(jobs).then(function (docs) {
          return parse(docs.map(function (x) { return x.exists ? x.data().s : ""; }).join(""));
        });
      });
    });
  }

  /* Shows the published shop data on the page. The data that is already inside index.html stays
     on screen until the published copy arrives, and stays if anything goes wrong. */
  function showPublished() {
    return loadSite().then(function (obj) {
      if (Array.isArray(obj)) obj = { products: obj, wa: "" };
      if (!obj || !Array.isArray(obj.products) || typeof w.vaqtSetData !== "function") return;
      var embedded = null;
      try { embedded = JSON.parse(document.getElementById("vaqt-data").textContent); } catch (e) {}
      if (Array.isArray(embedded)) embedded = { products: embedded, wa: "" };
      if (embedded && JSON.stringify(embedded) === JSON.stringify(obj)) return; /* identical, nothing to redraw */
      w.vaqtSetData(obj);
    }).catch(function () { /* offline or blocked: the built-in catalogue is still shown */ });
  }

  function publishSite(html) {
    if (!isOwner()) return Promise.reject({ code: "not_writer" });
    var m = String(html).match(/<script type="application\/json" id="vaqt-data">([\s\S]*?)<\/script>/);
    if (!m) return Promise.reject({ code: "failed" });
    var raw = m[1];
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

  /* The shop page talks to "claude.use(...)": answer those calls from this site's own login and database.
     Owner-only parts ("artifact" = publish, "db" = orders) return null for everybody else. */
  w.claude = { use: function (name) {
    return A.whenReady().then(function () {
      if (name === "user") return { canEdit: function () { return Promise.resolve(isOwner()); }, isOwner: function () { return Promise.resolve(isOwner()); } };
      if (!isOwner()) return null;
      if (name === "artifact") return { publish: publishSite };
      if (name === "db") return getDb();
      return null;
    });
  } };

  /* ---- customer orders: saved without any login, so the owner can see them on the Orders page ---- */
  function str(v, max) { return String(v == null ? "" : v).slice(0, max); }
  function num(v) { v = Number(v); return isFinite(v) && v >= 0 ? Math.round(v) : 0; }
  function addOrder(o) {
    o = o || {};
    var items = (Array.isArray(o.items) ? o.items : []).slice(0, 20).map(function (it) {
      return { name: str(it && it.name, 60), col: str(it && it.col, 40), q: Math.max(1, Math.min(10, num(it && it.q) || 1)), price: num(it && it.price) };
    });
    var order = { t: Date.now(), status: "new", name: str(o.name, 80), phone: str(o.phone, 20), address: str(o.address, 400), note: str(o.note, 200), total: num(o.total), items: items };
    return getDb().then(function (d) { return d.collection("orders").add(order); })
      .catch(function () { /* never block the WhatsApp order if saving to the database fails */ });
  }
  w.VaqtBackend = { addOrder: addOrder, showPublished: showPublished };

  onReady(showPublished);
})(window);
