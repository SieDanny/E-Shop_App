let state;
let role = 'zakaznik';
let notificationsInitialized = false;
const seenNotifications = new Set();
const notificationQueue = [];

function notificationSignature(logEntry) {
  return `${logEntry.datum}|${logEntry.typ}|${logEntry.zprava}`;
}

function showNextNotification() {
  const dialog = document.getElementById('notificationDialog');
  if (!dialog || dialog.open || notificationQueue.length === 0) return;
  const entry = notificationQueue.shift();
  document.getElementById('notificationTitle').textContent = entry.title;
  document.getElementById('notificationMessage').textContent = entry.message;
  dialog.showModal();
}

function processNotifications() {
  const relevantTypes = new Set(['ZÁKAZNÍK', 'ZÁKAZNICKÁ PODPORA', 'CHYBA', 'DOPRAVCE']);
  for (const entry of [...state.logs].reverse()) {
    const signature = notificationSignature(entry);
    if (seenNotifications.has(signature)) continue;
    seenNotifications.add(signature);
    if (notificationsInitialized && relevantTypes.has(entry.typ)) {
      notificationQueue.push({
        title: entry.typ === 'ZÁKAZNÍK' ? 'Zpráva zákazníkovi' : entry.typ === 'ZÁKAZNICKÁ PODPORA' ? 'Výjimka při vychystání' : entry.typ === 'CHYBA' ? 'Chyba procesu' : 'Upozornění dopravce',
        message: entry.zprava
      });
    }
  }
  notificationsInitialized = true;
  showNextNotification();
}

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Požadavek se nepodařilo dokončit');
  return data;
}

async function refresh() {
  state = await api('/api/state');
  document.getElementById('issueInvoiceNow').classList.toggle('hidden', !state.simulation.delayedInvoice);
  processNotifications();
  render();
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }

function render() {
  const content = document.getElementById('content');
  content.innerHTML = '<div class="card"><p>Načítání...</p></div>';
  if (role === 'zakaznik') renderCustomer(content);
  if (role === 'banka') renderBank(content);
  if (role === 'logistika') renderLogistics(content);
  if (role === 'log') renderLog(content);
  if (role === 'zasilky') renderShipments(content);
  if (role === 'navod') renderGuide(content);
}

function renderCustomer(el) {
  el.innerHTML = `<div class="card"><h2>Nová objednávka</h2><p>Zvolte položky a vytvořte ukázkovou objednávku.</p></div><div class="grid">${state.products.map(p => `<div class="card"><strong>${escapeHtml(p.nazev)}</strong><br>SKU: ${escapeHtml(p.sku)}<br>Dostupné: ${p.mnozstvi_fyzicky-p.mnozstvi_rezervovano}<br>Cena: ${p.cena} Kč<br><label>Množství <input type="number" min="0" max="30" value="0" id="qty-${p.id_produktu}"></label></div>`).join('')}</div><div class="card"><label>Zákazník <select id="customerId">${state.customers.map(c => `<option value="${c.id_zakaznika}">${escapeHtml(c.jmeno_prijmeni)}</option>`).join('')}</select></label><br><br><label>Dopravce <select id="carrier"><option value="CESKA_POSTA">Česká pošta</option><option value="PPL">PPL</option><option value="ZASILKOVNA">Zásilkovna</option></select></label><br><br><button id="createOrder" class="active">Odeslat objednávku</button></div>`;
  document.getElementById('createOrder').onclick = async () => {
    const items = state.products.map(p => ({ id_produktu:p.id_produktu, mnozstvi:Number(document.getElementById(`qty-${p.id_produktu}`).value || 0) })).filter(i => i.mnozstvi > 0);
    if (!items.length) return alert('Vyberte alespoň jednu položku.');
    await api('/api/orders', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ id_zakaznika:document.getElementById('customerId').value, dopravce_kod:document.getElementById('carrier').value, items }) });
    await refresh();
  };
}

function renderBank(el) {
  el.innerHTML = `<div class="card"><h2>Platby čekající na rozhodnutí</h2>${state.payments.filter(p=>p.stav_platby==='Čekající').map(p=>`<p><strong>${escapeHtml(p.variabilni_symbol)}</strong> – ${p.castka} Kč <button data-pay="${p.id_platby}" data-result="Přijata">Přijata</button> <button data-pay="${p.id_platby}" data-result="Zamítnuta" class="danger">Zamítnuta</button></p>`).join('') || '<p>Momentálně zde není žádná čekající platba.</p>'}</div>`;
  el.querySelectorAll('[data-pay]').forEach(btn => btn.onclick = async () => { await api(`/api/payments/${btn.dataset.pay}`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({result:btn.dataset.result})}); await refresh(); });
}

function renderLogistics(el) {
  el.innerHTML = `<div class="card"><label>Pracovník <select id="worker"><option>Eva Novotná</option><option>Petr Malý</option><option>Lucie Černá</option></select></label></div><div class="grid"><div class="card"><h2>Objednávky</h2>${state.orders.map(orderCard).join('') || '<p>Žádné objednávky.</p>'}</div></div>`;
  el.querySelectorAll('[data-action]').forEach(btn => btn.onclick = async () => {
    const [action,id] = [btn.dataset.action,btn.dataset.id];
    const worker = document.getElementById('worker')?.value || 'Nezadán pracovník';
    let body={worker};
    if(action==='pick') body={...body,reason:(document.getElementById(`reason-${id}`)?.value||''), note:document.getElementById(`note-${id}`)?.value||''};
    if(action==='pack') body={...body,pocet_baliku:Number(document.getElementById(`packages-${id}`)?.value||1)};
    if(action==='handoff') body={...body,accepted:btn.dataset.accepted==='true'};
    try { await api(`/api/orders/${id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); await refresh(); } catch(e){ await refresh(); if (!document.getElementById('notificationDialog').open) alert(e.message); }
  });
}

function orderCard(o) {
  const picking=o.id_vydejky ? state.pickingLists.find(p=>p.id_vydejky===o.id_vydejky) : null;
  const shipment=state.shipments.find(s=>s.id_objednavky===o.id_objednavky);
  const invoice=state.invoices.find(i=>i.id_objednavky===o.id_objednavky);
  const canceled=o.stav.startsWith('Zrušeno');
  let elapsedLabel='';
  if (!canceled && o.stav==='Odesláno') {
    const shippedHours=Math.max(0,Number(o.simulacni_cas_odboreni||0));
    elapsedLabel = shippedHours>6 ? `Doba odbavení: ${shippedHours} h <span class="overdue">Překročeno</span>` : `Doba odbavení: ${shippedHours} h`;
  } else if (!canceled) {
    const elapsedHours=Math.max(0,(state.elapsedHours||0)-(o.simulacni_cas_vytvoreni||0));
    elapsedLabel=elapsedHours>6 ? `<span class="overdue">Překročeno: ${elapsedHours} h</span>` : `Uplynulo: ${elapsedHours} h`;
  }
  let controls='';
  if(o.stav==='K vychystání') controls=`<select id="reason-${o.id_objednavky}"><option value="">Bez výjimky</option><option value="Chybí na pozici">Chybí na pozici</option><option value="Poškozeno">Poškozeno</option></select> <input id="note-${o.id_objednavky}" placeholder="Poznámka"><br><button data-action="pick" data-id="${o.id_objednavky}">Potvrdit vychystání</button>`;
  if(o.stav==='K zabalení' && (!shipment || shipment.stav_zasilky !== 'Zabaleno')) controls=`Počet balíků <input type="number" min="1" value="1" id="packages-${o.id_objednavky}"> <button data-action="pack" data-id="${o.id_objednavky}">Zabalit zásilku</button>`;
  if(o.stav==='K zabalení' && shipment?.stav_zasilky==='Zabaleno' && !invoice) controls=`<span class="notice">Zásilka zabalena; čeká na vystavení daňového dokladu.</span>`;
  if(o.stav==='Připraveno k předání') controls=`<button data-action="handoff" data-id="${o.id_objednavky}" data-accepted="true">Předat dopravci</button> <button data-action="handoff" data-id="${o.id_objednavky}" data-accepted="false" class="danger">Dopravce nepřevzal</button>`;
  return `<div class="card"><strong>${escapeHtml(o.cislo_objednavky)}</strong> – <span class="status">${escapeHtml(o.stav)}</span><br>${elapsedLabel}<br>Zákazník: ${escapeHtml(state.customers.find(c=>c.id_zakaznika===o.id_zakaznika)?.jmeno_prijmeni)}<br>Dopravce: ${escapeHtml(carrierName(o.dopravce_kod))}<br>Celkem: ${o.celkova_castka} Kč<br>${invoice?`Doklad: ${escapeHtml(invoice.cislo_dokladu)} <button class="invoice-button" onclick="window.open('${escapeHtml(invoice.soubor_pdf_url)}','_blank','noopener')">Zobrazit daňový doklad</button><br>`:''}${picking?`Výdejka: ${escapeHtml(picking.cislo_vydejky)} (${escapeHtml(picking.stav_vydejky)})<br>`:''}${shipment?`Zásilka: ${escapeHtml(shipment.stav_zasilky)}<br>`:''}${controls}<details><summary>Historie a čas</summary><ul class="history">${(o.history||[]).map(h=>`<li>${escapeHtml(h.datum)} – ${escapeHtml(h.aktivita)} (${escapeHtml(h.stav)})</li>`).join('')}</ul></details></div>`;
}

function renderLog(el) {
  el.innerHTML=`<div class="card"><h2>Log systému</h2>${state.logs.map(l=>`<p><small>${escapeHtml(l.datum)}</small> <strong>${escapeHtml(l.typ)}</strong>: ${escapeHtml(l.zprava)}</p>`).join('')}</div><div class="card"><h2>Fronta avíz</h2>${state.carrierQueue.map(q=>`<p>${escapeHtml(q.zasilka)} – ${escapeHtml(q.stav)}</p>`).join('')||'<p>Fronta je prázdná.</p>'}</div>`;
}

function carrierName(code) {
  return { CESKA_POSTA:'Česká pošta', PPL:'PPL', ZASILKOVNA:'Zásilkovna' }[code] || code;
}

function renderShipments(el) {
  el.innerHTML = `<div class="card"><h2>Přehled zásilek</h2>${state.shipments.map(shipment => {
    const order=state.orders.find(o=>o.id_objednavky===shipment.id_objednavky);
    const customer=state.customers.find(c=>c.id_zakaznika===order?.id_zakaznika);
    const invoice=state.invoices.find(i=>i.id_objednavky===shipment.id_objednavky);
    const picking=state.pickingLists.find(p=>p.id_objednavky===shipment.id_objednavky);
    const items=(state.orderItems||[]).filter(i=>i.id_objednavky===shipment.id_objednavky);
    return `<details class="card"><summary><strong>${escapeHtml(shipment.id_zasilky)}</strong> – ${escapeHtml(carrierName(shipment.dopravce))} – ${escapeHtml(shipment.stav_zasilky)}</summary>
      <p><strong>Objednávka:</strong> ${escapeHtml(order?.cislo_objednavky||'-')}</p>
      <p><strong>Dopravce:</strong> ${escapeHtml(carrierName(shipment.dopravce))}</p>
      <p><strong>Trasovací číslo:</strong> ${escapeHtml(shipment.trasovaci_cislo||'-')}</p>
      <p><strong>Počet balíků:</strong> ${shipment.pocet_baliku||'-'}</p>
      <p><strong>Příjemce:</strong> ${escapeHtml(customer?.jmeno_prijmeni||'-')}<br>${escapeHtml(customer?.dorucovaci_adresa||'-')}</p>
      <p><strong>Číslo dokladu:</strong> ${escapeHtml(invoice?.cislo_dokladu||'Dosud nevystaven')} ${invoice?`<button class="invoice-button" onclick="window.open('${escapeHtml(invoice.soubor_pdf_url)}','_blank','noopener')">Zobrazit daňový doklad</button>`:''}</p>
      <p><strong>Výdejka:</strong> ${escapeHtml(picking?.cislo_vydejky||'-')} – ${escapeHtml(picking?.stav_vydejky||'-')}</p>
      <p><strong>Zabaleno:</strong> ${escapeHtml(shipment.datum_zabaleni||'-')}<br><strong>Předáno:</strong> ${escapeHtml(shipment.datum_predani||'-')}</p>
      <p><strong>Položky:</strong></p><ul>${items.map(item=>{const product=state.products.find(p=>p.id_produktu===item.id_produktu);return `<li>${escapeHtml(product?.nazev||item.id_produktu)} – SKU ${escapeHtml(product?.sku||'-')}, množství ${item.mnozstvi}</li>`}).join('')}</ul>
      <details><summary>Historie objednávky</summary><ul class="history">${(order?.history||[]).map(h=>`<li>${escapeHtml(h.datum)} – ${escapeHtml(h.aktivita)} (${escapeHtml(h.stav)})</li>`).join('')}</ul></details>
    </details>`;
  }).join('') || '<p>Dosud nebyla vytvořena žádná zásilka.</p>'}</div>`;
}

function renderGuide(el) {
  el.innerHTML = `<div class="card"><h2>Návod k aplikaci</h2>
    <h3>1. Vytvoření objednávky</h3>
    <p>V záložce <strong>Zákazník</strong> zvolte zákazníka, dopravce a množství položek. Kliknutím na „Odeslat objednávku“ vytvoříte novou objednávku. Při nedostupném zboží bude objednávka zrušena.</p>

    <h3>2. Rozhodnutí o platbě</h3>
    <p>V záložce <strong>Banka (simulace)</strong> jsou platby ve stavu Čekající. Tlačítko „Přijata“ nastaví stav Zaplaceno, vytvoří daňový doklad a výdejku. Tlačítko „Zamítnuta“ objednávku zruší a uvolní rezervace.</p>

    <h3>3. Vychystání a zabalení</h3>
    <p>V záložce <strong>Logistický pracovník</strong> zvolte jméno pracovníka. U objednávky K vychystání potvrďte vychystání nebo vyberte výjimku. Poté u objednávky K zabalení zadejte počet balíků a klikněte na „Zabalit zásilku“.</p>

    <h3>4. Vygenerovaný daňový doklad</h3>
    <p>Doklad vznikne automaticky po přijaté platbě, pokud není zapnuté „Zpozdit daňový doklad“. Číslo dokladu je vidět u objednávky i zásilky. Kliknutím na „Zobrazit daňový doklad“ se náhled otevře v novém okně.</p>

    <h3>5. Předání dopravci</h3>
    <p>Po vychystání, zabalení a vystavení dokladu se u objednávky zobrazí tlačítko předání. „Dopravce nepřevzal“ vrátí zásilku do stavu K zabalení.</p>

    <h3>6. Fronta avíz</h3>
    <p>Na levé straně zapněte „Dopravce API nedostupné“, splňte podmínky předání a předáte-li zásilku, objeví se položka ve frontě avíz záložky Log systému.</p>

    <h3>7. Přehled zásilek</h3>
    <p>Záložka <strong>Zásilky</strong> zobrazí všechny zásilky. Rozkliknutím se zobrazí dopravce, příjemce, adresa, trasovací číslo, počet balíků, doklad, výdejka, položky a historie objednávky.</p>

    <h3>8. Časová simulace</h3>
    <p>Tlačítko „Posunout čas o 12 h“ přidá přesně 12 simulovaných hodin. První posun u neuhrazené platby odešle upomínku; druhý ji po dalších 12 hodinách zruší kvůli expirování.</p>

    <h3>9. Další simulace</h3>
    <p>„Chyba ukládání“ zastaví vychystání. „Zpozdit daňový doklad“ zabrání automatickému dokladu a zobrazí tlačítko „Vystavit doklad nyní“. „Obnovit ukázková data“ vráti aplikaci do výchozího stavu.</p>

    <h3>10. Dialogová upozornění</h3>
    <p>Nová upomínka platby, nedostupnost zboží, zamítnutí či expirace platby, výjimka při vychystání a vybraná událost dopravce se zobrazí jako dialogové okno. Stejná událost je zároveň uložená v Logu systému.</p>
  </div>`;
}

document.querySelectorAll('.role').forEach(button => button.onclick=()=>{document.querySelectorAll('.role').forEach(b=>b.classList.remove('active'));button.classList.add('active');role=button.dataset.role;render();});
document.getElementById('resetData').onclick=async()=>{seenNotifications.clear();notificationsInitialized=false;notificationQueue.length=0;await api('/api/reset',{method:'POST'});await refresh();};
document.getElementById('advanceTime').onclick=async()=>{await api('/api/time/advance',{method:'POST'});await refresh();};
document.getElementById('storageError').onchange=e=>api('/api/simulation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storageSaveError:e.target.checked})}).then(refresh);
document.getElementById('carrierUnavailable').onchange=e=>api('/api/simulation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({carrierApiUnavailable:e.target.checked})}).then(refresh);
document.getElementById('delayedInvoice').onchange=e=>api('/api/simulation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({delayedInvoice:e.target.checked})}).then(refresh);
document.getElementById('issueInvoiceNow').onclick=async()=>{await api('/api/invoices/issue-now',{method:'POST'});await refresh();};
document.getElementById('notificationDialog').addEventListener('close', showNextNotification);
refresh();
