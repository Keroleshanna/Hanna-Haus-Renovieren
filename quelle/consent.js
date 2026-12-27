/* Hanna Haus Renovieren – Cookie-Einwilligung
   Lädt Google Analytics / Meta Pixel ERST nach Zustimmung (Consent Mode v2, Basic).
   IDs hier eintragen. Leer = Tool aus, und dann erscheint auch kein Banner. */
(function () {
  var CFG = {
    ga4: 'G-GQV0VDRG0J',
    pixel: '2613413265751523'
  };
  var KEY = 'hannas_consent_v3'; // v3: Herkunft der Anfrage gehört jetzt zu Marketing, deshalb wird einmal neu gefragt
  var loaded = {};

  function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function write(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} }

  // Reste älterer Versionen: die alte Auswahl gilt nicht mehr, Nummern von Anfragen werden im Browser nicht mehr gespeichert.
  try { localStorage.removeItem('hannas_consent_v2'); localStorage.removeItem('hannas_leads'); } catch (e) {}

  // Consent Mode v2: Standard = alles abgelehnt. Hier wird noch nichts an Google gesendet.
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { dataLayer.push(arguments); };
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500 });
  // Nur Messung, kein Remarketing: ad_personalization bleibt immer abgelehnt.
  function consentUpdate(c) {
    var m = c.marketing ? 'granted' : 'denied';
    klickKennungen(c);
    gtag('consent', 'update', { analytics_storage: c.stats ? 'granted' : 'denied', ad_storage: m, ad_user_data: m, ad_personalization: 'denied' });
  }

  // Klick-Kennungen von Anzeigen (z. B. GCLID) gehören zu Marketing. Ohne diese Einwilligung bekommt Google Analytics
  // die Seitenadresse und die vorherige Adresse ohne sie.
  var bereinigt = false;
  function ohneKlick(u) { return u.replace(/([?&])(?:gclid|gclsrc|gbraid|wbraid|dclid|fbclid)=[^&#]*/gi, '$1').replace(/&{2,}/g, '&').replace('?&', '?').replace(/[?&](?=#|$)/, ''); }
  function klickKennungen(c) {
    if (c.marketing && !bereinigt) return;
    bereinigt = !c.marketing;
    gtag('set', 'ads_data_redaction', bereinigt);
    gtag('set', { page_location: bereinigt ? ohneKlick(location.href) : location.href, page_referrer: bereinigt ? ohneKlick(document.referrer) : document.referrer });
  }

  // Eigene Geräte: einmal ?intern=1 öffnen (aus: ?intern=0). Nur für unsere Testgeräte.
  var im = /[?&]intern=([01])/.exec(location.search);
  try { if (im) { if (im[1] === '1') localStorage.setItem('hannas_intern', '1'); else localStorage.removeItem('hannas_intern'); } } catch (e) {}
  function intern() { try { return localStorage.getItem('hannas_intern') === '1'; } catch (e) { return false; } }

  // Nummer einer neuen Anfrage: anfrage.php schreibt sie nur in die Antwort auf die Absendung, die die Anfrage angelegt hat.
  // Sie bleibt nur im Speicher dieser Seite. Neu laden, zurückgehen oder ein geteilter Link zählt deshalb nie noch einmal.
  var lead = null, nr = document.querySelector('meta[name="anfrage-nr"]');
  if (nr) {
    if (/^[a-f0-9]{12}$/.test(nr.content)) lead = { id: nr.content, art: nr.getAttribute('data-art') || '' };
    var seite = nr.getAttribute('data-seite'); nr.remove();
    // Normale Adresse der Danke-Seite. Neu laden sendet dann auch das Formular nicht noch einmal.
    if (seite && history.replaceState) history.replaceState(null, '', seite);
  }

  function loadGA() {
    if (loaded.ga || !CFG.ga4) return; loaded.ga = true;
    window['ga-disable-' + CFG.ga4] = false;
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + CFG.ga4;
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', CFG.ga4, intern() ? { traffic_type: 'internal', debug_mode: true } : {});
  }
  function loadPixel() {
    if (loaded.px || !CFG.pixel) return; loaded.px = true;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    fbq('consent', 'grant'); fbq('init', CFG.pixel); fbq('track', 'PageView');
  }
  function apply(c) {
    try { clearTools(!c.stats, !c.marketing); } catch (e) {}
    consentUpdate(c);
    if (c.stats) loadGA();
    if (c.marketing) loadPixel();
    keepSource(c);
    if (lead) trackLead();
  }
  // Höchstens eine Conversion pro neuer Anfrage, und nur mit Einwilligung. Weder Server noch Browser merken sich, dass gezählt wurde.
  function trackLead() {
    if (!loaded.ga && !loaded.px) return;
    var l = lead; lead = null;
    if (loaded.ga) gtag('event', 'generate_lead', { lead_id: l.id, form_service: l.art });
    if (loaded.px) fbq('track', 'Lead', {}, { eventID: l.id });
  }
  function track(name) {
    if (loaded.ga) gtag('event', name + '_click');
    if (window.fbq && loaded.px) fbq('track', 'Contact');
  }
  // Löscht, was Google und Meta in diesem Browser abgelegt haben, je nach fehlender Einwilligung.
  // Läuft beim Widerruf und danach bei jedem Seitenaufruf, falls ein Skript beim Verlassen noch etwas geschrieben hat.
  function clearTools(stats, marketing) {
    var weg = [];
    if (stats) weg.push('_ga', '_gid', '_gat');
    if (marketing) weg.push('_fbp', '_fbc');
    if (stats || marketing) weg.push('_gcl', '_gac'); // Google Ads braucht beide Einwilligungen
    if (!weg.length) return;
    var re = new RegExp('^(' + weg.join('|') + ')');
    document.cookie.split(';').forEach(function (p) {
      var n = p.split('=')[0].trim();
      if (re.test(n)) {
        document.cookie = n + '=; Max-Age=0; path=/';
        document.cookie = n + '=; Max-Age=0; path=/; domain=.' + location.hostname.replace(/^www\./, '');
      }
    });
    [window.localStorage, window.sessionStorage].forEach(function (st) {
      Object.keys(st).forEach(function (k) {
        if (re.test(k) || (marketing && /^(lastExternalReferrer|lastExternalReferrerTime|topicsLastReferenceTime|hannas_src)$/.test(k))) st.removeItem(k);
      });
    });
  }
  // Google sammelt Ereignisse bis zu 5 Sekunden und sendet sie dann. Nach einem Widerruf darf davon nichts mehr hinaus:
  // Ab hier erlaubt diese Seite nur noch Verbindungen zur eigenen Website. Das gilt bis zum nächsten Seitenaufruf, auch für ein noch erlaubtes Tool.
  function leitungZu() {
    var m = document.createElement('meta');
    m.httpEquiv = 'Content-Security-Policy'; m.content = "connect-src 'self'; img-src 'self' data:";
    document.head.appendChild(m);
  }
  function stopTools(c) {
    if ((loaded.ga && !c.stats) || (loaded.px && !c.marketing)) leitungZu();
    if (loaded.ga && !c.stats) { window['ga-disable-' + CFG.ga4] = true; loaded.ga = false; }
    else if (loaded.ga) consentUpdate(c);
    if (loaded.px && !c.marketing) { fbq('consent', 'revoke'); loaded.px = false; }
  }
  // Widerruf in einem anderen Tab: hier sofort auch stoppen und löschen (die Herkunft liegt in jedem Tab einzeln). Nicht neu laden, sonst wäre ein halb ausgefülltes Formular weg.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    var c = read() || {};
    stopTools(c);
    try { clearTools(!c.stats, !c.marketing); } catch (x) {}
  });
  function save(stats, marketing) {
    var old = read() || {};
    var c = { stats: !!stats, marketing: !!marketing, ts: Date.now() };
    write(c); close();
    var ohneStats = old.stats && !c.stats, ohneMarketing = old.marketing && !c.marketing;
    if (ohneStats || ohneMarketing) {
      // Widerruf: zuerst die laufenden Skripte stoppen, dann löschen, dann ohne sie neu laden.
      stopTools(c);
      try { clearTools(!c.stats, !c.marketing); } catch (e) {}
      location.reload(); return;
    }
    apply(c);
  }

  var box, wahl = null;
  // Der Klick auf eine Auswahl gehört nur uns. Meta Pixel meldet sonst von selbst jeden Klick auf einen Knopf, auch den auf „Alle ablehnen“.
  // Dieser Horcher steht vor den Skripten von Google und Meta auf der Seite und kommt deshalb als Erster dran.
  window.addEventListener('click', function (e) {
    if (!box || !box.contains(e.target) || !wahl || !e.target.getAttribute('data-a')) return;
    e.stopImmediatePropagation(); wahl(e);
  }, true);
  function close() { if (box) { box.remove(); box = null; } }
  function open(byUser) {
    close();
    var saved = read(), c = saved || { stats: false, marketing: false };
    box = document.createElement('div');
    box.className = 'cc'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Cookie-Einstellungen'); box.tabIndex = -1; box.style.outline = 'none';
    box.innerHTML =
      '<div class="cc-in" style="max-height:calc(100vh - 100px);overflow:auto">' +
      '<p class="cc-t">Cookies &amp; Statistik</p>' +
      '<p>Nur mit Ihrer Einwilligung messen wir, wie unsere Website genutzt wird (Google Analytics) und ob unsere Werbung bei Google und auf Facebook/Instagram zu Anfragen führt (Google Ads, Meta Pixel). Dabei werden Cookies gesetzt und Daten an Google und Meta übermittelt, möglicherweise auch in die USA. Ihre Auswahl ist freiwillig. Sie können sie jederzeit unten auf jeder Seite unter „Cookie-Einstellungen“ ändern oder widerrufen. Mehr in der <a href="datenschutz.html">Datenschutzerklärung</a>.</p>' +
      '<div class="cc-opts"' + (saved ? '' : ' hidden') + '>' +
      '<label><input type="checkbox" checked disabled> Notwendig (immer aktiv)</label>' +
      '<label><input type="checkbox" id="cc-s"' + (c.stats ? ' checked' : '') + '> Statistik (Google Analytics: Nutzung der Website)</label>' +
      '<label><input type="checkbox" id="cc-m"' + (c.marketing ? ' checked' : '') + '> Marketing (Meta Pixel, Herkunft Ihrer Anfrage, zusammen mit Statistik auch Google Ads)</label>' +
      '</div>' +
      '<div class="cc-b">' +
      '<button type="button" class="btn small" data-a="all">Alle akzeptieren</button>' +
      '<button type="button" class="btn small" data-a="none">Alle ablehnen</button>' +
      (saved ? '<button type="button" class="btn ghost small" data-a="save">Auswahl speichern</button>' : '<button type="button" class="btn ghost small" data-a="more">Auswahl treffen</button>') +
      '</div></div>';
    document.body.appendChild(box);
    if (byUser === true) box.focus();
    wahl = function (e) {
      var a = e.target.getAttribute('data-a');
      if (a === 'all') save(true, true);
      else if (a === 'none') save(false, false);
      else if (a === 'more') {
        box.querySelector('.cc-opts').hidden = false;
        e.target.textContent = 'Auswahl speichern'; e.target.setAttribute('data-a', 'save');
      } else if (a === 'save') save(box.querySelector('#cc-s').checked, box.querySelector('#cc-m').checked);
    };
  }
  window.hannasCookies = open;

  /* Herkunft der Anfrage (Einstiegsseite, verweisende Website, Kampagne, Klick-ID): nur mit Einwilligung in Marketing.
     Ohne sie wird nichts gespeichert und nichts mitgeschickt. */
  var here = (function () {
    var q = {}, ref = '';
    location.search.replace(/^\?/, '').split('&').forEach(function (p) {
      var i = p.indexOf('='); if (i > 0) { try { q[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' ')); } catch (e) {} }
    });
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
    if (ref === location.hostname) ref = '';
    return { ad: (q.gclid || q.gbraid || q.wbraid) ? 'ja' : '', gclid: q.gclid || '', utm_source: q.utm_source || '', utm_medium: q.utm_medium || '', utm_campaign: q.utm_campaign || '', landing: location.pathname, ref: ref };
  })();
  function readSrc() { try { return JSON.parse(sessionStorage.getItem('hannas_src')); } catch (e) { return null; } }
  function keepSource(c) {
    if (!c.marketing) return;
    if (readSrc() && !here.ad && !here.utm_source) return;
    try { sessionStorage.setItem('hannas_src', JSON.stringify(here)); } catch (e) {}
  }
  function fillSource(f) {
    var c = read() || {}, s = c.marketing ? readSrc() || here : {};
    for (var k in here) {
      var el = f.querySelector('input[name="src_' + k + '"]');
      if (!el) { el = document.createElement('input'); el.type = 'hidden'; el.name = 'src_' + k; f.appendChild(el); }
      el.value = s[k] || '';
    }
  }
  Array.prototype.forEach.call(document.querySelectorAll('form.f'), function (f) {
    var begun = false, btn = f.querySelector('button[type="submit"]');
    // Einmal-Kennung pro Formular: derselbe Klick, ein erneuter Versuch oder Neuladen ist dieselbe Anfrage.
    var tok = document.createElement('input'); tok.type = 'hidden'; tok.name = 'kennung'; f.appendChild(tok);
    function newToken() {
      try { tok.value = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); } catch (e) { tok.value = ''; }
    }
    var lastSnap = null; newToken();
    f.addEventListener('focusin', function () {
      // Eigener Name: "form_start" sendet GA4 (Optimierte Analysen) schon selbst
      if (!begun && loaded.ga) { begun = true; gtag('event', 'anfrage_begonnen'); }
    });
    f.addEventListener('submit', function (e) {
      if (f.getAttribute('data-sent')) { e.preventDefault(); return; } // Doppelklick = nur eine Anfrage
      // Zurück und unverändert noch einmal senden = dieselbe Anfrage. Geänderte Angaben = neue Anfrage.
      // Versteckte Felder ganz weglassen: fillSource fügt beim ersten Absenden welche hinzu, das ist keine Änderung des Kunden.
      var snap = Array.prototype.filter.call(f.elements, function (x) { return x.type !== 'hidden' && x.type !== 'submit'; }).map(function (x) { return x.name + '=' + (x.type === 'checkbox' ? x.checked : x.type === 'radio' ? x.value + x.checked : x.value); }).join('|');
      if (lastSnap !== null && snap !== lastSnap) newToken();
      lastSnap = snap;
      f.setAttribute('data-sent', '1'); fillSource(f);
      if (btn) btn.textContent = 'Wird gesendet …';
    });
    window.addEventListener('pageshow', function () { f.removeAttribute('data-sent'); if (btn) btn.textContent = 'Anfrage senden'; });
  });

  // Klicks auf WhatsApp / Telefon messen (nur wenn eingewilligt)
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href');
    if (h.indexOf('https://wa.me') === 0) track('whatsapp');
    else if (h.indexOf('tel:') === 0) track('phone');
  });

  var active = CFG.ga4 || CFG.pixel || /[?&]cookietest=1/.test(location.search);
  var links = document.querySelectorAll('.cc-open');
  for (var i = 0; i < links.length; i++) {
    if (!active) links[i].parentNode.style.display = 'none';
    links[i].addEventListener('click', function (e) { e.preventDefault(); open(true); });
  }
  var saved = read();
  if (saved) apply(saved);
  else if (active) open();
})();
