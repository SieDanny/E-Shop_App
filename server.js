const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let state;

function now() { return new Date().toISOString(); }
function historyEntry(action, stateName = null) {
  return { datum: now(), aktivita: action, stav: stateName };
}

function resetData() {
  const created = now();
  state = {
    simTime: created,
    elapsedHours: 0,
    counters: { order: 1000, invoice: 2026001, picking: 5000, shipment: 8000, payment: 9000 },
    products: [
      { id_produktu: 'P-001', sku: 'SLUCH-001', nazev: 'Bezdrátová sluchátka', skladova_pozice: 'A-01-03', mnozstvi_fyzicky: 12, mnozstvi_rezervovano: 0, cena: 1490 },
      { id_produktu: 'P-002', sku: 'KLAV-001', nazev: 'Kabelová klávesnice', skladova_pozice: 'B-02-01', mnozstvi_fyzicky: 8, mnozstvi_rezervovano: 0, cena: 790 },
      { id_produktu: 'P-003', sku: 'MYSL-001', nazev: 'Optická myš', skladova_pozice: 'B-02-04', mnozstvi_fyzicky: 20, mnozstvi_rezervovano: 0, cena: 490 },
      { id_produktu: 'P-004', sku: 'LAMP-001', nazev: 'LED stolní lampa', skladova_pozice: 'C-03-02', mnozstvi_fyzicky: 5, mnozstvi_rezervovano: 0, cena: 690 }
    ],
    customers: [
      { id_zakaznika: 'Z-001', jmeno_prijmeni: 'Anna Nováková', email: 'anna.novakova@example.test', telefon: '420000001', dorucovaci_adresa: 'Vymyšlená 12, 110 00 Praha' },
      { id_zakaznika: 'Z-002', jmeno_prijmeni: 'Jan Dvořák', email: 'jan.dvorak@example.test', telefon: '420000002', dorucovaci_adresa: 'Modelová 45, 602 00 Brno' }
    ],
    orders: [], payments: [], pickingLists: [], invoices: [], shipments: [],
    logs: [{ datum: created, typ: 'SYSTÉM', zprava: 'Ukázková data byla obnovena.' }],
    carrierQueue: [],
    simulation: { storageSaveError: false, carrierApiUnavailable: false, delayedInvoice: false }
  };
}
resetData();

function log(typ, zprava) { state.logs.unshift({ datum: now(), typ, zprava }); }
function addHistory(order, aktivita, stav = order.stav) {
  order.history = order.history || [];
  order.history.push(historyEntry(aktivita, stav));
}
function setOrderState(order, stav, aktivita) { order.stav = stav; addHistory(order, aktivita, stav); }

app.get('/api/state', (req, res) => res.json(state));
app.post('/api/reset', (req, res) => { resetData(); res.json({ ok: true, state }); });

app.post('/api/simulation', (req, res) => {
  Object.assign(state.simulation, req.body);
  log('SIMULACE', `Nastavení bylo změněno: ${JSON.stringify(state.simulation)}`);
  res.json({ ok: true, state });
});

app.post('/api/orders', (req, res) => {
  const { id_zakaznika, dopravce_kod, items } = req.body;
  if (!id_zakaznika || !dopravce_kod || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Objednávka musí mít zákazníka, dopravce a alespoň jednu položku.' });
  }

  const customer = state.customers.find(c => c.id_zakaznika === id_zakaznika);
  if (!customer) return res.status(400).json({ error: 'Neznámý zákazník.' });

  state.counters.order += 1;
  const id_objednavky = `OBJ-${state.counters.order}`;
  const order = {
    id_objednavky,
    cislo_objednavky: `CZ-${state.counters.order}`,
    id_zakaznika,
    datum_vytvoreni: now(),
    simulacni_cas_vytvoreni: state.elapsedHours || 0,
    stav: 'Nová',
    celkova_castka: 0,
    mena: 'CZK',
    dopravce_kod,
    history: []
  };
  addHistory(order, 'Odeslaná objednávka zákazníkem', 'Nová');
  state.orders.push(order);

  const orderItems = [];
  for (const item of items) {
    const product = state.products.find(p => p.id_produktu === item.id_produktu);
    const quantity = Number(item.mnozstvi);
    if (!product || !Number.isInteger(quantity) || quantity < 1) {
      setOrderState(order, 'Zrušeno – nedostupnost', 'Kontrola zásob – neplatná položka');
      log('ZÁKAZNÍK', `E-mail „Nedostupné zboží – objednávka zrušena“ odeslán zákazníkovi ${customer.email}.`);
      return res.json({ ok: true, order });
    }
    orderItems.push({ id_polozky: `${id_objednavky}-P-${orderItems.length + 1}`, id_objednavky, id_produktu: product.id_produktu, mnozstvi: quantity, jednotkova_cena: product.cena });
  }

  const unavailable = orderItems.filter(item => {
    const product = state.products.find(p => p.id_produktu === item.id_produktu);
    return item.mnozstvi > product.mnozstvi_fyzicky - product.mnozstvi_rezervovano;
  });

  if (unavailable.length) {
    setOrderState(order, 'Zrušeno – nedostupnost', 'Kontrola zásob – nedostupné zboží, rezervace se neprovedla');
    log('ZÁKAZNÍK', `E-mail „Nedostupné zboží – objednávka zrušena“ odeslán zákazníkovi ${customer.email}.`);
    return res.json({ ok: true, order });
  }

  orderItems.forEach(item => {
    const product = state.products.find(p => p.id_produktu === item.id_produktu);
    product.mnozstvi_rezervovano += item.mnozstvi;
  });
  state.orderItems = state.orderItems || [];
  state.orderItems.push(...orderItems);

  const netto = orderItems.reduce((sum, item) => sum + item.mnozstvi * item.jednotkova_cena, 0);
  order.celkova_castka = Math.round(netto * 1.21);
  setOrderState(order, 'Čeká na platbu', 'Zkontrolovat a rezervovat zásoby; objednávka potvrzena');

  state.counters.payment += 1;
  state.payments.push({
    id_platby: `PL-${state.counters.payment}`,
    id_objednavky,
    variabilni_symbol: state.counters.order.toString(),
    castka: order.celkova_castka,
    stav_platby: 'Čekající',
    datum_vyzvy: now(),
    datum_upominky: null,
    datum_uhrady: null
  });

  log('ZÁKAZNÍK', `E-mail „Potvrzení objednávky a výzva k platbě“ odeslán zákazníkovi ${customer.email}; VS ${state.counters.order}; částka ${order.celkova_castka} Kč.`);
  res.status(201).json({ ok: true, order });
});

function releaseReservation(order) {
  const items = state.orderItems ? state.orderItems.filter(item => item.id_objednavky === order.id_objednavky) : [];
  items.forEach(item => {
    const product = state.products.find(p => p.id_produktu === item.id_produktu);
    if (product) product.mnozstvi_rezervovano = Math.max(0, product.mnozstvi_rezervovano - item.mnozstvi);
  });
}

function issueInvoice(order) {
  if (state.invoices.find(invoice => invoice.id_objednavky === order.id_objednavky)) return;
  state.counters.invoice += 1;
  const total = order.celkova_castka;
  const base = Math.round(total / 1.21 * 100) / 100;
  const dph = Math.round((total - base) * 100) / 100;
  const invoice = {
    id_dokladu: `DOK-${state.counters.invoice}`,
    cislo_dokladu: `FA-${state.counters.invoice}`,
    id_objednavky: order.id_objednavky,
    datum_vystaveni: now(),
    zaklad_dane: base,
    dph,
    castka_celkem: total,
    soubor_pdf_url: `/faktura.html?id=${state.counters.invoice}`
  };
  state.invoices.push(invoice);
  log('SYSTÉM', `Vystaven daňový doklad ${invoice.cislo_dokladu} objednávky ${order.cislo_objednavky}.`);
}

function createFulfillmentDocuments(order) {
  state.counters.picking += 1;
  const picking = {
    id_vydejky: `VYD-${state.counters.picking}`,
    cislo_vydejky: `VYD-${state.counters.picking}`,
    id_objednavky: order.id_objednavky,
    stav_vydejky: 'Vytvořena',
    datum_vytvoreni: now(),
    datum_vychystani: null,
    vychystal_pracovnik_id: null,
    poznamka_vyjimka: null
  };
  state.pickingLists.push(picking);
  order.id_vydejky = picking.id_vydejky;

  if (!state.simulation.delayedInvoice) issueInvoice(order);
  setOrderState(order, 'K vychystání', 'Platba přijata – vytvořena výdejka a zpracování dokladu');
}

app.post('/api/payments/:id', (req, res) => {
  const payment = state.payments.find(p => p.id_platby === req.params.id);
  if (!payment) return res.status(404).json({ error: 'Platba nebyla nalezena.' });
  if (payment.stav_platby !== 'Čekající') {
    return res.status(400).json({ error: 'Platba již byla vyřízena.' });
  }

  const order = state.orders.find(o => o.id_objednavky === payment.id_objednavky);
  if (!order) return res.status(404).json({ error: 'Objednávka nebyla nalezena.' });

  if (req.body.result === 'Přijata' || req.body.result === 'Prijata') {
    payment.stav_platby = 'Přijata';
    payment.datum_uhrady = now();
    setOrderState(order, 'Zaplaceno', 'Banka oznámila přijetí platby');
    createFulfillmentDocuments(order);
    log('BANKA', `Platba ${payment.variabilni_symbol} přijata. Objednávka ${order.cislo_objednavky} je zaplacena.`);
  } else if (req.body.result === 'Zamítnuta' || req.body.result === 'Zamitnuta') {
    payment.stav_platby = 'Zamítnuta';
    releaseReservation(order);
    setOrderState(order, 'Zrušeno – nezaplaceno', 'Banka zamítla platbu – rezervace uvolněna');
    log('ZÁKAZNÍK', `E-mail „Potvrzení o zrušení objednávky“ odeslán kvůli zamítnuté platbě.`);
  } else {
    return res.status(400).json({ error: 'Neplatný výsledek platby.' });
  }

  res.json({ ok: true, payment, order });
});

app.post('/api/time/advance', (req, res) => {
  const next = new Date(state.simTime);
  next.setHours(next.getHours() + 12);
  state.simTime = next.toISOString();
  state.elapsedHours = (state.elapsedHours || 0) + 12;

  state.payments.filter(p => p.stav_platby === 'Čekající').forEach(payment => {
    const order = state.orders.find(o => o.id_objednavky === payment.id_objednavky);
    if (!order) return;

    const requested = new Date(payment.datum_vyzvy);
    const elapsed = next.getTime() - requested.getTime();
    if (!payment.datum_upominky && elapsed >= 12 * 60 * 60 * 1000) {
      payment.datum_upominky = state.simTime;
      setOrderState(order, 'Upomínka odeslána', 'Časový posun 12 h – odeslána upomínka platby');
      log('ZÁKAZNÍK', `E-mail „Upomínka platby“ odeslán za objednávku ${order.cislo_objednavky}.`);
    } else if (payment.datum_upominky && elapsed >= 24 * 60 * 60 * 1000) {
      payment.stav_platby = 'Expirovaná';
      releaseReservation(order);
      setOrderState(order, 'Zrušeno – nezaplaceno', 'Časový limit platby vypršel – rezervace uvolněna');
      log('ZÁKAZNÍK', `E-mail „Potvrzení o zrušení objednávky“ odeslán kvůli vypršení platby.`);
    }
  });

  log('ČASOVAČ', 'Simulovaný čas byl posunut o 12 hodin.');
  res.json({ ok: true, state });
});

app.post('/api/invoices/issue-now', (req, res) => {
  const paidOrders = state.orders.filter(order => ['Zaplaceno', 'K vychystání', 'K zabalení', 'Připraveno k předání', 'Odesláno'].includes(order.stav));
  paidOrders.forEach(issueInvoice);
  state.simulation.delayedInvoice = false;
  paidOrders.forEach(order => {
    const picking = state.pickingLists.find(p => p.id_objednavky === order.id_objednavky);
    if (picking && picking.stav_vydejky === 'Vychystáno' && state.shipments.find(s => s.id_objednavky === order.id_objednavky)?.stav_zasilky === 'Zabaleno') {
      setOrderState(order, 'Připraveno k předání', 'Daňový doklad vystaven');
    }
  });
  log('SYSTÉM', 'Zpožděný daňový doklad byl vystaven nyní.');
  res.json({ ok: true, state });
});

app.post('/api/orders/:id/pick', (req, res) => {
  const order = state.orders.find(o => o.id_objednavky === req.params.id);
  if (!order) return res.status(404).json({ error: 'Objednávka nebyla nalezena.' });
  if (order.stav !== 'K vychystání') return res.status(409).json({ error: 'Objednávka není připravena k vychystání.' });

  const picking = state.pickingLists.find(p => p.id_objednavky === order.id_objednavky);
  if (!picking) return res.status(409).json({ error: 'Výdejka nebyla nalezena.' });

  if (state.simulation.storageSaveError) {
    log('CHYBA', `Ukládání vychystání objednávky ${order.cislo_objednavky} selhalo; stav zůstal K vychystání.`);
    return res.status(500).json({ error: 'Simulovaná chyba ukládání. Objednávka zůstává K vychystání.' });
  }

  const reason = String(req.body.reason || '').trim();
  const note = String(req.body.note || '').trim();
  if (reason) {
    picking.stav_vydejky = 'Výjimka';
    picking.poznamka_vyjimka = `${reason}${note ? ` – ${note}` : ''}`;
    setOrderState(order, 'Výjimka', `Vychystání zastaveno: ${picking.poznamka_vyjimka}`);
    log('ZÁKAZNICKÁ PODPORA', `Upozornění zákaznické podpory: objednávka ${order.cislo_objednavky}, výjimka při vychystání – ${picking.poznamka_vyjimka}.`);
    return res.json({ ok: true, order, picking });
  }

  picking.stav_vydejky = 'Vychystáno';
  picking.datum_vychystani = now();
  picking.vychystal_pracovnik_id = req.body.worker || 'Nezadán pracovník';
  setOrderState(order, 'K zabalení', 'Vychystávání dokončeno; zásilka je připravena k zabalení');
  log('LOGISTIKA', `Objednávka ${order.cislo_objednavky} byla vychystána pracovníkem ${picking.vychystal_pracovnik_id}.`);
  res.json({ ok: true, order, picking });
});

app.post('/api/orders/:id/pack', (req, res) => {
  const order = state.orders.find(o => o.id_objednavky === req.params.id);
  if (!order) return res.status(404).json({ error: 'Objednávka nebyla nalezena.' });

  const picking = state.pickingLists.find(p => p.id_objednavky === order.id_objednavky);
  if (!picking || picking.stav_vydejky !== 'Vychystáno' || order.stav !== 'K zabalení') {
    return res.status(409).json({ error: 'Zabalení není možné: objednávka nebyla dokončeně vychystána.' });
  }

  const pocet_baliku = Number(req.body.pocet_baliku);
  if (!Number.isInteger(pocet_baliku) || pocet_baliku < 1) {
    return res.status(400).json({ error: 'Zadejte platný počet balíků.' });
  }

  state.counters.shipment += 1;
  const existing = state.shipments.find(s => s.id_objednavky === order.id_objednavky);
  const shipment = existing || {
    id_zasilky: `ZAS-${state.counters.shipment}`,
    id_objednavky: order.id_objednavky,
    dopravce: order.dopravce_kod,
    trasovaci_cislo: `TR-${state.counters.shipment}`,
    pocet_baliku: 0,
    stav_zasilky: 'Čeká na zabalení',
    datum_zabaleni: null,
    datum_predani: null,
    predal_pracovnik_id: null
  };
  if (!existing) state.shipments.push(shipment);
  shipment.pocet_baliku = pocet_baliku;
  shipment.stav_zasilky = 'Zabaleno';
  shipment.datum_zabaleni = now();

  const invoice = state.invoices.find(i => i.id_objednavky === order.id_objednavky);
  if (invoice) setOrderState(order, 'Připraveno k předání', 'Zásilka zabalena a daňový doklad je vystaven');
  else setOrderState(order, 'K zabalení', 'Zásilka zabalena; čeká na vystavení daňového dokladu');
  log('LOGISTIKA', `Zásilka objednávky ${order.cislo_objednavky} zabalena do ${pocet_baliku} balíku/balíků.`);
  res.json({ ok: true, order, shipment });
});

app.post('/api/orders/:id/handoff', (req, res) => {
  const order = state.orders.find(o => o.id_objednavky === req.params.id);
  if (!order) return res.status(404).json({ error: 'Objednávka nebyla nalezena.' });

  const shipment = state.shipments.find(s => s.id_objednavky === order.id_objednavky);
  const invoice = state.invoices.find(i => i.id_objednavky === order.id_objednavky);
  if (!shipment || shipment.stav_zasilky !== 'Zabaleno') {
    return res.status(409).json({ error: 'Předání není možné: zásilka není zabalena.' });
  }
  if (!invoice) return res.status(409).json({ error: 'Předání není možné: daňový doklad nebyl vystaven.' });
  if (order.stav !== 'Připraveno k předání') {
    return res.status(409).json({ error: 'Objednávka není připravena k předání.' });
  }

  if (req.body.accepted === false) {
    shipment.stav_zasilky = 'Čeká na zabalení';
    shipment.datum_predani = null;
    setOrderState(order, 'K zabalení', 'Dopravce zásilku nepřevzal – vráceno k přebalení');
    log('DOPRAVCE', `Dopravce nepřevzal zásilku objednávky ${order.cislo_objednavky}; zásilka se vrací k zabalení.`);
    return res.json({ ok: true, order, shipment });
  }

  shipment.predal_pracovnik_id = req.body.worker || 'Nezadán pracovník';
  shipment.datum_predani = now();
  order.simulacni_cas_odboreni = (state.elapsedHours || 0) - (order.simulacni_cas_vytvoreni || 0);

  if (state.simulation.carrierApiUnavailable) {
    shipment.stav_zasilky = 'Předáno dopravci';
    setOrderState(order, 'Odesláno', 'Potvrzení předání uložené; avízo čeká ve frontě dopravce');
    if (!state.carrierQueue.find(q => q.zasilka === shipment.id_zasilky)) {
      state.carrierQueue.push({ zasilka: shipment.id_zasilky, objednavka: order.id_objednavky, stav: 'Čeká na opakované odeslání avíza', datum: now() });
    }
    log('DOPRAVCE', `Rozhraní dopravce není dostupné. Avízo zásilky ${shipment.id_zasilky} bylo zařazeno do fronty k opakování.`);
  } else {
    shipment.stav_zasilky = 'Předáno dopravci';
    setOrderState(order, 'Odesláno', 'Zásilka předána dopravci a avízo odesláno');
    log('DOPRAVCE', `Avízo o předání zásilky ${shipment.id_zasilky} bylo dopravci odesláno (simulace).`);
  }

  res.json({ ok: true, order, shipment });
});

app.listen(3000, () => console.log('Aplikace běží na http://localhost:3000'));
