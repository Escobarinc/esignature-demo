/* eSignature – sdílená data prototypu (bez serveru).
   Firma, dokumenty a smlouvy leží v localStorage tohoto prohlížeče, soubory PDF v IndexedDB.
   V ostrém provozu to celé nahradí server v CLARIX CRM. */
(function () {
  const KEY = 'esig2';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { return false; } };
  const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

  /* ---------- knihovna polí (dlaždice) ---------- */
  const FIELDS = [
    { key: 'jmeno',      label: 'Jméno a příjmení',            hint: 'Vždy povinné, podepisující',     locked: true,  type: 'text',  ph: 'Jan Novák', ac: 'name' },
    { key: 'email',      label: 'E-mail',                      hint: 'Pošleme na něj podepsanou smlouvu', locked: true, type: 'email', ph: 'jan@example.cz', ac: 'email' },
    { key: 'telefon',    label: 'Telefon',                     hint: 'Na něj přijde SMS kód k podpisu', locked: true, type: 'tel', ph: '+420 777 123 456', ac: 'tel' },
    { key: 'narozeni',   label: 'Datum narození',              hint: 'Např. u investic a půjček',      type: 'date' },
    { key: 'rc',         label: 'Rodné číslo',                 hint: 'Jen když ho smlouva opravdu vyžaduje', type: 'text', ph: '800101/1234' },
    { key: 'adresa',     label: 'Trvalá adresa',               hint: 'Ulice, číslo, PSČ, obec',        type: 'text', ph: 'Dlouhá 12, 110 00 Praha 1', ac: 'street-address' },
    { key: 'koresp',     label: 'Korespondenční adresa',       hint: 'Když se liší od trvalé',         type: 'text', ph: 'Krátká 3, 602 00 Brno' },
    { key: 'doklad',     label: 'Číslo dokladu totožnosti',    hint: 'Občanský průkaz nebo pas',       type: 'text', ph: '123456789' },
    { key: 'ucet',       label: 'Číslo bankovního účtu',       hint: 'Pro výplatu nebo kontrolu platby', type: 'text', ph: '123456789/0800' },
    { key: 'castka',     label: 'Částka',                      hint: 'Kolik zákazník kupuje nebo investuje', type: 'number', ph: '250000' },
    { key: 'firma',      label: 'Firma a IČO',                 hint: 'Když podepisuje za firmu',       type: 'text', ph: 'Novák s.r.o., IČO 12345678' }
  ];

  /* ---------- IndexedDB pro soubory ---------- */
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('esig-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function putFile(id, blob) {
    const db = await idb();
    return new Promise((res, rej) => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(blob, id); t.oncomplete = res; t.onerror = () => rej(t.error); });
  }
  async function getFile(id) {
    const db = await idb();
    return new Promise((res, rej) => { const q = db.transaction('files').objectStore('files').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
  }
  async function delFile(id) {
    const db = await idb();
    return new Promise(res => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').delete(id); t.oncomplete = res; t.onerror = res; });
  }

  /* ---------- validace ---------- */
  const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((v || '').trim());
  const isPhone = v => (v || '').replace(/\D/g, '').length >= 9;
  const isIco = v => {
    const s = (v || '').replace(/\s/g, '');
    if (!/^\d{8}$/.test(s)) return false;
    let sum = 0; for (let i = 0; i < 7; i++) sum += +s[i] * (8 - i);
    const c = (11 - (sum % 11)) % 10; return c === +s[7];
  };
  /* český účet: [předčíslí-]číslo/kód banky, kontrola modulo 11 */
  const isAccount = v => {
    const m = (v || '').replace(/\s/g, '').match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
    if (!m) return false;
    const w = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
    const ok = (num, len) => { const s = num.padStart(len, '0'); let t = 0; for (let i = 0; i < len; i++) t += +s[i] * w[10 - len + i]; return t % 11 === 0; };
    return (!m[1] || ok(m[1], 6)) && ok(m[2], 10) && +m[2] > 0;
  };

  /* ---------- ARES ---------- */
  async function ares(ico) {
    const base = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/';
    const r = await fetch(base + 'ekonomicke-subjekty/' + ico, { headers: { Accept: 'application/json' } });
    if (r.status === 404) throw new Error('notfound');
    if (!r.ok) throw new Error('http');
    const d = await r.json(), s = d.sidlo || {};
    const street = [s.nazevUlice || s.nazevCastiObce || s.nazevObce, [s.cisloDomovni, s.cisloOrientacni].filter(Boolean).join('/') + (s.cisloOrientacniPismeno || '')].filter(Boolean).join(' ');
    const out = {
      ico: d.ico, name: d.obchodniJmeno || '', dic: d.dic || '',
      street: street.trim(), zip: s.psc ? String(s.psc).replace(/^(\d{3})(\d{2})$/, '$1 $2') : '', city: s.nazevObce || '',
      address: s.textovaAdresa || '', people: []
    };
    try { /* statutární orgán z veřejného rejstříku (jen u zapsaných firem) */
      const v = await fetch(base + 'ekonomicke-subjekty-vr/' + ico, { headers: { Accept: 'application/json' } });
      if (v.ok) {
        const z = ((await v.json()).zaznamy || [])[0] || {};
        (z.statutarniOrgany || []).filter(o => !o.datumVymazu).forEach(o => (o.clenoveOrganu || []).forEach(c => {
          const f = c.fyzickaOsoba; if (c.datumVymazu || !f) return;
          const cap = s => (s || '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
          const nm = [f.titulPredJmenem, cap(f.jmeno), cap(f.prijmeni)].filter(Boolean).join(' ');
          const role = (c.clenstvi && c.clenstvi.funkce && c.clenstvi.funkce.nazev) || c.nazevAngazma || 'Statutární orgán';
          if (nm && !out.people.some(p => p.name === nm)) out.people.push({ name: nm, role: role[0].toUpperCase() + role.slice(1) });
        }));
      }
    } catch (e) { /* bez statutárů nevadí */ }
    return out;
  }

  /* ---------- API ---------- */
  const S = {
    FIELDS, uid, isEmail, isPhone, isIco, isAccount, ares, putFile, getFile, delFile,
    get company() { return load().company || null; },
    setCompany(c) { const d = load(); d.company = c; return save(d); },
    get docs() { return load().docs || []; },
    saveDoc(doc) { const d = load(); d.docs = d.docs || []; const i = d.docs.findIndex(x => x.id === doc.id); if (i < 0) d.docs.unshift(doc); else d.docs[i] = doc; return save(d); },
    removeDoc(id) { const d = load(); d.docs = (d.docs || []).filter(x => x.id !== id); save(d); delFile(id); },
    doc(id) { return (load().docs || []).find(x => x.id === id) || null; },
    get contracts() { return load().contracts || []; },
    saveContract(c) { const d = load(); d.contracts = d.contracts || []; const i = d.contracts.findIndex(x => x.id === c.id); if (i < 0) d.contracts.unshift(c); else d.contracts[i] = c; return save(d); },
    /* žádosti o podpis po telefonu: obchodník předvyplní údaje a pošle osobní odkaz */
    get requests() { return load().requests || []; },
    saveRequest(r) { const d = load(); d.requests = d.requests || []; const i = d.requests.findIndex(x => x.id === r.id); if (i < 0) d.requests.unshift(r); else d.requests[i] = r; return save(d); },
    request(id) { return (load().requests || []).find(x => x.id === id) || null; },
    reqUrl(r) { return new URL('podpis.html?d=' + encodeURIComponent(r.docId) + '&r=' + encodeURIComponent(r.id), location.href).href; },
    /* napojení na systémy firmy (Raynet, webhook). API klíč se v ukázce NEUKLÁDÁ, drží ho až server. */
    get apps() { return load().apps || {}; },
    setApp(key, cfg) { const d = load(); d.apps = d.apps || {}; if (cfg) d.apps[key] = cfg; else delete d.apps[key]; return save(d); },
    get syncLog() { return load().syncLog || []; },
    /* co by se po podpisu nebo platbě poslalo do napojených systémů (v ukázce jen zápis do historie) */
    sync(event, k) {
      const d = load(), apps = d.apps || {}, out = [];
      const r = apps.raynet;
      if (r && r.on) {
        if (event === 'signed') out.push({ app: 'raynet', text: `Klient „${k.data.jmeno}“ ${r.match === 'email' ? 'dohledán podle e-mailu, jinak založen' : 'založen'}; obchodní případ ${k.number}${k.payment ? ' na ' + new Intl.NumberFormat('cs-CZ').format(k.payment.amount) + ' Kč' : ''} ve fázi „${r.stageSigned || 'Podepsáno'}“${r.attach ? '; podepsané PDF přiloženo' : ''}` });
        if (event === 'paid' && r.onPaid) out.push({ app: 'raynet', text: `Obchodní případ ${k.number} přesunut do fáze „${r.stagePaid || 'Vyhráno'}“` });
      }
      const w = apps.webhook;
      if (w && w.on && (w.events || []).includes(event)) out.push({ app: 'webhook', text: `POST ${w.url} · událost contract.${event} · smlouva ${k.number}` });
      if (!out.length) return;
      d.syncLog = (d.syncLog || []); out.forEach(o => d.syncLog.unshift(Object.assign(o, { at: Date.now(), event, contractId: k.id, number: k.number })));
      d.syncLog = d.syncLog.slice(0, 200); save(d);
    },
    /* ukázkový ceník – skutečné ceny teprve rozhodneme */
    PRICING: {
      plans: { start: { name: 'Start', monthly: 0, included: 5, perSign: 39 }, profi: { name: 'Profi', monthly: 490, included: Infinity, perSign: 0 } },
      perSms: 2, vat: 21, demo: true },
    planOf(c) { return String((c && c.plan) || 'start').toLowerCase() === 'profi' ? 'profi' : 'start'; },
    /* uživatelé firmy: správce (kontakt z registrace) a obchodníci v company.team */
    userFor(email) {
      const c = load().company; email = String(email || '').toLowerCase(); if (!c || !email) return null;
      if (c.contact.email === email) return { first: c.contact.first, last: c.contact.last, email, phone: c.contact.phone, role: 'owner' };
      const t = (c.team || []).find(x => x.email === email); return t ? Object.assign({}, t, { role: 'agent' }) : null;
    },
    get me() { const d = load(); return d.session ? this.userFor(d.session.email) : null; },
    get session() { return load().session || null; },
    login(email) { const d = load(); d.session = { email, at: Date.now() }; save(d); },
    logout() { const d = load(); delete d.session; save(d); },
    wipe() { localStorage.removeItem(KEY); indexedDB.deleteDatabase('esig-files'); },
    signUrl(id) { return new URL('podpis.html?d=' + encodeURIComponent(id), location.href).href; },
    fmtDate(t) { return new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' }); },
    esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  };
  window.ES = S;
})();
