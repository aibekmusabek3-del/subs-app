/* Подписки — заметки с напоминаниями по дате */
(() => {
  const $ = (id) => document.getElementById(id);

  let items = [];
  let activeTab = 'all';
  let searchQuery = '';
  let modalActive = true;
  let toastTimer = null;
  let swReg = null;

  const CYCLE_LABELS = {
    none: 'Один раз',
    monthly: 'Ежемесячно',
    yearly: 'Ежегодно'
  };

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseLocalDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }

  function diffDaysFromToday(iso) {
    const target = parseLocalDate(iso);
    if (!target) return null;
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    return Math.round((target.getTime() - startToday.getTime()) / 86400000);
  }

  function formatDateRu(iso) {
    const d = parseLocalDate(iso);
    if (!d) return 'Без даты';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function addCycleDate(iso, cycle) {
    const base = parseLocalDate(iso) || new Date();
    const y = base.getFullYear();
    const m = base.getMonth();
    const day = base.getDate();
    if (cycle === 'yearly') {
      const next = new Date(y + 1, m, day);
      if (next.getMonth() !== m) next.setDate(0);
      return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    }
    const next = new Date(y, m + 1, 1);
    const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(day, maxDay));
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  }

  function daysWord(n) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs >= 11 && abs <= 19) return 'дней';
    if (last === 1) return 'день';
    if (last >= 2 && last <= 4) return 'дня';
    return 'дней';
  }

  function getStatus(sub) {
    if (!sub.active) {
      return { kind: 'inactive', label: 'Отключена', badgeClass: 'b-muted', diff: null, isDue: false, isSoon: false };
    }
    const diff = diffDaysFromToday(sub.date);
    if (diff === null) {
      return { kind: 'nodate', label: 'Без даты', badgeClass: 'b-muted', diff: null, isDue: false, isSoon: false };
    }
    const lead = Number(sub.leadDays) || 0;
    if (diff < 0) {
      const ago = Math.abs(diff);
      return { kind: 'overdue', label: `Просрочено ${ago} ${daysWord(ago)}`, badgeClass: 'b-danger', diff, isDue: true, isSoon: true };
    }
    if (diff === 0) {
      return { kind: 'today', label: 'Сегодня', badgeClass: 'b-warn', diff, isDue: true, isSoon: true };
    }
    if (diff <= lead) {
      return { kind: 'soon', label: `Напомнить · через ${diff} ${daysWord(diff)}`, badgeClass: 'b-warn', diff, isDue: true, isSoon: true };
    }
    if (diff <= 7) {
      return { kind: 'soon', label: `Через ${diff} ${daysWord(diff)}`, badgeClass: 'b-warn', diff, isDue: false, isSoon: true };
    }
    return { kind: 'ok', label: `Через ${diff} ${daysWord(diff)}`, badgeClass: 'b-ok', diff, isDue: false, isSoon: false };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function sortSubs(list) {
    return [...list].sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      const da = diffDaysFromToday(a.date);
      const db = diffDaysFromToday(b.date);
      if (da !== null && db !== null) return da - db;
      if (da !== null) return -1;
      if (db !== null) return 1;
      return a.name.localeCompare(b.name, 'ru');
    });
  }

  function getFiltered() {
    const q = searchQuery.trim().toLowerCase();
    return sortSubs(items).filter((sub) => {
      const st = getStatus(sub);
      if (activeTab === 'active' && !sub.active) return false;
      if (activeTab === 'inactive' && sub.active) return false;
      if (activeTab === 'soon' && !(sub.active && st.isSoon)) return false;
      if (q) {
        const hay = `${sub.name} ${sub.note} ${sub.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderNotifyState() {
    const dot = $('notifyDot');
    const lbl = $('notifyLabel');
    const enableBtn = $('enableNotifyBtn');
    const supported = 'Notification' in window;
    dot.className = 'dot';

    if (!supported) {
      lbl.textContent = 'Нет API';
      enableBtn.textContent = 'Не поддерживается';
      enableBtn.disabled = true;
      return;
    }

    const perm = Notification.permission;
    const enabled = SubsDB.getMeta().notifyEnabled;
    if (perm === 'granted' && enabled) {
      dot.classList.add('on');
      lbl.textContent = 'Вкл.';
      enableBtn.textContent = 'Отключить напоминания';
    } else if (perm === 'denied') {
      dot.classList.add('denied');
      lbl.textContent = 'Блок.';
      enableBtn.textContent = 'Заблокировано в браузере';
    } else {
      lbl.textContent = 'Уведомления';
      enableBtn.textContent = 'Включить уведомления';
    }
  }

  function render() {
    let nActive = 0, nSoon = 0, nOverdue = 0, nInactive = 0;
    const dueNames = [];
    for (const sub of items) {
      const st = getStatus(sub);
      if (!sub.active) { nInactive++; continue; }
      nActive++;
      if (st.kind === 'overdue') { nOverdue++; dueNames.push(`${sub.name} (просрочено)`); }
      else if (st.kind === 'today') { nSoon++; dueNames.push(`${sub.name} (сегодня)`); }
      else if (st.isSoon) { nSoon++; if (st.isDue) dueNames.push(`${sub.name} (через ${st.diff} ${daysWord(st.diff)})`); }
    }

    $('kpiActive').textContent = String(nActive);
    $('kpiSoon').textContent = String(nSoon);
    $('kpiOverdue').textContent = String(nOverdue);
    $('kpiInactive').textContent = String(nInactive);

    const banner = $('dueBanner');
    if (dueNames.length > 0) {
      banner.classList.remove('hidden');
      $('dueBannerTitle').textContent = dueNames.length === 1 ? 'Напоминание по дате' : `Напоминаний на сегодня: ${dueNames.length}`;
      $('dueBannerList').textContent = dueNames.join(' · ');
    } else {
      banner.classList.add('hidden');
    }

    const filtered = getFiltered();
    const listEl = $('subList');
    const emptyEl = $('emptyState');

    if (filtered.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      $('emptyTitle').textContent = searchQuery
        ? 'Ничего не найдено'
        : activeTab === 'inactive'
          ? 'Нет отключённых подписок'
          : activeTab === 'soon'
            ? 'Ближайших списаний нет'
            : 'Подписок пока нет';
      $('emptySub').textContent = searchQuery
        ? 'Попробуй другое слово в поиске.'
        : activeTab === 'soon'
          ? 'Когда укажешь дату в пределах 7 дней, подписка появится здесь.'
          : 'Добавь подписку и поставь дату напоминания.';
      $('emptyAddBtn').classList.toggle('hidden', activeTab === 'inactive' || Boolean(searchQuery));
      return;
    }

    emptyEl.classList.add('hidden');
    listEl.innerHTML = filtered.map((sub) => {
      const st = getStatus(sub);
      const letter = (sub.name || '?').trim().charAt(0).toUpperCase();
      const priceTag = sub.price !== '' && Number(sub.price) > 0
        ? `<span class="sub-price">${escapeHtml(sub.price)} ${escapeHtml(sub.currency)}</span>`
        : '';
      const cycleBadge = sub.cycle && sub.cycle !== 'none'
        ? `<span class="badge b-muted">${CYCLE_LABELS[sub.cycle]}</span>`
        : '';
      const dateBadge = sub.date
        ? `<span class="badge b-muted">${escapeHtml(formatDateRu(sub.date))}</span>`
        : '';
      const noteHtml = sub.note ? `<p class="sub-note">${escapeHtml(sub.note)}</p>` : '';
      const cardCls = ['sub-card'];
      if (!sub.active) cardCls.push('is-inactive');
      else if (st.kind === 'overdue') cardCls.push('is-overdue');
      else if (st.kind === 'today' || st.kind === 'soon') cardCls.push('is-soon');

      const renewBtn = sub.active && sub.date && sub.cycle !== 'none'
        ? `<button class="mini-btn ok-soft" data-action="renew" data-id="${escapeHtml(sub.id)}" type="button">Продлить</button>`
        : '';

      return `
        <article class="${cardCls.join(' ')}" data-id="${escapeHtml(sub.id)}">
          <div class="sub-top">
            <div class="sub-main">
              <div class="sub-avatar" aria-hidden="true">${escapeHtml(letter)}</div>
              <div class="sub-info">
                <div class="sub-name-row">
                  <h3 class="sub-name">${escapeHtml(sub.name)}</h3>
                  ${priceTag}
                </div>
                <div class="sub-meta">
                  <span class="badge ${st.badgeClass}">${escapeHtml(st.label)}</span>
                  ${dateBadge}
                  ${cycleBadge}
                </div>
                ${noteHtml}
              </div>
            </div>
            <div class="switch-wrap">
              <button type="button" class="switch ${sub.active ? 'on' : ''}" data-action="toggle" data-id="${escapeHtml(sub.id)}" role="switch" aria-checked="${sub.active}" aria-label="${sub.active ? 'Отключить' : 'Включить'} ${escapeHtml(sub.name)}"></button>
              <span class="switch-caption ${sub.active ? 'on' : ''}">${sub.active ? 'Активна' : 'Откл.'}</span>
            </div>
          </div>
          <div class="sub-actions">
            <label class="date-inline">
              <span>Дата:</span>
              <input type="date" data-action="date" data-id="${escapeHtml(sub.id)}" value="${escapeHtml(sub.date)}" aria-label="Дата напоминания для ${escapeHtml(sub.name)}" />
            </label>
            <div class="spacer"></div>
            ${renewBtn}
            <button class="mini-btn" data-action="ics" data-id="${escapeHtml(sub.id)}" type="button" title="Добавить в календарь">В календарь</button>
            <button class="mini-btn" data-action="edit" data-id="${escapeHtml(sub.id)}" type="button">Изм.</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function sendNotification(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = {
      body,
      tag: tag || 'subs-app-reminder',
      icon: './icon-192.png?v=1',
      badge: './icon-192.png?v=1',
      renotify: false
    };
    if (swReg && swReg.showNotification) {
      swReg.showNotification(title, opts).catch(() => {
        try { new Notification(title, opts); } catch {}
      });
    } else {
      try { new Notification(title, opts); } catch {}
    }
  }

  async function checkDueNotifications(force = false) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!SubsDB.getMeta().notifyEnabled && !force) return;
    const today = todayISO();
    let sent = 0;
    for (const sub of items) {
      if (!sub.active) continue;
      const st = getStatus(sub);
      if (!st.isDue) continue;
      if (!force && sub.lastNotified === today) continue;
      const when = st.diff < 0
        ? `просрочено на ${Math.abs(st.diff)} ${daysWord(Math.abs(st.diff))}`
        : st.diff === 0
          ? 'сегодня дата списания'
          : `через ${st.diff} ${daysWord(st.diff)} (${formatDateRu(sub.date)})`;
      const sum = sub.price !== '' && Number(sub.price) > 0 ? ` · ${sub.price} ${sub.currency}` : '';
      sendNotification(`Подписка: ${sub.name}`, `${when}${sum}`, `sub-${sub.id}-${today}`);
      sub.lastNotified = today;
      await SubsDB.put(sub);
      sent++;
    }
    return sent;
  }

  function exportICS(sub) {
    if (!sub.date) {
      showToast('Сначала укажи дату напоминания');
      return;
    }
    const dt = sub.date.replace(/-/g, '');
    const dObj = parseLocalDate(sub.date);
    const next = new Date(dObj.getFullYear(), dObj.getMonth(), dObj.getDate() + 1);
    const dtEnd = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
    const rrule = sub.cycle === 'monthly'
      ? 'RRULE:FREQ=MONTHLY\r\n'
      : sub.cycle === 'yearly'
        ? 'RRULE:FREQ=YEARLY\r\n'
        : '';
    const leadMin = (Number(sub.leadDays) || 0) * 1440;
    const trigger = leadMin > 0 ? `-PT${leadMin}M` : 'PT9H';
    const priceText = sub.price !== '' && Number(sub.price) > 0 ? ` (${sub.price} ${sub.currency})` : '';
    const desc = (sub.note || `Напоминание о подписке ${sub.name}`).replace(/\r?\n/g, '\\n');
    const summary = `Подписка: ${sub.name}${priceText}`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SubsApp//Reminders//RU',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${sub.id}@subs-app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `${rrule}SUMMARY:${summary}`,
      `DESCRIPTION:${desc}`,
      'BEGIN:VALARM',
      `TRIGGER:${trigger}`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${summary}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${sub.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'podpiska'}.ics`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    showToast('Файл .ics сохранён для календаря');
  }

  function openSubModal(sub = null) {
    $('subId').value = sub ? sub.id : '';
    $('subModalTitle').textContent = sub ? 'Редактировать подписку' : 'Новая подписка';
    $('subName').value = sub ? sub.name : '';
    $('subDate').value = sub ? sub.date : '';
    $('subLead').value = sub ? String(sub.leadDays) : '0';
    $('subCycle').value = sub ? sub.cycle : 'monthly';
    $('subPrice').value = sub ? sub.price : '';
    $('subCurrency').value = sub ? sub.currency : '₸';
    $('subNote').value = sub ? sub.note : '';
    modalActive = sub ? sub.active : true;
    $('subActiveSwitch').classList.toggle('on', modalActive);
    $('subActiveSwitch').setAttribute('aria-checked', String(modalActive));
    $('subDeleteBtn').classList.toggle('hidden', !sub);
    $('subIcsBtn').classList.toggle('hidden', !sub || !sub.date);
    $('subModal').classList.remove('hidden');
    setTimeout(() => $('subName').focus(), 40);
  }

  function closeModals() {
    $('subModal').classList.add('hidden');
    $('menuModal').classList.add('hidden');
  }

  function applySurface(surface) {
    const valid = ['matte', 'graphite', 'warm'].includes(surface) ? surface : 'matte';
    document.body.dataset.surface = valid;
    SubsDB.saveMeta({ surface: valid });
    document.querySelectorAll('#surfacePicker .chip-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.surface === valid);
    });
  }

  async function toggleNotifyPermission() {
    if (!('Notification' in window)) {
      showToast('Браузер не поддерживает уведомления');
      return;
    }
    const meta = SubsDB.getMeta();
    if (Notification.permission === 'granted') {
      const next = !meta.notifyEnabled;
      SubsDB.saveMeta({ notifyEnabled: next });
      renderNotifyState();
      if (next) {
        const count = await checkDueNotifications(false);
        showToast(count > 0 ? `Уведомления включены (отправлено: ${count})` : 'Уведомления включены');
      } else {
        showToast('Уведомления выключены');
      }
      return;
    }
    if (Notification.permission === 'denied') {
      showToast('Разреши уведомления в настройках браузера');
      return;
    }
    const res = await Notification.requestPermission();
    if (res === 'granted') {
      SubsDB.saveMeta({ notifyEnabled: true });
      renderNotifyState();
      await checkDueNotifications(false);
      showToast('Уведомления включены');
    } else {
      renderNotifyState();
      showToast('Разрешение не выдано');
    }
  }

  async function exportJSON() {
    const data = {
      app: 'subs-app',
      version: 1,
      exportedAt: new Date().toISOString(),
      surface: SubsDB.getMeta().surface,
      items
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `podpiski-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    showToast('Резервная копия сохранена');
  }

  async function importJSON(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawItems = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(rawItems)) throw new Error('bad format');
      items = await SubsDB.replaceAll(rawItems);
      if (parsed.surface) applySurface(parsed.surface);
      render();
      showToast(`Импортировано: ${items.length}`);
    } catch {
      showToast('Не удалось прочитать файл копии');
    }
  }

  function bindEvents() {
    $('addTopBtn').addEventListener('click', () => openSubModal(null));
    $('emptyAddBtn').addEventListener('click', () => openSubModal(null));
    $('subModalClose').addEventListener('click', closeModals);
    $('subCancelBtn').addEventListener('click', closeModals);
    $('menuBtn').addEventListener('click', () => { renderNotifyState(); $('menuModal').classList.remove('hidden'); });
    $('menuModalClose').addEventListener('click', closeModals);
    $('notifyBtn').addEventListener('click', toggleNotifyPermission);
    $('enableNotifyBtn').addEventListener('click', toggleNotifyPermission);

    $('testNotifyBtn').addEventListener('click', async () => {
      if (!('Notification' in window)) return showToast('Нет поддержки уведомлений');
      if (Notification.permission !== 'granted') {
        const res = await Notification.requestPermission();
        if (res !== 'granted') return showToast('Сначала разреши уведомления');
        SubsDB.saveMeta({ notifyEnabled: true });
        renderNotifyState();
      }
      sendNotification('Подписки — тест', 'Уведомления работают', 'subs-app-test');
      showToast('Тестовое уведомление отправлено');
    });

    $('dueBannerBtn').addEventListener('click', () => {
      activeTab = 'soon';
      document.querySelectorAll('.tab').forEach((t) => {
        const on = t.dataset.tab === 'soon';
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', String(on));
      });
      render();
    });

    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        activeTab = tab.dataset.tab;
        document.querySelectorAll('.tab').forEach((t) => {
          const on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', String(on));
        });
        render();
      });
    });

    let searchTimer = null;
    $('searchInput').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { searchQuery = e.target.value; render(); }, 80);
    });

    $('subActiveSwitch').addEventListener('click', () => {
      modalActive = !modalActive;
      $('subActiveSwitch').classList.toggle('on', modalActive);
      $('subActiveSwitch').setAttribute('aria-checked', String(modalActive));
    });

    $('subDate').addEventListener('input', () => {
      const hasId = Boolean($('subId').value);
      $('subIcsBtn').classList.toggle('hidden', !hasId || !$('subDate').value);
    });

    $('subIcsBtn').addEventListener('click', () => {
      const id = $('subId').value;
      const found = items.find((x) => x.id === id);
      if (found) exportICS({ ...found, name: $('subName').value || found.name, date: $('subDate').value, leadDays: Number($('subLead').value), cycle: $('subCycle').value, price: $('subPrice').value, currency: $('subCurrency').value, note: $('subNote').value });
    });

    $('subForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('subName').value.trim();
      if (!name) {
        $('subName').focus();
        showToast('Впиши название подписки');
        return;
      }
      const id = $('subId').value;
      const existing = id ? items.find((x) => x.id === id) : null;
      const saved = await SubsDB.put({
        ...(existing || {}),
        name,
        date: $('subDate').value,
        leadDays: Number($('subLead').value),
        cycle: $('subCycle').value,
        price: $('subPrice').value,
        currency: $('subCurrency').value,
        note: $('subNote').value,
        active: modalActive,
        lastNotified: existing && existing.date === $('subDate').value ? existing.lastNotified : ''
      });
      if (existing) items = items.map((x) => x.id === saved.id ? saved : x);
      else items.push(saved);
      closeModals();
      render();
      showToast(existing ? 'Подписка обновлена' : 'Подписка добавлена');
      checkDueNotifications(false);
    });

    $('subDeleteBtn').addEventListener('click', async () => {
      const id = $('subId').value;
      const sub = items.find((x) => x.id === id);
      if (!sub) return;
      if (!confirm(`Удалить «${sub.name}»?`)) return;
      await SubsDB.remove(id);
      items = items.filter((x) => x.id !== id);
      closeModals();
      render();
      showToast('Подписка удалена');
    });

    $('subList').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.tagName === 'INPUT') return;
      const { action, id } = btn.dataset;
      const sub = items.find((x) => x.id === id);
      if (!sub) return;

      if (action === 'toggle') {
        sub.active = !sub.active;
        const saved = await SubsDB.put(sub);
        items = items.map((x) => x.id === saved.id ? saved : x);
        render();
        showToast(saved.active ? `${saved.name} снова активна` : `${saved.name} отключена`);
      } else if (action === 'edit') {
        openSubModal(sub);
      } else if (action === 'ics') {
        exportICS(sub);
      } else if (action === 'renew') {
        sub.date = addCycleDate(sub.date, sub.cycle);
        sub.lastNotified = '';
        const saved = await SubsDB.put(sub);
        items = items.map((x) => x.id === saved.id ? saved : x);
        render();
        showToast(`Новая дата: ${formatDateRu(saved.date)}`);
      }
    });

    $('subList').addEventListener('change', async (e) => {
      const input = e.target.closest('input[data-action="date"]');
      if (!input) return;
      const sub = items.find((x) => x.id === input.dataset.id);
      if (!sub) return;
      sub.date = input.value;
      sub.lastNotified = '';
      const saved = await SubsDB.put(sub);
      items = items.map((x) => x.id === saved.id ? saved : x);
      render();
      showToast(saved.date ? `Дата для ${saved.name}: ${formatDateRu(saved.date)}` : 'Дата убрана');
      checkDueNotifications(false);
    });

    document.querySelectorAll('#surfacePicker .chip-opt').forEach((btn) => {
      btn.addEventListener('click', () => applySurface(btn.dataset.surface));
    });

    $('exportBtn').addEventListener('click', exportJSON);
    $('importInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
      e.target.value = '';
    });

    $('seedMissingBtn').addEventListener('click', async () => {
      let added = 0;
      for (const def of SubsDB.DEFAULT_SUBS) {
        if (!items.some((x) => x.name.toLowerCase() === def.name.toLowerCase())) {
          items.push(await SubsDB.put(def));
          added++;
        }
      }
      render();
      showToast(added > 0 ? `Добавлено: ${added}` : 'Все базовые подписки уже есть');
    });

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModals();
      else if (e.altKey && (e.key === 'n' || e.key === 'N' || e.key === 'т' || e.key === 'Т')) {
        e.preventDefault();
        openSubModal(null);
      } else if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        $('searchInput').focus();
      }
    });
  }

  async function init() {
    applySurface(SubsDB.getMeta().surface);
    items = await SubsDB.ensureSeeded();
    bindEvents();
    renderNotifyState();
    render();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js?v=3').then((reg) => { swReg = reg; }).catch(() => {});
    }

    setTimeout(() => checkDueNotifications(false), 600);
    setInterval(() => checkDueNotifications(false), 3600000);
  }

  init();
})();
