/*
 * Mediastack Requests : page « Demandes » ajoutée au client web Jellyfin (et aux applis qui
 * l'embarquent). Chargé par la balise injectée dans index.html.
 * Toutes les données passent par /MediastackRequests/* avec la session Jellyfin (ApiClient).
 */
(function () {
    'use strict';
    if (window.__mediastackRequests) { return; }
    window.__mediastackRequests = true;

    var BASE = 'MediastackRequests/';
    var state = { allowed: false, view: 'search', type: 'movie', query: '', results: [], requests: [], filter: 'all', detail: null, seasons: null, busy: false };
    var root = null;

    // ---------- utilitaires ----------
    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function api() { return window.ApiClient; }
    function url(path) { return api().getUrl(BASE + path); }
    function getJSON(path) { return api().getJSON(url(path)); }
    function postJSON(path, body) {
        return api().ajax({ type: 'POST', url: url(path), data: JSON.stringify(body), contentType: 'application/json', dataType: 'json' });
    }
    function errorText(e) {
        if (e && typeof e.json === 'function') {
            return e.json().then(function (j) { return (j && j.error) || 'Erreur ' + e.status; }, function () { return 'Erreur ' + e.status; });
        }
        return Promise.resolve('Service de demandes indisponible.');
    }
    var STATUS = {
        pending: { label: 'En attente', cls: 'wait' },
        in_progress: { label: 'En téléchargement', cls: 'run' },
        available: { label: 'Disponible', cls: 'ok' },
        refused: { label: 'Refusée', cls: 'no' }
    };
    function poster(p, cls) {
        return p.posterUrl
            ? '<img class="' + cls + '" src="' + esc(p.posterUrl) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
            : '<div class="' + cls + ' msr-noposter">' + esc(p.title) + '</div>';
    }
    function when(iso) {
        var d = new Date(iso), now = new Date(), diff = (now - d) / 60000;
        if (diff < 60) { return 'il y a ' + Math.max(1, Math.round(diff)) + ' min'; }
        if (diff < 1440) { return 'il y a ' + Math.round(diff / 60) + ' h'; }
        if (diff < 2880) { return 'hier'; }
        return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    }
    function activeCount() {
        return state.requests.filter(function (r) { return r.status === 'pending' || r.status === 'in_progress'; }).length;
    }

    // ---------- styles ----------
    var css = '' +
        '.msr-overlay{position:fixed;inset:0;z-index:1250;background:#101010;color:#e8e8e8;overflow:auto;font-family:inherit;padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)}' +
        '.msr-wrap{max-width:1200px;margin:0 auto;padding:18px max(4vw,16px) 40px}' +
        '.msr-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}' +
        '.msr-top h2{margin:0;font-size:1.5em;font-weight:600}' +
        '.msr-close{background:none;border:0;color:#ddd;font-size:28px;line-height:1;cursor:pointer;padding:4px 10px;min-height:44px}' +
        '.msr-seg{display:flex;background:#262626;border-radius:8px;padding:3px;margin-left:auto}' +
        '.msr-seg button{background:none;border:0;color:#cfcfcf;padding:8px 14px;border-radius:6px;font:inherit;font-size:.9em;cursor:pointer;min-height:36px}' +
        '.msr-seg button.on{background:#3a3a3a;color:#fff}' +
        '.msr-search{display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap}' +
        '.msr-search input,.msr-search select,.msr-detail textarea{background:#262626;border:1px solid #3a3a3a;border-radius:8px;color:#fff;padding:10px 14px;font:inherit;font-size:16px}' +
        '.msr-search input{flex:1;min-width:180px}' +
        '.msr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px}' +
        '.msr-card{position:relative;min-width:0}' +
        '.msr-po{width:100%;aspect-ratio:2/3;border-radius:8px;object-fit:cover;display:block;background:#262626}' +
        '.msr-noposter{display:flex;align-items:flex-end;padding:10px;font-weight:700;background:linear-gradient(160deg,#33405a,#0c1220)}' +
        '.msr-pill{position:absolute;top:8px;left:8px;font-size:11.5px;font-weight:700;border-radius:99px;padding:3px 8px}' +
        '.msr-pill.ok,.msr-dot.ok{background:#3ccf8e;color:#062014}.msr-pill.wait,.msr-dot.wait{background:#f3b33d;color:#241800}.msr-pill.run,.msr-dot.run{background:#4aa8ff;color:#001426}.msr-pill.no,.msr-dot.no{background:#ff6b6b;color:#2a0808}' +
        '.msr-t{font-size:.95em;margin-top:8px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.msr-y{font-size:.82em;color:#9a9a9a}' +
        '.msr-btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:8px;padding:9px 14px;font:inherit;font-weight:600;font-size:.88em;background:#00a4dc;color:#001018;cursor:pointer;min-height:40px}' +
        '.msr-btn.ghost{background:#2c2c2c;color:#ccc}.msr-btn.block{width:100%;margin-top:8px}.msr-btn.block+.msr-btn.block{margin-top:6px}.msr-btn:disabled{opacity:.5;cursor:default}' +
        '.msr-detail{display:grid;grid-template-columns:220px minmax(0,1fr);gap:26px}' +
        '.msr-detail .msr-po{max-width:220px}' +
        '.msr-meta{color:#9a9a9a;margin:4px 0 12px}' +
        '.msr-ov{color:#d6d6d6;max-width:62ch;line-height:1.5}' +
        '.msr-seas{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin:12px 0 16px}' +
        '.msr-seas label{display:flex;align-items:center;gap:10px;background:#1c1c1c;border:1px solid #2c2c2c;border-radius:8px;padding:10px 12px;cursor:pointer}' +
        '.msr-seas label.dis{opacity:.55;cursor:default}' +
        '.msr-seas input{width:18px;height:18px;accent-color:#00a4dc}' +
        '.msr-seas small{margin-left:auto;color:#9a9a9a}' +
        '.msr-detail textarea{width:100%;min-height:64px;resize:vertical}' +
        '.msr-actions{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}' +
        '.msr-toast{margin-top:16px;border-radius:8px;padding:10px 14px}' +
        '.msr-toast.ok{background:#0f2d22;border:1px solid #1f6b4b;color:#bff3da}.msr-toast.err{background:#2d0f0f;border:1px solid #6b1f1f;color:#f3bfbf}' +
        '.msr-filters{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}' +
        '.msr-filters button{background:#262626;border:0;border-radius:99px;padding:6px 12px;color:#ccc;font:inherit;font-size:.85em;cursor:pointer;min-height:32px}' +
        '.msr-filters button.on{background:#00a4dc33;color:#00a4dc;font-weight:600}' +
        '.msr-rows{display:flex;flex-direction:column;gap:10px}' +
        '.msr-row{display:grid;grid-template-columns:52px minmax(0,1fr) 180px 90px;gap:16px;align-items:center;background:#1c1c1c;border:1px solid #2a2a2a;border-radius:10px;padding:10px 14px}' +
        '.msr-row .msr-po{width:52px;border-radius:5px}' +
        '.msr-ss{font-size:.82em;color:#9a9a9a}' +
        '.msr-st{display:inline-flex;align-items:center;gap:8px;font-size:.88em;font-weight:600}' +
        '.msr-dot{width:9px;height:9px;border-radius:50%;display:inline-block}' +
        '.msr-prog{height:6px;background:#333;border-radius:99px;overflow:hidden;margin-top:6px}.msr-prog b{display:block;height:100%;background:#4aa8ff}' +
        '.msr-when{font-size:.8em;color:#9a9a9a;text-align:right}' +
        '.msr-empty{color:#9a9a9a;padding:30px 0}' +
        '.msr-badge{margin-left:auto;background:#00a4dc;color:#001018;font-size:11px;font-weight:700;border-radius:99px;padding:1px 7px}' +
        '.msr-headbtn{background:none;border:0;color:inherit;cursor:pointer;padding:8px;min-width:44px;min-height:44px;display:inline-flex!important;align-items:center;justify-content:center;position:relative;vertical-align:middle}' +
        '.msr-headbtn .msr-badge{position:absolute;top:2px;right:0}' +
        '.msr-fab{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:999;background:#00a4dc;color:#001018;border-radius:50%;width:56px;height:56px;box-shadow:0 2px 8px #0008}' +
        '@media(max-width:700px){.msr-detail{grid-template-columns:minmax(0,1fr)}.msr-detail .msr-po{max-width:160px}.msr-row{grid-template-columns:44px minmax(0,1fr);}.msr-row .msr-po{width:44px}.msr-row .msr-when{display:none}.msr-row>div:nth-child(3){grid-column:2}.msr-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.msr-seg{margin-left:0}}';

    // ---------- page ----------
    function open(view) {
        if (!root) {
            root = document.createElement('div');
            root.className = 'msr-overlay';
            root.setAttribute('role', 'dialog');
            root.setAttribute('aria-label', 'Demandes');
            root.addEventListener('click', onClick);
            root.addEventListener('submit', onSubmit);
            root.addEventListener('change', onChange);
            document.body.appendChild(root);
            // Entrée d'historique : le bouton « retour » (Android compris) ferme la page
            history.pushState({ msr: true }, '');
            openedAt = location.href;
            document.body.style.overflow = 'hidden';
        }
        state.view = view || state.view;
        state.detail = null;
        render();
        if (state.view === 'mine') { loadRequests(); }
    }
    var openedAt = null;

    function close() {
        if (!root) { return; }
        root.remove();
        root = null;
        openedAt = null;
        document.body.style.overflow = '';
    }

    /** Fermeture par la croix ou Échap : retire aussi l'entrée d'historique ajoutée à l'ouverture. */
    function dismiss() {
        var ours = history.state && history.state.msr;
        close();
        if (ours) { history.back(); }
    }

    window.addEventListener('popstate', close);
    window.addEventListener('hashchange', close);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root) { dismiss(); } });
    // Navigation de Jellyfin sans événement (routeur) : la page se ferme si l'adresse change
    setInterval(function () { if (root && openedAt !== null && location.href !== openedAt) { close(); } }, 500);

    function render() {
        if (!root) { return; }
        var body;
        if (state.detail) { body = renderDetail(); }
        else if (state.view === 'mine') { body = renderMine(); }
        else { body = renderSearch(); }
        root.innerHTML = '<div class="msr-wrap"><div class="msr-top">' +
            '<button class="msr-close" data-act="close" aria-label="Fermer">' + (state.detail ? '←' : '×') + '</button>' +
            '<h2>' + (state.detail ? 'Résultats' : 'Demandes') + '</h2>' +
            (state.detail ? '' : '<div class="msr-seg" role="tablist">' +
                '<button data-act="view" data-view="search" class="' + (state.view === 'search' ? 'on' : '') + '">Rechercher</button>' +
                '<button data-act="view" data-view="mine" class="' + (state.view === 'mine' ? 'on' : '') + '">Mes demandes</button></div>') +
            '</div>' + body + '</div>';
        var input = root.querySelector('#msr-q');
        if (input && !state.query) { input.focus(); }
    }

    function renderSearch() {
        var html = '<form class="msr-search" data-form="search">' +
            '<input id="msr-q" name="q" type="search" placeholder="Titre d\'un film ou d\'une série" value="' + esc(state.query) + '" autocomplete="off">' +
            '<select name="type" aria-label="Type"><option value="movie"' + (state.type === 'movie' ? ' selected' : '') + '>Films</option><option value="show"' + (state.type === 'show' ? ' selected' : '') + '>Séries</option></select>' +
            '<button class="msr-btn" type="submit">Rechercher</button></form>';
        if (state.busy) { return html + '<p class="msr-empty">Recherche…</p>'; }
        if (state.error) { return html + '<div class="msr-toast err">' + esc(state.error) + '</div>'; }
        if (!state.results.length) {
            return html + '<p class="msr-empty">' + (state.query ? 'Aucun résultat.' : 'Cherche un film ou une série à demander.') + '</p>';
        }
        return html + '<div class="msr-grid">' + state.results.map(function (r, i) {
            var pill = '', btn;
            var open = r.request && (r.request.status === 'pending' || r.request.status === 'in_progress');
            var other = '<button class="msr-btn ghost block" data-act="version" data-i="' + i + '">Autre version</button>';
            if (r.inLibrary) {
                if (open && r.request.version) {
                    pill = '<span class="msr-pill ' + STATUS[r.request.status].cls + '">Version demandée</span>';
                } else {
                    pill = '<span class="msr-pill ok">' + (r.type === 'movie' ? 'Disponible' : 'Dans la bibliothèque') + '</span>';
                }
                btn = (r.type === 'movie'
                    ? '<button class="msr-btn ghost block" data-act="play" data-id="' + esc(r.libraryItemId) + '">Ouvrir</button>'
                    : '<button class="msr-btn block" data-act="detail" data-i="' + i + '">Compléter</button>') + other;
            } else if (open) {
                var s = STATUS[r.request.status];
                pill = '<span class="msr-pill ' + s.cls + '">' + (r.request.status === 'pending' ? 'Déjà demandé' : s.label) + '</span>';
                btn = '<button class="msr-btn ghost block" data-act="view" data-view="mine">Suivre</button>';
            } else {
                btn = '<button class="msr-btn block" data-act="detail" data-i="' + i + '">Demander</button>';
            }
            return '<div class="msr-card"><div style="position:relative">' + poster(r, 'msr-po') + pill + '</div>' +
                '<div class="msr-t" title="' + esc(r.title) + '">' + esc(r.title) + '</div>' +
                '<div class="msr-y">' + (r.type === 'show' ? 'Série' : 'Film') + (r.year ? ' · ' + esc(r.year) : '') + '</div>' + btn + '</div>';
        }).join('') + '</div>';
    }

    var REASONS = [['quality', 'Meilleure qualité'], ['vf', 'Version française'], ['vostfr', 'VOSTFR'], ['other', 'Autre (préciser dans le message)']];

    function renderDetail() {
        var r = state.detail, isShow = r.type === 'show', version = state.detailMode === 'version';
        var html = '<div class="msr-detail"><div>' + poster(r, 'msr-po') + '</div><div>' +
            '<h2 style="margin:0;font-size:1.6em">' + esc(r.title) + '</h2>' +
            '<div class="msr-meta">' + (isShow ? 'Série' : 'Film') + (r.year ? ' · ' + esc(r.year) : '') + (version ? ' · <b>autre version</b>' : '') + '</div>' +
            (r.overview ? '<p class="msr-ov">' + esc(r.overview) + '</p>' : '') +
            '<form data-form="request">';
        if (version) {
            html += '<div style="font-weight:600;margin-top:14px">Pourquoi une autre version ?</div>' +
                '<div class="msr-search" style="margin:8px 0 0"><select name="reason" aria-label="Motif">' +
                REASONS.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select></div>';
        }
        if (isShow) {
            html += '<div style="font-weight:600;margin-top:14px">' + (version ? 'Saisons à remplacer ou compléter d\'une autre version' : 'Saisons à demander') + '</div>';
            if (!state.seasons) {
                html += '<p class="msr-empty" style="padding:10px 0">Chargement des saisons…</p>';
            } else if (!state.seasons.known) {
                html += '<div class="msr-search" style="margin:10px 0"><input name="seasonsText" placeholder="Numéros de saisons, ex. 1-3, 5" inputmode="numeric"></div>';
            } else {
                html += '<div class="msr-seas">' + state.seasons.seasons.map(function (s) {
                    var have = state.seasons.available.indexOf(s.number) >= 0;
                    // Demande normale : saisons absentes ; autre version : saisons déjà présentes
                    var off = version ? !have : have;
                    return '<label class="' + (off ? 'dis' : '') + '"><input type="checkbox" name="season" value="' + s.number + '"' + (off ? ' disabled' : (version ? '' : ' checked')) + '>Saison ' + s.number +
                        '<small>' + (have ? (version ? 'dans la bibliothèque' : 'déjà disponible') : (version ? 'absente' : (s.episodeCount ? s.episodeCount + ' épisodes' : ''))) + '</small></label>';
                }).join('') + (version ? '' : '<label><input type="checkbox" name="future">Toutes les futures saisons</label>') + '</div>';
            }
        }
        html += '<div style="font-weight:600;margin:12px 0 6px">Message pour l\'admin (facultatif)</div>' +
            '<textarea name="message" maxlength="1000" placeholder="' + (version ? 'Ex. en 4K, avec la piste VFF…' : 'En VF si possible…') + '"></textarea>' +
            '<div class="msr-actions"><button class="msr-btn" type="submit"' + (state.busy ? ' disabled' : '') + '>' + submitLabel() + '</button>' +
            '<button class="msr-btn ghost" type="button" data-act="back">Annuler</button></div></form>';
        if (state.toast) { html += '<div class="msr-toast ' + state.toast.cls + '">' + esc(state.toast.text) + '</div>'; }
        return html + '</div></div>';
    }

    function submitLabel() {
        var version = state.detailMode === 'version';
        if (!state.detail || state.detail.type !== 'show' || !root) { return version ? 'Demander cette version' : 'Demander'; }
        var n = root.querySelectorAll('input[name=season]:checked').length;
        return n > 0 ? 'Demander ' + n + ' saison' + (n > 1 ? 's' : '') + (version ? ' (autre version)' : '') : 'Demander';
    }

    function renderMine() {
        if (state.busy && !state.requests.length) { return '<p class="msr-empty">Chargement…</p>'; }
        if (state.error) { return '<div class="msr-toast err">' + esc(state.error) + '</div>'; }
        var counts = { all: state.requests.length, open: 0, available: 0, refused: 0 };
        state.requests.forEach(function (r) {
            if (r.status === 'pending' || r.status === 'in_progress') { counts.open++; }
            if (r.status === 'available') { counts.available++; }
            if (r.status === 'refused') { counts.refused++; }
        });
        var f = [['all', 'Toutes'], ['open', 'En cours'], ['available', 'Disponibles'], ['refused', 'Refusées']];
        var list = state.requests.filter(function (r) {
            return state.filter === 'all' || (state.filter === 'open' ? (r.status === 'pending' || r.status === 'in_progress') : r.status === state.filter);
        });
        return '<div class="msr-filters">' + f.map(function (x) {
            return '<button data-act="filter" data-f="' + x[0] + '" class="' + (state.filter === x[0] ? 'on' : '') + '">' + x[1] + ' · ' + counts[x[0]] + '</button>';
        }).join('') + '</div>' + (list.length ? '<div class="msr-rows">' + list.map(function (r) {
            var s = STATUS[r.status] || STATUS.pending;
            var label = r.status === 'refused' && r.adminNote ? 'Refusée : ' + r.adminNote : s.label;
            var prog = r.status === 'in_progress' && r.progress !== null && r.progress !== undefined
                ? '<div class="msr-prog"><b style="width:' + Math.round(r.progress * 100) + '%"></b></div><div class="msr-ss">' + Math.round(r.progress * 100) + ' %</div>' : '';
            return '<div class="msr-row">' + poster(r, 'msr-po') +
                '<div><div style="font-weight:600">' + esc(r.title) + '</div><div class="msr-ss">' + (r.type === 'show' ? 'Série' + (r.seasonsLabel ? ' · ' + esc(r.seasonsLabel) : '') : 'Film' + (r.year ? ' · ' + esc(r.year) : '')) + (r.versionReason ? ' · autre version (' + esc(r.versionReasonLabel) + ')' : '') + '</div></div>' +
                '<div><span class="msr-st"><i class="msr-dot ' + s.cls + '"></i>' + esc(label) + '</span>' + prog + '</div>' +
                '<div class="msr-when">' + esc(when(r.createdAt)) + '</div></div>';
        }).join('') + '</div>' : '<p class="msr-empty">Aucune demande ici.</p>');
    }

    // ---------- actions ----------
    function onClick(e) {
        var el = e.target.closest('[data-act]');
        if (!el) { return; }
        var act = el.getAttribute('data-act');
        if (act === 'close') {
            if (state.detail) { state.detail = null; state.toast = null; render(); } else { dismiss(); }
        } else if (act === 'view') {
            state.view = el.getAttribute('data-view'); state.detail = null; state.error = null; render();
            if (state.view === 'mine') { loadRequests(); }
        } else if (act === 'filter') {
            state.filter = el.getAttribute('data-f'); render();
        } else if (act === 'detail') {
            showDetail(state.results[+el.getAttribute('data-i')], 'new');
        } else if (act === 'version') {
            showDetail(state.results[+el.getAttribute('data-i')], 'version');
        } else if (act === 'back') {
            state.detail = null; state.toast = null; render();
        } else if (act === 'play') {
            var id = el.getAttribute('data-id');
            dismiss();
            setTimeout(function () { window.location.hash = '#/details?id=' + encodeURIComponent(id); }, 50);
        }
    }
    function onChange(e) {
        if (e.target.name === 'season') {
            var b = root.querySelector('form[data-form=request] button[type=submit]');
            if (b) { b.textContent = submitLabel(); }
        }
    }
    function field(form, name) { return form.elements.namedItem(name); }

    function onSubmit(e) {
        e.preventDefault();
        var form = e.target;
        if (form.getAttribute('data-form') === 'search') {
            state.query = field(form, 'q').value.trim();
            state.type = field(form, 'type').value;
            search();
        } else if (form.getAttribute('data-form') === 'request') {
            sendRequest(form);
        }
    }

    function search() {
        if (state.query.length < 2) { return; }
        state.busy = true; state.error = null; render();
        getJSON('Search?type=' + encodeURIComponent(state.type) + '&query=' + encodeURIComponent(state.query)).then(function (data) {
            state.results = data.results || [];
        }, function (err) {
            return errorText(err).then(function (t) { state.error = t; state.results = []; });
        }).then(function () { state.busy = false; render(); });
    }

    function showDetail(item, mode) {
        state.detail = item; state.detailMode = mode || 'new'; state.seasons = null; state.toast = null;
        render();
        if (item.type === 'show') {
            getJSON('Seasons/' + item.tmdbId).then(function (s) { state.seasons = s; }, function () {
                state.seasons = { known: false, seasons: [], available: [] };
            }).then(function () { if (state.detail === item) { render(); } });
        }
    }

    function parseSeasons(text) {
        var out = [];
        String(text || '').split(/[,;\s]+/).forEach(function (part) {
            var m = part.match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
            if (!m) { return; }
            var a = +m[1], b = m[2] ? +m[2] : a;
            for (var i = Math.min(a, b); i <= Math.max(a, b) && i < 100; i++) { out.push(i); }
        });
        return out;
    }

    function sendRequest(form) {
        var r = state.detail, seasons = [], future = false, version = state.detailMode === 'version';
        if (r.type === 'show') {
            seasons = Array.prototype.map.call(form.querySelectorAll('input[name=season]:checked'), function (i) { return +i.value; });
            if (field(form, 'seasonsText')) { seasons = parseSeasons(field(form, 'seasonsText').value); }
            future = !version && !!(field(form, 'future') && field(form, 'future').checked);
            if (!seasons.length && !future) {
                state.toast = { cls: 'err', text: 'Choisis au moins une saison.' }; render(); return;
            }
        }
        state.busy = true; render();
        var body = {
            type: r.type, tmdbId: r.tmdbId, imdbId: r.imdbId, title: r.title, year: r.year, posterUrl: r.posterUrl,
            overview: r.overview, seasons: seasons, futureSeasons: future, message: field(form, 'message').value
        };
        if (version) {
            body.versionReason = field(form, 'reason').value;
            body.libraryItemId = r.libraryItemId;
        }
        postJSON('Requests', body).then(function (data) {
            var created = data && data.created;
            state.toast = { cls: 'ok', text: created ? 'Demande envoyée. Tu la retrouves dans « Mes demandes » ; l\'admin a été prévenu.' : (version ? 'Une autre version de ce titre est déjà demandée : tu peux la suivre dans « Mes demandes ».' : 'Ce titre est déjà demandé : tu peux le suivre dans « Mes demandes ».') };
            r.request = data && data.request ? { status: data.request.status, version: !!data.request.versionReason } : r.request;
            loadRequests(true);
        }, function (err) {
            return errorText(err).then(function (t) { state.toast = { cls: 'err', text: t }; });
        }).then(function () { state.busy = false; render(); });
    }

    function loadRequests(silent) {
        if (!silent) { state.busy = true; state.error = null; render(); }
        return getJSON('Requests').then(function (data) {
            state.requests = data.requests || [];
        }, function (err) {
            return errorText(err).then(function (t) { if (!silent) { state.error = t; } });
        }).then(function () { state.busy = false; render(); updateBadges(); });
    }

    // ---------- entrée de menu ----------
    var ICON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M19 3H5a2 2 0 0 0-2 2v14l4-4h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-6 9h-2v-2H9V8h2V6h2v2h2v2h-2z"/></svg>';

    // Ne modifie le DOM que si la valeur change : sinon l'observateur ci-dessous se relancerait sans fin
    var startedAt = Date.now();
    var placements = 0; // borne les replacements si le bouton reste invisible
    var placementsHref = location.href;

    function log(msg) { try { console.info('[Mediastack Requests] ' + msg); } catch (e) { /* console absente */ } }

    // Jellyfin 12 garde l'ancienne barre dans la page, masquée : on ne retient que des éléments affichés
    function visible(el) { return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; }
    function firstVisible(selector) {
        var list = document.querySelectorAll(selector);
        for (var i = 0; i < list.length; i++) { if (visible(list[i])) { return list[i]; } }
        return null;
    }

    function placeHeaderButton(btn) {
        var legacy = firstVisible('.headerRight');
        if (legacy) {
            legacy.insertBefore(btn, legacy.firstChild);
            return 'barre classique';
        }
        var search = firstVisible('header a[href*="search"], header button[aria-label*="echerch"], header button[aria-label*="earch"], header [title*="echerch"], header [title*="earch"], .headerSearchButton');
        var item = search && search.closest('a,button');
        if (item && item.parentNode) {
            item.parentNode.insertBefore(btn, item);
            return 'barre d\'application';
        }
        var toolbar = firstVisible('header .MuiToolbar-root, .MuiAppBar-root .MuiToolbar-root, .skinHeader');
        if (toolbar) {
            toolbar.appendChild(btn);
            return 'fin de la barre';
        }
        if (Date.now() - startedAt < 5000) { return null; } // la barre n'est peut-être pas encore affichée
        btn.classList.add('msr-fab');
        document.body.appendChild(btn);
        return 'bouton flottant';
    }

    function updateBadges() {
        var n = String(activeCount());
        document.querySelectorAll('[data-msr-badge]').forEach(function (b) {
            if (b.textContent !== n) { b.textContent = n; }
            var hide = n === '0';
            if (b.hidden !== hide) { b.hidden = hide; }
        });
    }

    /** Lecteur vidéo de Jellyfin (route « video ») : aucun bouton par-dessus la vidéo. */
    function inPlayback() {
        return /^#\/video\b/.test(location.hash) || /\/video\/?$/.test(location.pathname)
            || !!firstVisible('.videoPlayerContainer');
    }

    function addEntries() {
        if (!state.allowed) { return; }
        if (inPlayback()) {
            document.querySelectorAll('.msr-headbtn').forEach(function (b) { b.remove(); });
            return;
        }
        // Menu latéral du client web (mise en page classique)
        var drawer = document.querySelector('.mainDrawer-scrollContainer');
        if (drawer && !drawer.querySelector('[data-msr-entry]')) {
            var section = document.createElement('div');
            section.setAttribute('data-msr-entry', '');
            section.innerHTML = '<h3 class="sidebarHeader">Mediastack</h3>' +
                '<a is="emby-linkbutton" class="navMenuOption lnkMediaFolder" href="#" style="display:flex;align-items:center">' +
                '<span class="material-icons navMenuOptionIcon" aria-hidden="true">add_to_queue</span>' +
                '<span class="navMenuOptionText">Demandes</span><span class="msr-badge" data-msr-badge hidden></span></a>';
            section.querySelector('a').addEventListener('click', function (e) { e.preventDefault(); open('search'); });
            var anchor = drawer.querySelector('.userMenuOptions') || drawer.querySelector('.adminMenuOptions');
            if (anchor) { drawer.insertBefore(section, anchor); } else { drawer.appendChild(section); }
        }
        // Barre du haut : mise en page classique (.headerRight) ou barre d'application de Jellyfin 12,
        // où l'on se place juste avant le bouton de recherche ; à défaut, bouton flottant.
        // La limite de replacements vaut pour un écran : elle repart à zéro à chaque navigation
        if (location.href !== placementsHref) { placementsHref = location.href; placements = 0; }
        var current = document.querySelector('.msr-headbtn');
        if (current && placements < 30 && (current.classList.contains('msr-fab') ? (firstVisible('.headerRight') || firstVisible('header')) : !visible(current))) {
            current.remove();
            current = null;
        }
        if (!current) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'msr-headbtn';
            btn.setAttribute('data-msr-entry', '');
            btn.setAttribute('title', 'Demandes');
            btn.setAttribute('aria-label', 'Demandes');
            btn.innerHTML = ICON + '<span class="msr-badge" data-msr-badge hidden></span>';
            btn.addEventListener('click', function () { open('search'); });
            var placed = placeHeaderButton(btn);
            if (placed) { placements++; log('bouton « Demandes » ajouté : ' + placed); }
        }
        updateBadges();
    }

    function start() {
        if (!api() || !api().getCurrentUserId || !api().getCurrentUserId()) { return false; }
        var style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        log('chargé, vérification du droit de demande…');
        getJSON('Me').then(function (me) {
            state.allowed = !!(me && me.allowed);
            log(state.allowed ? 'droit de demande : oui' : 'droit de demande : non' + (me && me.reachable === false ? ' (admin injoignable)' : ''));
            if (!state.allowed) { return; }
            addEntries();
            // Le client web reconstruit son menu en naviguant : on repasse au plus toutes les 500 ms,
            // en ignorant les changements faits par ce script
            var scheduled = false;
            new MutationObserver(function (mutations) {
                if (scheduled) { return; }
                var external = mutations.some(function (m) {
                    var t = m.target;
                    return !(t.closest && (t.closest('[data-msr-entry]') || t.closest('.msr-overlay')));
                });
                if (!external) { return; }
                scheduled = true;
                setTimeout(function () { scheduled = false; addEntries(); }, 500);
            }).observe(document.body, { childList: true, subtree: true });
            // Filet de sécurité : la barre peut devenir visible sans changement du DOM (classe CSS)
            setInterval(addEntries, 2000);
            loadRequests(true);
        }, function (e) { log('vérification impossible (' + (e && e.status ? 'HTTP ' + e.status : e) + ')'); });
        return true;
    }

    // Le client web crée ApiClient puis connecte l'utilisateur : on attend la session
    var tries = 0;
    var timer = setInterval(function () {
        if (start() || ++tries > 120) { clearInterval(timer); }
    }, 1000);
})();
