/**
 * Devamsızlık Takip PWA - Veri katmanı ve UI
 * IndexedDB kullanıyor; yoksa localStorage fallback.
 */

const DB_NAME = 'DevamsizlikTakipDB';
const DB_VERSION = 1;
const STORE_SETTINGS = 'settings';
const STORE_ABSENCES = 'absences';
const SETTINGS_KEY = 'appSettings';

const DAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const ABSENCE_LIMIT_RATIO = 0.3;
const TOAST_DURATION_MS = 2800;
let toastTimeout = null;

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  if (toastTimeout) clearTimeout(toastTimeout);
  container.innerHTML = '';
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.textContent = message;
  container.appendChild(el);
  toastTimeout = setTimeout(() => {
    el.remove();
    toastTimeout = null;
  }, TOAST_DURATION_MS);
}

// ---------- Storage ----------
let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    if (db) return resolve(db);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains(STORE_SETTINGS))
        database.createObjectStore(STORE_SETTINGS);
      if (!database.objectStoreNames.contains(STORE_ABSENCES))
        database.createObjectStore(STORE_ABSENCES, { keyPath: 'id', autoIncrement: true });
    };
  });
}

function getSettings() {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_SETTINGS, 'readonly');
      const store = tx.objectStore(STORE_SETTINGS);
      const req = store.get(SETTINGS_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    })
  );
}

function saveSettings(settings) {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_SETTINGS, 'readwrite');
      const store = tx.objectStore(STORE_SETTINGS);
      store.put({ ...settings, key: SETTINGS_KEY }, SETTINGS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    })
  );
}

function getAllAbsences() {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_ABSENCES, 'readonly');
      const req = tx.objectStore(STORE_ABSENCES).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    })
  );
}

function addAbsence(record) {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_ABSENCES, 'readwrite');
      const store = tx.objectStore(STORE_ABSENCES);
      const req = store.add({
        date: record.date,
        courseCode: record.courseCode,
        hours: record.hours,
        note: record.note || ''
      });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    })
  );
}

function updateAbsence(id, record) {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_ABSENCES, 'readwrite');
      const store = tx.objectStore(STORE_ABSENCES);
      const req = store.put({
        id,
        date: record.date,
        courseCode: record.courseCode,
        hours: record.hours,
        note: record.note || ''
      });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    })
  );
}

function deleteAbsence(id) {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_ABSENCES, 'readwrite');
      const req = tx.objectStore(STORE_ABSENCES).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    })
  );
}

function clearAllAbsences() {
  return openDB().then(database =>
    new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_ABSENCES, 'readwrite');
      const req = tx.objectStore(STORE_ABSENCES).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    })
  );
}

const BACKUP_VERSION = 1;

function exportBackup() {
  const data = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: settings ? { ...settings, key: undefined } : null,
    absences: absences.map(({ id, date, courseCode, hours, note }) => ({ date, courseCode, hours, note: note || '' }))
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `devamsizlik-yedek-${formatDateISO(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importBackup(jsonString) {
  let data;
  try {
    data = JSON.parse(jsonString);
  } catch (e) {
    throw new Error('Geçersiz JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('Geçersiz yedek dosyası.');
  const { settings: impSettings, absences: impAbsences } = data;
  if (impSettings) {
    if (!Array.isArray(impSettings.courses) || !impSettings.semesterWeeks) throw new Error('Yedekte ayar yapısı eksik.');
    await saveSettings({ ...impSettings, key: SETTINGS_KEY, scheduleByDay: impSettings.scheduleByDay || {} });
    settings = await getSettings();
    if (settings?.scheduleByDay) scheduleByDay = settings.scheduleByDay;
  }
  if (Array.isArray(impAbsences) && impAbsences.length > 0) {
    await clearAllAbsences();
    for (const rec of impAbsences) {
      if (rec && rec.date && rec.courseCode != null && typeof rec.hours === 'number' && rec.hours >= 0) {
        await addAbsence({
          date: String(rec.date).slice(0, 10),
          courseCode: String(rec.courseCode),
          hours: rec.hours,
          note: rec.note != null ? String(rec.note) : ''
        });
      }
    }
  } else if (Array.isArray(impAbsences) && impAbsences.length === 0) {
    await clearAllAbsences();
  }
  await loadAbsences();
}

// ---------- Parser ----------
const COURSE_CODE_REGEX = /[A-ZİĞÜŞÖÇ]{2,4}\d{3}-\d/;

/**
 * HTML string'den #dp tablosunu parse eder.
 * Döner: { courses: [{ code, weeklyHours }], scheduleByDay: { 1: [code, ...], 2: [...], ... } }
 * Gün indeksi: 1=Pzt, 2=Salı, ..., 7=Pazar (sütun indeksi ile aynı)
 */
function parseProgramHTML(html) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const table = doc.querySelector('#dp') || doc.querySelector('table');
  if (!table || !table.tBodies[0]) return { courses: [], scheduleByDay: {} };

  const scheduleByDay = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  const courseHours = {};

  const rows = table.tBodies[0].rows;
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r].cells;
    if (cells.length < 8) continue;
    for (let col = 1; col <= 7; col++) {
      const cell = cells[col];
      const firstB = cell.querySelector('b');
      const text = firstB ? firstB.textContent.trim() : '';
      const match = text.match(COURSE_CODE_REGEX);
      if (match) {
        const code = match[0];
        scheduleByDay[col].push(code);
        courseHours[code] = (courseHours[code] || 0) + 1;
      }
    }
  }

  const courses = Object.entries(courseHours).map(([code, weeklyHours]) => ({
    code,
    weeklyHours
  }));

  return { courses, scheduleByDay };
}

/**
 * Tarihe göre haftanın günü (1=Pzt ... 7=Pazar)
 */
function getDayOfWeek(date) {
  const d = new Date(date);
  const jsDay = d.getDay();
  return jsDay === 0 ? 7 : jsDay;
}

function formatDateISO(date) {
  const d = new Date(date);
  return d.toISOString().slice(0, 10);
}

// ---------- UI state ----------
let currentView = 'home';
let settings = null;
let absences = [];
let scheduleByDay = {};

function getCoursesForDate(dateStr) {
  const date = new Date(dateStr + 'T12:00:00');
  const day = getDayOfWeek(date);
  const list = scheduleByDay[day] || [];
  return [...new Set(list)];
}

/** Seçilen günde o dersin kaç saat olduğunu döner (o günkü ders saati). */
function getHoursForCourseOnDay(day, courseCode) {
  const list = scheduleByDay[day] || [];
  return list.filter((c) => c === courseCode).length;
}

function renderTabs() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.setAttribute('role', 'tablist');
  nav.innerHTML = `
    <a href="#home" class="tab ${currentView === 'home' ? 'active' : ''}" role="tab" ${currentView === 'home' ? 'aria-current="page"' : ''}>Ana sayfa</a>
    <a href="#ayarlar" class="tab ${currentView === 'ayarlar' ? 'active' : ''}" role="tab" ${currentView === 'ayarlar' ? 'aria-current="page"' : ''}>Ayarlar</a>
    <a href="#giris" class="tab ${currentView === 'giris' ? 'active' : ''}" role="tab" ${currentView === 'giris' ? 'aria-current="page"' : ''}><span class="tab-long">Devamsızlık Girişi</span><span class="tab-short">Giriş</span></a>
    <a href="#ozet" class="tab ${currentView === 'ozet' ? 'active' : ''}" role="tab" ${currentView === 'ozet' ? 'aria-current="page"' : ''}><span class="tab-long">Ders Özeti</span><span class="tab-short">Özet</span></a>
    <a href="#liste" class="tab ${currentView === 'liste' ? 'active' : ''}" role="tab" ${currentView === 'liste' ? 'aria-current="page"' : ''}><span class="tab-long">Tüm Kayıtlar</span><span class="tab-short">Kayıtlar</span></a>
  `;
  nav.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      currentView = a.getAttribute('href').slice(1);
      window.location.hash = currentView;
      render();
    });
  });
}

function renderAyarlar() {
  const container = document.getElementById('panel-ayarlar');
  if (!container) return;
  const weeks = settings?.semesterWeeks ?? 14;
  container.innerHTML = `
    <div class="card">
      <h2>Programı yükle</h2>
      <p>Haftalık ders programı HTML dosyasını seçin veya tablo HTML'ini yapıştırın.</p>
      <input type="file" accept=".html,text/html" id="file-program" />
      <textarea id="paste-program" placeholder="Veya buraya tablo HTML'ini yapıştırın..." rows="4"></textarea>
      <button type="button" id="btn-parse">Programı işle</button>
    </div>
    <div class="card">
      <h2>Dönem ayarları</h2>
      <label>Dönem hafta sayısı</label>
      <input type="number" id="semester-weeks" min="1" max="20" value="${weeks}" />
      <button type="button" id="btn-save-settings">Kaydet</button>
    </div>
    <div class="card">
      <h2>Yedekleme</h2>
      <p class="muted">Tüm ayarlar ve devamsızlık kayıtlarınızı JSON dosyası olarak indirip daha sonra yükleyebilirsiniz.</p>
      <button type="button" id="btn-export">Yedekle (dışa aktar)</button>
      <div style="margin-top:1rem">
        <label>Yedek yükle (içe aktar)</label>
        <input type="file" id="file-import" accept=".json,application/json" />
        <textarea id="paste-import" placeholder="Veya yedek JSON içeriğini buraya yapıştırın..." rows="3" style="margin-top:0.5rem; max-width:100%"></textarea>
        <button type="button" id="btn-import-paste" style="margin-top:0.5rem">Yapıştırılan yedeği yükle</button>
      </div>
    </div>
    <div class="card" id="parsed-courses-box" style="display:none">
      <h3>Bulunan dersler</h3>
      <ul id="parsed-courses-list"></ul>
    </div>
  `;

  document.getElementById('file-program').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target.result;
      const { courses, scheduleByDay: sched } = parseProgramHTML(result);
      scheduleByDay = sched;
      settings = { ...settings, courses, scheduleByDay: sched, semesterWeeks: settings?.semesterWeeks ?? 14 };
      document.getElementById('paste-program').value = '';
      showParsedCourses(courses);
    };
    reader.readAsText(file, 'UTF-8');
  });

  document.getElementById('btn-parse').addEventListener('click', () => {
    const html = document.getElementById('paste-program').value.trim();
    if (!html) return showToast('Lütfen HTML yapıştırın veya dosya seçin.', 'error');
    const { courses, scheduleByDay: sched } = parseProgramHTML(html);
    scheduleByDay = sched;
    settings = { ...settings, courses, scheduleByDay: sched, semesterWeeks: settings?.semesterWeeks ?? 14 };
    showParsedCourses(courses);
  });

  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    const weeks = parseInt(document.getElementById('semester-weeks').value, 10);
    if (!weeks || weeks < 1) return showToast('Geçerli hafta sayısı girin.', 'error');
    if (!settings?.courses?.length) return showToast('Önce programı yükleyin.', 'error');
    settings.semesterWeeks = weeks;
    settings.scheduleByDay = scheduleByDay;
    await saveSettings(settings);
    showToast('Ayarlar kaydedildi.', 'success');
  });

  document.getElementById('btn-export').addEventListener('click', () => {
    exportBackup();
  });

  document.getElementById('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!confirm('Mevcut ayar ve devamsızlık kayıtları yedekteki verilerle değiştirilecek. Devam edilsin mi?')) {
      e.target.value = '';
      return;
    }
    try {
      const text = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsText(file, 'UTF-8');
      });
      await importBackup(text);
      showToast('Yedek yüklendi.', 'success');
      e.target.value = '';
      render();
    } catch (err) {
      showToast('Yükleme hatası: ' + (err.message || err), 'error');
    }
  });

  document.getElementById('btn-import-paste').addEventListener('click', async () => {
    const text = document.getElementById('paste-import').value.trim();
    if (!text) return showToast('Önce yedek JSON içeriğini yapıştırın.', 'error');
    if (!confirm('Mevcut ayar ve devamsızlık kayıtları yedekteki verilerle değiştirilecek. Devam edilsin mi?')) return;
    try {
      await importBackup(text);
      showToast('Yedek yüklendi.', 'success');
      document.getElementById('paste-import').value = '';
      render();
    } catch (err) {
      showToast('Yükleme hatası: ' + (err.message || err), 'error');
    }
  });

  function showParsedCourses(courses) {
    const box = document.getElementById('parsed-courses-box');
    const list = document.getElementById('parsed-courses-list');
    if (!box || !list) return;
    const weeks = settings?.semesterWeeks ?? 14;
    list.innerHTML = courses.map(c => {
      const total = c.weeklyHours * weeks;
      const maxAbs = Math.floor(total * ABSENCE_LIMIT_RATIO);
      return `<li><strong>${c.code}</strong> — ${c.weeklyHours} sa/hafta, toplam ${total} sa, max devamsızlık ${maxAbs} sa</li>`;
    }).join('');
    box.style.display = 'block';
  }

  if (settings?.courses?.length) {
    const box = document.getElementById('parsed-courses-box');
    const list = document.getElementById('parsed-courses-list');
    if (box && list) {
      const weeks = settings.semesterWeeks ?? 14;
      list.innerHTML = settings.courses.map(c => {
        const total = c.weeklyHours * weeks;
        const maxAbs = Math.floor(total * ABSENCE_LIMIT_RATIO);
        return `<li><strong>${c.code}</strong> — ${c.weeklyHours} sa/hafta, toplam ${total} sa, max devamsızlık ${maxAbs} sa</li>`;
      }).join('');
      box.style.display = 'block';
    }
  }
}

function renderGiris() {
  const container = document.getElementById('panel-giris');
  if (!container) return;
  const today = formatDateISO(new Date());
  container.innerHTML = `
    <div class="card">
      <h2>Devamsızlık girişi</h2>
      <label>Tarih</label>
      <div class="date-row">
        <input type="date" id="absence-date" value="${today}" />
        <button type="button" id="btn-today" class="btn-today">Bugün</button>
      </div>
      <div id="day-courses-info"></div>
      <div id="absence-entries"></div>
    </div>
  `;

  const dateInput = document.getElementById('absence-date');
  document.getElementById('btn-today').addEventListener('click', () => {
    dateInput.value = formatDateISO(new Date());
    updateDayAndEntries();
  });
  const dayInfo = document.getElementById('day-courses-info');
  const entriesDiv = document.getElementById('absence-entries');

  function updateDayAndEntries() {
    const dateStr = dateInput.value;
    if (!dateStr) return;
    const day = getDayOfWeek(dateStr);
    const dayName = DAY_NAMES[day === 7 ? 0 : day];
    const coursesOnDay = getCoursesForDate(dateStr);
    dayInfo.innerHTML = `<p><strong>${dayName}</strong> — Bu günde programda olan dersler: ${coursesOnDay.length ? coursesOnDay.join(', ') : 'Yok'}</p>`;

    if (!coursesOnDay.length) {
      entriesDiv.innerHTML = '<p class="muted">Bu günde programda ders yok veya önce Ayarlar\'dan programı yükleyin.</p>';
      return;
    }

    const rows = coursesOnDay.map((courseCode) => {
      const hoursOnDay = getHoursForCourseOnDay(day, courseCode);
      const existing = absences.find((a) => a.date === dateStr && a.courseCode === courseCode);
      const hasEntry = !!existing;
      return {
        courseCode,
        hoursOnDay,
        existing,
        hasEntry
      };
    });

    entriesDiv.innerHTML = rows
      .map(
        (r) => `
      <div class="entry-row" data-course="${r.courseCode}" data-id="${r.existing?.id ?? ''}">
        <span class="entry-course">${r.courseCode}</span>
        <input type="number" step="0.5" min="0" value="${r.hasEntry ? r.existing.hours : ''}" class="entry-hours" placeholder="0" />
        <span>saat</span>
        <button type="button" class="btn-fill-hours" data-hours="${r.hoursOnDay}">${r.hoursOnDay} saat</button>
        ${r.hasEntry ? `<button type="button" class="btn-save-entry">Güncelle</button><button type="button" class="btn-delete-entry">Sil</button>` : `<button type="button" class="btn-save-entry">Kaydet</button>`}
      </div>
    `
      )
      .join('');

    entriesDiv.querySelectorAll('.btn-fill-hours').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hours = parseFloat(btn.dataset.hours, 10);
        const row = btn.closest('.entry-row');
        const input = row.querySelector('.entry-hours');
        if (input) input.value = hours;
      });
    });

    entriesDiv.querySelectorAll('.btn-save-entry').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.entry-row');
        const courseCode = row.dataset.course;
        const id = row.dataset.id ? parseInt(row.dataset.id, 10) : null;
        const hours = parseFloat(row.querySelector('.entry-hours').value, 10);
        if (isNaN(hours) || hours < 0) return;
        if (id != null) {
          const rec = absences.find((a) => a.id === id);
          if (rec) await updateAbsence(id, { ...rec, hours });
        } else {
          await addAbsence({ date: dateStr, courseCode, hours });
        }
        await loadAbsences();
        updateDayAndEntries();
      });
    });

    entriesDiv.querySelectorAll('.btn-delete-entry').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.entry-row');
        const id = parseInt(row.dataset.id, 10);
        if (confirm('Bu kaydı silmek istediğinize emin misiniz?')) {
          await deleteAbsence(id);
          await loadAbsences();
          updateDayAndEntries();
        }
      });
    });
  }

  dateInput.addEventListener('change', updateDayAndEntries);
  updateDayAndEntries();
}

function renderOzet() {
  const container = document.getElementById('panel-ozet');
  if (!container) return;
  const weeks = settings?.semesterWeeks ?? 14;
  const courses = settings?.courses || [];
  const limitRatio = ABSENCE_LIMIT_RATIO;

  const byCourse = {};
  courses.forEach(c => {
    const totalHours = c.weeklyHours * weeks;
    const maxAbsence = Math.floor(totalHours * limitRatio);
    byCourse[c.code] = { code: c.code, weeklyHours: c.weeklyHours, totalHours, maxAbsence, used: 0, records: [] };
  });
  absences.forEach(a => {
    if (byCourse[a.courseCode]) {
      byCourse[a.courseCode].used += a.hours;
      byCourse[a.courseCode].records.push({ date: a.date, hours: a.hours, id: a.id });
    }
  });

  container.innerHTML = `
    <div class="card">
      <h2>Ders bazında devamsızlık özeti</h2>
      <ul class="summary-list">
        ${Object.values(byCourse).map(c => {
          const remaining = Math.max(0, c.maxAbsence - c.used);
          const over = c.used > c.maxAbsence;
          const near = !over && c.used >= c.maxAbsence * 0.8;
          const pct = c.maxAbsence > 0 ? Math.min(100, (c.used / c.maxAbsence) * 100) : 0;
          return `
            <li class="summary-item ${over ? 'over' : ''} ${near ? 'near' : ''}">
              <div class="summary-item-header">
                <strong>${c.code}</strong>
                <span>Kullanılan: ${c.used.toFixed(1)} / ${c.maxAbsence} sa (max %30) · Kalan: ${remaining.toFixed(1)} sa</span>
                ${over ? '<span class="warn">Limit aşıldı!</span>' : ''}
                ${near && !over ? '<span class="warn">Limite yaklaşıyorsunuz</span>' : ''}
              </div>
              <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-bar" style="width: ${pct}%"></div>
              </div>
            </li>
          `;
        }).join('')}
      </ul>
    </div>
  `;
}

function renderListe() {
  const container = document.getElementById('panel-liste');
  if (!container) return;
  const sorted = [...absences].sort((a, b) => b.date.localeCompare(a.date) || b.courseCode.localeCompare(a.courseCode));
  container.innerHTML = `
    <div class="card">
      <h2>Tüm devamsızlık kayıtları</h2>
      <p class="muted">Tarih seçerek düzenleyebilir veya silmek için Devamsızlık Girişi sekmesini kullanın.</p>
      <ul class="absence-list">
        ${sorted.length ? sorted.map(a => `
          <li class="absence-list-item">
            <span>${a.date}</span>
            <span>${a.courseCode}</span>
            <span>${a.hours} sa</span>
            <a href="#giris" data-date="${a.date}" title="Bu tarihte devamsızlık girişine git">Düzenle</a>
          </li>
        `).join('') : '<li class="absence-list-empty"><span class="muted">Henüz kayıt yok.</span> <a href="#giris" class="btn-cta-inline">Devamsızlık girişi</a></li>'}
      </ul>
    </div>
  `;
  container.querySelectorAll('a[data-date]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      currentView = 'giris';
      window.location.hash = 'giris';
      render();
      const dateInput = document.getElementById('absence-date');
      if (dateInput) dateInput.value = link.dataset.date;
      renderGiris();
    });
  });
}

function renderHome() {
  const container = document.getElementById('panel-home');
  if (!container) return;
  const hasSettings = settings?.courses?.length;
  container.innerHTML = `
    <div class="card welcome">
      <h1>Devamsızlık Takip</h1>
      <p>Her ders için toplam ders saatinin %30'u kadar devamsızlık hakkınız var. Bu uygulama ile gün gün devamsızlık girebilir ve ders bazında takip edebilirsiniz.</p>
      ${!hasSettings ? '<p><strong>Başlamak için haftalık programı yükleyin ve dönem hafta sayısını girin.</strong></p><a href="#ayarlar" class="btn-cta">Programı yükle</a>' : ''}
      <nav id="nav-home"></nav>
    </div>
  `;
  const navHome = document.getElementById('nav-home');
  if (navHome) {
    navHome.innerHTML = '<a href="#ayarlar">Ayarlar</a> · <a href="#giris">Devamsızlık Girişi</a> · <a href="#ozet">Ders Özeti</a> · <a href="#liste">Tüm Kayıtlar</a>';
    navHome.querySelectorAll('a').forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        currentView = a.getAttribute('href').slice(1);
        window.location.hash = currentView;
        render();
      });
    });
  }
  const cta = container.querySelector('.btn-cta');
  if (cta) {
    cta.addEventListener('click', (e) => {
      e.preventDefault();
      currentView = 'ayarlar';
      window.location.hash = 'ayarlar';
      render();
    });
  }
}

function showPanel(id) {
  ['panel-home', 'panel-ayarlar', 'panel-giris', 'panel-ozet', 'panel-liste'].forEach(pid => {
    const el = document.getElementById(pid);
    if (el) el.classList.toggle('active', pid === id);
  });
}

async function loadAbsences() {
  absences = await getAllAbsences();
}

async function loadSettings() {
  settings = await getSettings();
  if (settings?.scheduleByDay) scheduleByDay = settings.scheduleByDay;
  if (settings?.courses?.length && !Object.keys(scheduleByDay).length) {
    const defaultSchedule = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
    settings.courses.forEach(c => {
      for (let d = 1; d <= 7; d++) defaultSchedule[d].push(c.code);
    });
    scheduleByDay = defaultSchedule;
  }
}

function render() {
  const hash = (window.location.hash || '#home').slice(1);
  if (hash && ['ayarlar', 'giris', 'ozet', 'liste'].includes(hash)) currentView = hash;
  else if (hash !== 'home') currentView = 'home';

  renderTabs();
  showPanel(currentView === 'home' ? 'panel-home' : `panel-${currentView}`);

  if (currentView === 'ayarlar') renderAyarlar();
  else if (currentView === 'giris') renderGiris();
  else if (currentView === 'ozet') renderOzet();
  else if (currentView === 'liste') renderListe();
  else renderHome();
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function init() {
  registerSW();
  const loadingEl = document.getElementById('app-loading');
  const mainEl = document.getElementById('main-content');
  if (loadingEl) loadingEl.removeAttribute('hidden');
  if (mainEl) mainEl.setAttribute('aria-hidden', 'true');

  await loadSettings();
  await loadAbsences();
  if (settings?.scheduleByDay) scheduleByDay = settings.scheduleByDay;

  if (loadingEl) loadingEl.setAttribute('hidden', '');
  if (mainEl) mainEl.setAttribute('aria-hidden', 'false');
  document.body.classList.remove('loading');
  window.addEventListener('hashchange', render);
  render();
}

document.addEventListener('DOMContentLoaded', init);
