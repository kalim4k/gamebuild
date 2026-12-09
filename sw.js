/* Le service worker des notifications push (api/notifications.mjs).
   Il n'intercepte aucune requête : il affiche les notifications reçues
   et ouvre le lien quand on appuie dessus. Enregistré seulement quand le
   visiteur appuie sur « Recevoir les annonces » (/rejoindre) ou par
   /notifier pour les tests. */

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; }
  catch (err) { d = { texte: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titre || "Game Build", {
    body: d.texte || "",
    icon: "/media/notif-logo.png",
    badge: "/media/notif-logo-badge.png",
    tag: "gb-annonce",
    renotify: true,
    data: { lien: d.lien || "/rejoindre", id: d.id || 0 }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var d = e.notification.data || {};
  var adresse = new URL(d.lien || "/rejoindre", self.location.origin).href;
  var compte = d.id ? fetch("/api/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "clic", id: d.id }),
    keepalive: true
  })["catch"](function () {}) : Promise.resolve();
  var ouvre = self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (liste) {
    for (var i = 0; i < liste.length; i++) {
      if (liste[i].url === adresse && "focus" in liste[i]) return liste[i].focus();
    }
    return self.clients.openWindow(adresse);
  });
  e.waitUntil(Promise.all([compte, ouvre]));
});

/* Le navigateur renouvelle parfois l'abonnement : on prévient le serveur. */
self.addEventListener("pushsubscriptionchange", function (e) {
  var ancien = e.oldSubscription;
  e.waitUntil(
    fetch("/api/notifications")
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var brut = atob((j.cle + "=".repeat((4 - j.cle.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
        var cle = new Uint8Array(brut.length);
        for (var i = 0; i < brut.length; i++) cle[i] = brut.charCodeAt(i);
        return self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
      })
      .then(function (nouveau) {
        var envois = [fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "abonner", abonnement: nouveau.toJSON(), page: "renouvelé" })
        })];
        if (ancien) envois.push(fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "desabonner", endpoint: ancien.endpoint })
        }));
        return Promise.all(envois);
      })
      ["catch"](function () {})
  );
});
