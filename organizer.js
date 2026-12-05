/* Панель организатора для афиши «Театрально! Омск». Шаг 1: ссылка, вход по паролю, список мероприятий. */
(function () {
  'use strict';
  if (location.hash === '#setup') return; /* служебная страница ВК: ничего не добавляем */

  var API = 'https://teatralno-api.voznesenskijandrej91.workers.dev';
  var STORE = 'teatralno_org_session';
  var session = null; /* { token, exp } */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* токен хранится только в этой вкладке; если браузер не даёт хранилище, работаем без него */
  function loadSession() {
    try {
      var s = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      if (s && s.token && s.exp > Date.now()) session = s;
    } catch (e) {}
  }
  function saveSession(s) {
    session = s;
    try { sessionStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {}
  }
  function clearSession() {
    session = null;
    try { sessionStorage.removeItem(STORE); } catch (e) {}
  }

  /* стили берут цвета самой афиши, поэтому тёмная тема работает сама */
  var css = [
    '.org-link{display:inline-block;background:none;border:0;color:var(--muted);font:inherit;font-size:12px;cursor:pointer;padding:6px;text-decoration:underline}',
    '.org-ov{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:14px;overflow-y:auto}',
    '.org-box{background:var(--card);color:var(--text);border:1px solid var(--line);border-radius:var(--radius);width:100%;max-width:520px;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.35)}',
    '.org-box.wide{max-width:760px}',
    '.org-box h3{margin:0 0 12px;font-size:20px}',
    '.org-row{display:flex;gap:8px;justify-content:space-between;align-items:center;margin-bottom:12px}',
    '.org-in{width:100%;padding:12px;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--text);margin:6px 0 10px}',
    '.org-btn{border:0;border-radius:12px;padding:12px 16px;font:inherit;font-size:15px;font-weight:700;background:var(--accent);color:var(--accent-text);cursor:pointer}',
    '.org-btn.ghost{background:var(--chip);color:var(--text)}',
    '.org-btn[disabled]{opacity:.6;cursor:default}',
    '.org-msg{font-size:14px;margin:6px 0;min-height:18px}',
    '.org-msg.err{color:#c0392b}',
    '.org-item{border:1px solid var(--line);border-radius:14px;padding:12px;margin:8px 0}',
    '.org-item b{display:block}',
    '.org-item small{color:var(--muted);word-break:break-all}'
  ].join('\n');
  var st = el('style'); st.textContent = css; document.head.appendChild(st);

  var overlay = null;
  function closeOverlay() { if (overlay) { overlay.remove(); overlay = null; } }
  function openOverlay(wide) {
    closeOverlay();
    overlay = el('div', 'org-ov');
    var box = el('div', 'org-box' + (wide ? ' wide' : ''));
    overlay.appendChild(box);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) closeOverlay(); });
    document.body.appendChild(overlay);
    return box;
  }

  /* ---------- окно входа ---------- */
  function showLogin() {
    var box = openOverlay(false);
    box.appendChild(el('h3', '', 'Вход для организаторов'));
    var inp = el('input', 'org-in'); inp.type = 'password'; inp.placeholder = 'Пароль'; inp.autocomplete = 'current-password';
    box.appendChild(inp);
    var msg = el('div', 'org-msg'); box.appendChild(msg);
    var row = el('div', 'org-row');
    var cancel = el('button', 'org-btn ghost', 'Отмена'); cancel.onclick = closeOverlay;
    var go = el('button', 'org-btn', 'Войти');
    row.appendChild(cancel); row.appendChild(go); box.appendChild(row);

    function submit() {
      if (!inp.value) { msg.className = 'org-msg err'; msg.textContent = 'Введите пароль.'; return; }
      go.disabled = true; msg.className = 'org-msg'; msg.textContent = 'Проверяем…';
      fetch(API + '/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: inp.value })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
      }).then(function (res) {
        go.disabled = false;
        if (res.data && res.data.ok && res.data.token) {
          saveSession({ token: res.data.token, exp: Date.now() + ((res.data.expiresIn || 28800) - 60) * 1000 });
          showPanel();
        } else {
          msg.className = 'org-msg err';
          msg.textContent = res.status === 401 ? 'Неверный пароль.' : 'Не удалось войти. Попробуйте позже.';
        }
      }).catch(function () {
        go.disabled = false; msg.className = 'org-msg err'; msg.textContent = 'Нет связи с сервером. Проверьте интернет.';
      });
    }
    go.onclick = submit;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    setTimeout(function () { inp.focus(); }, 50);
  }

  /* ---------- панель ---------- */
  function showPanel() {
    var box = openOverlay(true);
    var head = el('div', 'org-row');
    head.appendChild(el('h3', '', 'Панель организатора'));
    var out = el('button', 'org-btn ghost', 'Выйти');
    out.onclick = function () { clearSession(); closeOverlay(); };
    var close = el('button', 'org-btn ghost', 'Закрыть'); close.onclick = closeOverlay;
    var btns = el('div'); btns.style.display = 'flex'; btns.style.gap = '8px';
    btns.appendChild(close); btns.appendChild(out); head.appendChild(btns);
    box.appendChild(head);
    box.appendChild(el('h3', '', 'Мероприятия'));
    var list = el('div'); box.appendChild(list);
    list.appendChild(el('div', 'org-msg', 'Загружаем…'));

    fetch(API + '/api/admin/events', { headers: { Authorization: 'Bearer ' + session.token } })
      .then(function (r) {
        if (r.status === 401) { clearSession(); showLogin(); return null; }
        return r.json();
      })
      .then(function (d) {
        if (!d) return;
        list.innerHTML = '';
        var events = (d && d.events) || [];
        if (!events.length) {
          list.appendChild(el('div', 'org-msg', 'Пока нет мероприятий. Форму создания добавим следующим шагом.'));
          return;
        }
        events.forEach(function (e) {
          var it = el('div', 'org-item');
          it.appendChild(el('b', '', String(e.title || e.name || e.slug || 'Без названия')));
          var when = e.starts_at || e.start || e.date || '';
          if (when) it.appendChild(el('div', '', String(when)));
          if (e.slug) it.appendChild(el('small', '', 'Код ссылки: ' + e.slug));
          list.appendChild(it);
        });
      })
      .catch(function () {
        list.innerHTML = '';
        var m = el('div', 'org-msg err', 'Не удалось загрузить список. Попробуйте позже.');
        list.appendChild(m);
      });
  }

  function onOrgClick() {
    loadSession();
    if (session) showPanel(); else showLogin();
  }

  /* ---------- ссылка внизу афиши ---------- */
  var foot = document.querySelector('.foot');
  if (!foot) return;
  var wrap = el('div');
  var link = el('button', 'org-link', 'Для организаторов');
  link.type = 'button';
  link.onclick = onOrgClick;
  wrap.appendChild(link);
  foot.appendChild(wrap);
})();
