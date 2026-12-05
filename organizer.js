/* Организаторы и регистрация для афиши «Театрально! Омск». Версия 3. */
(function () {
  'use strict';
  if (location.hash === '#setup') return; /* служебная страница ВК */

  var API = 'https://teatralno-api.voznesenskijandrej91.workers.dev';
  var STORE = 'teatralno_org_session';
  var CANCEL_STORE = 'teatralno_cancel_';
  var session = null; /* { token, exp } */

  /* из какой соцсети открыт виджет и кто этот человек (это сообщают сами ВК, MAX и Telegram) */
  var isVk = /[?&]vk_app_id=/.test(location.search);
  var VK_GROUP = (/[?&]vk_group_id=(\d+)/.exec(location.search) || [0, '218594573'])[1];
  var VK_APP_LINK = 'https://vk.ru/app54872044_-218594573';
  var MAX_APP_LINK = 'https://max.ru/se14792910_bot?startapp=';
  var TG_BOT_LINK = 'https://t.me/teatralno_omsk_bot?start=';
  function platformInfo() {
    try {
      if (isVk) {
        var m = /[?&]vk_user_id=(\d+)/.exec(location.search);
        return m ? { platform: 'vk', platformUser: m[1] } : {};
      }
      var w = window.WebApp;
      var mx = w && w.initData && w.initDataUnsafe && w.initDataUnsafe.user;
      if (mx && mx.id) return { platform: 'max', platformUser: String(mx.id) };
      var t = window.Telegram && window.Telegram.WebApp;
      var tg = t && t.initData && t.initDataUnsafe && t.initDataUnsafe.user;
      if (tg && tg.id) return { platform: 'tg', platformUser: String(tg.id) };
    } catch (e) {}
    return {};
  }
  /* ВК: просим разрешить сообщения от сообщества, чтобы бот мог написать о записи */
  function allowVkMessages() {
    if (!isVk || !window.vkBridge) return Promise.resolve();
    return window.vkBridge.send('VKWebAppAllowMessagesFromGroup', { group_id: Number(VK_GROUP) }).catch(function () {});
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fmtDate(s) { return String(s || '').replace('T', ' ').slice(0, 16); }

  /* ---------- сессия организатора (только в этой вкладке) ---------- */
  function loadSession() {
    try {
      var s = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      if (s && s.token && s.exp > Date.now()) session = s;
    } catch (e) {}
  }
  function saveSession(s) { session = s; try { sessionStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {} }
  function clearSession() { session = null; try { sessionStorage.removeItem(STORE); } catch (e) {} }

  /* ---------- запросы к серверу ---------- */
  function call(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (opts.auth && session) headers.Authorization = 'Bearer ' + session.token;
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
    });
  }

  /* ---------- стили (цвета берутся из самой афиши, тёмная тема работает сама) ---------- */
  var css = [
    '.org-link{display:inline-block;background:none;border:0;color:var(--muted);font:inherit;font-size:12px;cursor:pointer;padding:6px;text-decoration:underline}',
    '.org-ov{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:14px;overflow-y:auto}',
    '.org-box{background:var(--card);color:var(--text);border:1px solid var(--line);border-radius:var(--radius);width:100%;max-width:520px;padding:20px;margin:auto;box-shadow:0 10px 40px rgba(0,0,0,.35)}',
    '.org-box.wide{max-width:780px}',
    '.org-box h3{margin:0 0 12px;font-size:20px}',
    '.org-box h4{margin:14px 0 6px;font-size:16px}',
    '.org-row{display:flex;gap:8px;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap}',
    '.org-in{width:100%;padding:12px;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--text);margin:4px 0 10px}',
    'textarea.org-in{min-height:80px;resize:vertical}',
    '.org-lbl{font-size:13px;color:var(--muted);display:block}',
    '.org-btn{border:0;border-radius:12px;padding:12px 16px;font:inherit;font-size:15px;font-weight:700;background:var(--accent);color:var(--accent-text);cursor:pointer}',
    '.org-btn.small{padding:8px 12px;font-size:13px}',
    '.org-btn.ghost{background:var(--chip);color:var(--text)}',
    '.org-btn[disabled]{opacity:.6;cursor:default}',
    '.org-msg{font-size:14px;margin:6px 0;min-height:18px}',
    '.org-msg.err{color:#c0392b}',
    '.org-msg.ok{color:#1e8e4e}',
    '.org-item{border:1px solid var(--line);border-radius:14px;padding:12px;margin:8px 0}',
    '.org-item b{display:block;font-size:16px}',
    '.org-item .meta{color:var(--muted);font-size:13px;margin:2px 0}',
    '.org-tbl{width:100%;border-collapse:collapse;font-size:14px}',
    '.org-tbl td,.org-tbl th{border-bottom:1px solid var(--line);padding:6px 4px;text-align:left;vertical-align:top}',
    '.org-tbl .off{color:var(--muted);text-decoration:line-through}'
  ].join('\n');
  var st = el('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- окно ---------- */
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
  function field(box, label, type, placeholder) {
    var l = el('label', 'org-lbl', label); box.appendChild(l);
    var i = type === 'textarea' ? el('textarea', 'org-in') : el('input', 'org-in');
    if (type !== 'textarea') i.type = type;
    if (placeholder) i.placeholder = placeholder;
    box.appendChild(i);
    return i;
  }
  function setMsg(m, text, cls) { m.className = 'org-msg' + (cls ? ' ' + cls : ''); m.textContent = text; }

  /* ---------- вход ---------- */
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
      if (!inp.value) { setMsg(msg, 'Введите пароль.', 'err'); return; }
      go.disabled = true; setMsg(msg, 'Проверяем…');
      call('/api/admin/login', { method: 'POST', body: { password: inp.value } }).then(function (res) {
        go.disabled = false;
        if (res.data && res.data.ok && res.data.token) {
          saveSession({ token: res.data.token, exp: Date.now() + ((res.data.expiresIn || 28800) - 60) * 1000 });
          showPanel();
        } else {
          setMsg(msg, res.status === 401 ? 'Неверный пароль.' : 'Не удалось войти. Попробуйте позже.', 'err');
        }
      }).catch(function () { go.disabled = false; setMsg(msg, 'Нет связи с сервером. Проверьте интернет.', 'err'); });
    }
    go.onclick = submit;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    setTimeout(function () { inp.focus(); }, 50);
  }

  /* ---------- ссылка регистрации ---------- */
  function regLink(slug) { return location.origin + location.pathname + '?reg=' + slug; }

  /* ---------- панель ---------- */
  function showPanel() {
    var box = openOverlay(true);
    var head = el('div', 'org-row');
    head.appendChild(el('h3', '', 'Панель организатора'));
    var btns = el('div'); btns.style.display = 'flex'; btns.style.gap = '8px';
    var close = el('button', 'org-btn ghost small', 'Закрыть'); close.onclick = closeOverlay;
    var out = el('button', 'org-btn ghost small', 'Выйти'); out.onclick = function () { clearSession(); closeOverlay(); };
    btns.appendChild(close); btns.appendChild(out); head.appendChild(btns); box.appendChild(head);

    /* форма создания */
    var toggle = el('button', 'org-btn', '+ Создать мероприятие');
    box.appendChild(toggle);
    var form = el('div'); form.style.display = 'none'; form.style.marginTop = '12px'; box.appendChild(form);
    var fTitle = field(form, 'Название *', 'text');
    var fWhen = field(form, 'Дата и время начала (по Омску) *', 'datetime-local');
    var fVenue = field(form, 'Место', 'text');
    var fCap = field(form, 'Количество мест (пусто — без ограничения)', 'number');
    fCap.min = '1'; fCap.step = '1';
    var fDesc = field(form, 'Описание', 'textarea');
    var fMsg = el('div', 'org-msg'); form.appendChild(fMsg);
    var save = el('button', 'org-btn', 'Сохранить'); form.appendChild(save);
    toggle.onclick = function () { form.style.display = form.style.display === 'none' ? 'block' : 'none'; };

    box.appendChild(el('h4', '', 'Мероприятия'));
    var list = el('div'); box.appendChild(list);

    save.onclick = function () {
      if (!fTitle.value.trim() || !fWhen.value) { setMsg(fMsg, 'Заполните название и дату.', 'err'); return; }
      save.disabled = true; setMsg(fMsg, 'Сохраняем…');
      call('/api/admin/events', { method: 'POST', auth: true, body: {
        title: fTitle.value.trim(), startsAt: fWhen.value, venue: fVenue.value.trim(),
        description: fDesc.value.trim(), capacity: fCap.value === '' ? null : fCap.value
      } }).then(function (res) {
        save.disabled = false;
        if (res.status === 401) { clearSession(); showLogin(); return; }
        if (res.data && res.data.ok) {
          setMsg(fMsg, 'Мероприятие создано.', 'ok');
          fTitle.value = ''; fWhen.value = ''; fVenue.value = ''; fCap.value = ''; fDesc.value = '';
          loadList(list);
        } else { setMsg(fMsg, (res.data && res.data.error) || 'Не удалось сохранить.', 'err'); }
      }).catch(function () { save.disabled = false; setMsg(fMsg, 'Нет связи с сервером.', 'err'); });
    };

    loadList(list);
  }

  function loadList(list) {
    list.innerHTML = ''; list.appendChild(el('div', 'org-msg', 'Загружаем…'));
    call('/api/admin/events', { auth: true }).then(function (res) {
      if (res.status === 401) { clearSession(); showLogin(); return; }
      list.innerHTML = '';
      var events = (res.data && res.data.events) || [];
      if (!events.length) { list.appendChild(el('div', 'org-msg', 'Пока нет мероприятий.')); return; }
      /* в архив уходят отменённые и прошедшие (больше 6 часов назад) мероприятия; в базе они остаются навсегда */
      var now = Date.now();
      var when = function (e) { return Date.parse(e.starts_at) || 0; };
      var isOld = function (e) { return e.status === 'cancelled' || (when(e) && when(e) < now - 6 * 3600 * 1000); };
      var current = events.filter(function (e) { return !isOld(e); }).sort(function (a, b) { return when(a) - when(b); });
      var archive = events.filter(isOld).sort(function (a, b) { return when(b) - when(a); });
      if (!current.length) list.appendChild(el('div', 'org-msg', 'Нет предстоящих мероприятий.'));
      current.forEach(function (e) { list.appendChild(eventItem(e)); });
      if (archive.length) {
        var shelf = el('div'); shelf.style.display = 'none';
        archive.forEach(function (e) { shelf.appendChild(eventItem(e)); });
        var tog = el('button', 'org-btn ghost small', 'Архив (' + archive.length + ')');
        tog.style.marginTop = '12px';
        tog.onclick = function () {
          var open = shelf.style.display === 'none';
          shelf.style.display = open ? 'block' : 'none';
          tog.textContent = (open ? 'Скрыть архив (' : 'Архив (') + archive.length + ')';
        };
        list.appendChild(tog); list.appendChild(shelf);
      }
    }).catch(function () {
      list.innerHTML = ''; list.appendChild(el('div', 'org-msg err', 'Не удалось загрузить список. Попробуйте позже.'));
    });
  }

  function linkRow(parent, label, link) {
    parent.appendChild(el('span', 'org-lbl', label));
    var row = el('div'); row.style.display = 'flex'; row.style.gap = '6px'; row.style.alignItems = 'center';
    var inp = el('input', 'org-in'); inp.readOnly = true; inp.value = link; inp.style.margin = '2px 0 6px';
    inp.addEventListener('focus', function () { inp.select(); });
    var copy = el('button', 'org-btn small', 'Копировать'); copy.type = 'button';
    copy.onclick = function () {
      var done = function () { copy.textContent = 'Готово'; setTimeout(function () { copy.textContent = 'Копировать'; }, 1500); };
      try { navigator.clipboard.writeText(link).then(done, function () { inp.select(); }); } catch (err) { inp.select(); }
    };
    row.appendChild(inp); row.appendChild(copy); parent.appendChild(row);
  }

  function statusLabel(s) {
    return s === 'cancelled' ? ' · ОТМЕНЕНО' : (s === 'closed' ? ' · регистрация закрыта' : '');
  }

  function eventItem(e) {
    var it = el('div', 'org-item');
    it.appendChild(el('b', '', e.title + statusLabel(e.status)));
    it.appendChild(el('div', 'meta', fmtDate(e.starts_at) + (e.venue ? ' · ' + e.venue : '')));
    it.appendChild(el('div', 'meta', 'Записано: ' + (e.registered || 0) + (e.capacity ? ' из ' + e.capacity : ' (без ограничения мест)')));
    linkRow(it, 'Ссылка для браузера', regLink(e.slug));
    linkRow(it, 'Ссылка для ВК (работает после подключения к основной афише)', VK_APP_LINK + '#reg_' + e.slug);
    linkRow(it, 'Ссылка для MAX (работает после подключения к основной афише)', MAX_APP_LINK + 'reg_' + e.slug);
    linkRow(it, 'Ссылка для Telegram (работает после подключения к основной афише и обновления бота)', TG_BOT_LINK + 'reg_' + e.slug);
    var row = el('div', 'org-row'); row.style.marginBottom = '0';
    var edit = el('button', 'org-btn small', 'Изменить'); edit.onclick = function () { showEdit(e); };
    var who = el('button', 'org-btn small ghost', 'Участники'); who.onclick = function () { showAttendees(e); };
    row.appendChild(edit); row.appendChild(who); it.appendChild(row);
    return it;
  }

  /* ---------- изменение мероприятия: перенос, отмена, закрытие регистрации ---------- */
  function showEdit(e) {
    var box = openOverlay(false);
    var head = el('div', 'org-row');
    head.appendChild(el('h3', '', 'Изменить мероприятие'));
    var back = el('button', 'org-btn ghost small', '← Назад'); back.onclick = showPanel;
    head.appendChild(back); box.appendChild(head);
    var fTitle = field(box, 'Название', 'text'); fTitle.value = e.title || '';
    var fWhen = field(box, 'Дата и время начала (по Омску)', 'datetime-local');
    fWhen.value = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.starts_at || '') ? e.starts_at.slice(0, 16) : '';
    var fVenue = field(box, 'Место', 'text'); fVenue.value = e.venue || '';
    var fCap = field(box, 'Количество мест (пусто — без ограничения)', 'number'); fCap.min = '1'; fCap.step = '1';
    fCap.value = e.capacity == null ? '' : String(e.capacity);
    var fDesc = field(box, 'Описание', 'textarea'); fDesc.value = e.description || '';
    box.appendChild(el('div', 'org-msg', 'Если изменить дату или место, все записавшиеся получат сообщение о переносе (если их бот может им написать).'));
    var msg = el('div', 'org-msg'); box.appendChild(msg);
    var save = el('button', 'org-btn', 'Сохранить изменения'); box.appendChild(save);

    function send(fields, okText) {
      msg.className = 'org-msg'; msg.textContent = 'Сохраняем…';
      call('/api/admin/events/' + e.slug, { method: 'POST', auth: true, body: fields }).then(function (res) {
        if (res.status === 401) { clearSession(); showLogin(); return; }
        if (res.data && res.data.ok) {
          setMsg(msg, okText + ' Оповещений поставлено в очередь: ' + (res.data.notified || 0) + '.', 'ok');
        } else { setMsg(msg, (res.data && res.data.error) || 'Не удалось сохранить.', 'err'); }
      }).catch(function () { setMsg(msg, 'Нет связи с сервером.', 'err'); });
    }

    save.onclick = function () {
      if (!fTitle.value.trim() || !fWhen.value) { setMsg(msg, 'Заполните название и дату.', 'err'); return; }
      send({ title: fTitle.value.trim(), startsAt: fWhen.value, venue: fVenue.value.trim(),
             description: fDesc.value.trim(), capacity: fCap.value === '' ? null : fCap.value }, 'Сохранено.');
    };

    box.appendChild(el('h4', '', 'Статус'));
    var row = el('div', 'org-row');
    var toggle = el('button', 'org-btn ghost small', e.status === 'closed' ? 'Открыть регистрацию' : 'Закрыть регистрацию');
    toggle.onclick = function () {
      send({ status: e.status === 'closed' ? 'active' : 'closed' }, 'Статус изменён. Обновите список (кнопка «Назад»).');
    };
    var cancel = el('button', 'org-btn small', 'Отменить мероприятие');
    cancel.style.background = '#c0392b';
    var armed = false;
    cancel.onclick = function () {
      if (!armed) {
        armed = true; cancel.textContent = 'Точно отменить и оповестить всех?';
        setMsg(msg, 'Нажмите ещё раз, чтобы подтвердить. Записавшимся уйдёт сообщение об отмене.', 'err');
        return;
      }
      send({ status: 'cancelled' }, 'Мероприятие отменено. Обновите список (кнопка «Назад»).');
    };
    row.appendChild(toggle); row.appendChild(cancel); box.appendChild(row);
  }

  /* ---------- участники ---------- */
  function showAttendees(e) {
    var box = openOverlay(true);
    var head = el('div', 'org-row');
    head.appendChild(el('h3', '', 'Участники'));
    var back = el('button', 'org-btn ghost small', '← Назад'); back.onclick = showPanel;
    head.appendChild(back); box.appendChild(head);
    box.appendChild(el('div', 'meta', e.title + ' · ' + fmtDate(e.starts_at)));
    var body = el('div'); box.appendChild(body);
    body.appendChild(el('div', 'org-msg', 'Загружаем…'));
    call('/api/admin/events/' + e.slug + '/registrations', { auth: true }).then(function (res) {
      if (res.status === 401) { clearSession(); showLogin(); return; }
      body.innerHTML = '';
      var rows = (res.data && res.data.registrations) || [];
      if (!rows.length) { body.appendChild(el('div', 'org-msg', 'Пока никто не записался.')); return; }
      var active = rows.filter(function (r) { return r.status === 'registered'; }).length;
      body.appendChild(el('div', 'org-msg', 'Записано: ' + active + ' · отменили: ' + (rows.length - active)));
      var wrap = el('div'); wrap.style.overflowX = 'auto';
      var t = el('table', 'org-tbl');
      var hr = el('tr');
      ['Имя', 'Телефон', 'Почта', 'Статус', 'Когда'].forEach(function (h) { hr.appendChild(el('th', '', h)); });
      t.appendChild(hr);
      rows.forEach(function (r) {
        var tr = el('tr'); var cancelled = r.status !== 'registered';
        [r.name, r.phone, r.email || '—', cancelled ? 'отменил' : 'записан', fmtDate(r.created_at)].forEach(function (v) {
          tr.appendChild(el('td', cancelled ? 'off' : '', v));
        });
        t.appendChild(tr);
      });
      wrap.appendChild(t); body.appendChild(wrap);
    }).catch(function () { body.innerHTML = ''; body.appendChild(el('div', 'org-msg err', 'Не удалось загрузить участников.')); });
  }

  /* ---------- страница регистрации посетителя (?reg=код) ---------- */
  function showRegistration(slug) {
    var box = openOverlay(false);
    var body = el('div'); box.appendChild(body);
    var close = el('button', 'org-btn ghost small', 'К афише'); close.onclick = closeOverlay;
    body.appendChild(el('div', 'org-msg', 'Загружаем…'));

    function savedToken() { try { return localStorage.getItem(CANCEL_STORE + slug) || ''; } catch (e) { return ''; } }
    function saveToken(t) { try { localStorage.setItem(CANCEL_STORE + slug, t); } catch (e) {} }
    function dropToken() { try { localStorage.removeItem(CANCEL_STORE + slug); } catch (e) {} }

    function finish(text) {
      body.innerHTML = '';
      body.appendChild(el('h3', '', text));
      var row = el('div', 'org-row'); row.appendChild(close); body.appendChild(row);
    }

    function registered(info, token) {
      body.innerHTML = '';
      body.appendChild(el('h3', '', 'Вы записаны'));
      body.appendChild(el('div', 'meta', info.title + ' · ' + fmtDate(info.starts_at) + (info.venue ? ' · ' + info.venue : '')));
      var m = el('div', 'org-msg'); body.appendChild(m);
      var row = el('div', 'org-row');
      var cancel = el('button', 'org-btn ghost', 'Отменить регистрацию');
      cancel.onclick = function () {
        cancel.disabled = true;
        call('/api/registrations/cancel', { method: 'POST', body: { cancelToken: token } }).then(function (res) {
          if (res.data && res.data.ok) { dropToken(); finish('Регистрация отменена'); }
          else { dropToken(); finish((res.data && res.data.error) || 'Регистрация не найдена или уже отменена'); }
        }).catch(function () { cancel.disabled = false; setMsg(m, 'Нет связи с сервером.', 'err'); });
      };
      row.appendChild(close); row.appendChild(cancel); body.appendChild(row);
    }

    function form(info, available) {
      body.innerHTML = '';
      body.appendChild(el('h3', '', info.title));
      body.appendChild(el('div', 'meta', fmtDate(info.starts_at) + (info.venue ? ' · ' + info.venue : '')));
      if (info.description) { var d = el('p', '', info.description); d.style.whiteSpace = 'pre-line'; body.appendChild(d); }
      if (available !== null) body.appendChild(el('div', 'org-msg', 'Свободных мест: ' + available));
      var n = field(body, 'Имя *', 'text'); n.autocomplete = 'name';
      var p = field(body, 'Телефон *', 'tel'); p.autocomplete = 'tel';
      var em = field(body, 'Почта (необязательно)', 'email'); em.autocomplete = 'email';
      var m = el('div', 'org-msg'); body.appendChild(m);
      var row = el('div', 'org-row');
      var go = el('button', 'org-btn', 'Записаться');
      row.appendChild(close); row.appendChild(go); body.appendChild(row);
      go.onclick = function () {
        if (!n.value.trim() || !p.value.trim()) { setMsg(m, 'Укажите имя и телефон.', 'err'); return; }
        go.disabled = true; setMsg(m, 'Записываем…');
        var pi = platformInfo();
        allowVkMessages().then(function () {
          return call('/api/events/' + slug, { method: 'POST', body: {
            name: n.value.trim(), phone: p.value.trim(), email: em.value.trim(),
            platform: pi.platform, platformUser: pi.platformUser
          } });
        }).then(function (res) {
          go.disabled = false;
          if (res.data && res.data.ok) { saveToken(res.data.cancelToken); registered(info, res.data.cancelToken); }
          else { setMsg(m, (res.data && res.data.error) || 'Не удалось записаться.', 'err'); }
        }).catch(function () { go.disabled = false; setMsg(m, 'Нет связи с сервером.', 'err'); });
      };
    }

    call('/api/events/' + slug).then(function (res) {
      if (!res.data || !res.data.event) { finish('Мероприятие не найдено'); return; }
      var info = res.data.event, available = res.data.available;
      var token = savedToken();
      if (token) { registered(info, token); return; }
      if (info.status !== 'active') { finish('Регистрация на это мероприятие закрыта'); return; }
      if (available !== null && available <= 0) { finish('Свободных мест больше нет'); return; }
      form(info, available);
    }).catch(function () { finish('Не удалось загрузить мероприятие. Попробуйте позже.'); });
  }

  /* ---------- ссылка внизу афиши ---------- */
  function onOrgClick() { loadSession(); if (session) showPanel(); else showLogin(); }

  var foot = document.querySelector('.foot');
  if (foot) {
    var wrap = el('div');
    var link = el('button', 'org-link', 'Для организаторов');
    link.type = 'button'; link.onclick = onOrgClick;
    wrap.appendChild(link); foot.appendChild(wrap);
  }

  /* ссылка вида ...?reg=код открывает регистрацию на мероприятие */
  function findReg() {
    var m = /[?&]reg=([A-Za-z0-9]+)/.exec(location.search) || /[#&]reg_([A-Za-z0-9]+)/.exec(location.hash);
    if (m) return m[1];
    try {
      var sp = '';
      var w = window.WebApp;
      if (w && w.initDataUnsafe && w.initDataUnsafe.start_param != null) {
        var v = w.initDataUnsafe.start_param;
        sp = typeof v === 'object' ? (v.value || v.start_param || '') : String(v);
      }
      var t = window.Telegram && window.Telegram.WebApp;
      if (!sp && t && t.initDataUnsafe) sp = String(t.initDataUnsafe.start_param || '');
      var m2 = /^reg_([A-Za-z0-9]+)$/.exec(sp);
      if (m2) return m2[1];
    } catch (e) {}
    return '';
  }
  var regSlug = findReg();
  if (regSlug) showRegistration(regSlug);
})();
