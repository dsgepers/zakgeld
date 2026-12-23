const {JSDOM}=require('jsdom');
const fs=require('fs');const assert=require('node:assert/strict');
const dom=new JSDOM('<body></body>',{runScripts:'outside-only',url:'https://example.test/zakgeld'});
const w=dom.window;
// JSDOM does not implement native dialog methods.
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;};
const {SourceTextModule}=require('node:vm');
let el;
(async()=>{
w.customElements.define('zakgeld-panel',class extends w.HTMLElement {});
const source=fs.readFileSync(require('node:path').join(__dirname,'../custom_components/zakgeld/frontend/zakgeld-panel.js'),'utf8');
const module=new SourceTextModule(source,{context:dom.getInternalVMContext(),initializeImportMeta(meta){meta.url='https://example.test/zakgeld-static/zakgeld-panel.js?v=9.8.7';}});
await module.link(()=>{throw new Error('Unexpected dependency');});
await module.evaluate();
assert.ok(w.customElements.get('zakgeld-panel-9-8-7'),'a new release must load even when the previous panel is already registered');
let accounts=[{id:'one',name:'Kind <1>',currency:'EUR',precision:2,balance:500,history:[],draft:null,result:null},{id:'two',name:'Kind 2',currency:'JPY',precision:0,balance:10,history:[],draft:null,result:null}];
let calls=[], time=100;
let settings={dashboard_language:'auto'};
el=w.document.createElement('zakgeld-panel-9-8-7');
el.hass={language:'nl',callWS:async data=>{
  calls.push(data);
  if(data.type==='zakgeld/accounts')return structuredClone(accounts);
  if(data.type==='zakgeld/settings')return structuredClone(settings);
  const a=accounts.find(a=>a.id===data.account_id);
  if(data.action==='cancel') { const cancelled=Boolean(a.draft);a.draft=null;a.result=null;return {success:true,cancelled}; }
  const amount=data.action==='execute'?a.draft.amount:Math.round(Number(data.amount.replace(',','.'))*10**a.precision);
  const direction=data.action==='execute'?a.draft.direction:data.direction;
  if(data.action==='prepare') { a.draft={id:`draft-${++time}`,amount,direction,expires:Date.now()/1000+300};a.result=null;return {success:true,prepared:true}; }
  if(direction==='withdraw' && amount>a.balance) { a.result={success:false,message:'Onvoldoende saldo',time:++time};throw new Error('Onvoldoende saldo'); }
  a.balance+=direction==='deposit'?amount:-amount;
  const transaction={amount,direction,balance:a.balance,time:++time};
  a.history.unshift(transaction);a.draft=null;a.result={success:true,message:'Transactie geslaagd',time};
  return {success:true,...transaction};
}};
w.document.body.append(el);
const tick=()=>new Promise(r=>setTimeout(r,10));
function enter(amount,direction='withdraw') { el.amount=amount;el.direction=direction;el.changed();el.render(); }
await tick();clearInterval(el.timer);const root=el.shadowRoot;
assert.equal(root.querySelector('#child').options[0].textContent,'Kind <1>');
assert.equal(root.querySelector('.eyebrow'),null,'no slogan above the terminal');
assert.equal(root.querySelector('footer'),null,'no footer consuming phone height');
assert.equal(root.querySelector('.history-list'),null,'history is hidden until opened');
root.querySelector('#history-toggle').click();
assert.ok(root.querySelector('#history-dialog').open);
assert.match(root.querySelector('.history-empty').textContent,/Nog geen transacties/);
assert.match(root.querySelector('.history-heading p').textContent,/Kind <1>/);
root.querySelector('#history-close').click();
assert.equal(root.querySelector('#history-dialog'),null);
assert.equal(root.activeElement.id,'history-toggle','closing restores focus to the history button');
assert.equal(root.querySelector('.screen-animation'),null,'no animation on initial load');
root.querySelector('[data-key="2"]').click();root.querySelector('[data-key=","]').click();root.querySelector('[data-key="5"]').click();
assert.equal(root.querySelector('#amount').value,'2,5');
root.querySelector('[data-direction="deposit"]').click();root.querySelector('#pay').click();await tick();
const pay=calls.find(c=>c.action==='transact');assert.equal(pay.amount,'2,5');assert.equal(pay.direction,'deposit');assert.equal(pay.account_id,'one');assert.ok(pay.request_id);
assert.equal(root.querySelector('#amount').value,'');
assert.match(root.querySelector('.screen .screen-animation.deposit').textContent,/Geld erbij!/);
assert.match(root.querySelector('.screen-animation').textContent,/2,50.*bijgeschreven/);
root.querySelector('#history-toggle').click();
assert.equal(root.querySelectorAll('.history-list .row').length,1);
root.querySelector('.history-list').scrollTop=25;
el.render();
assert.ok(root.querySelector('#history-dialog').open,'history survives a terminal rerender');
assert.equal(root.querySelector('.history-list').scrollTop,25);
root.querySelector('#history-dialog').dispatchEvent(new w.Event('cancel',{cancelable:true}));
assert.equal(root.querySelector('#history-dialog'),null,'Escape closes history');
root.querySelector('#history-toggle').click();
root.querySelector('#history-dialog').click();
assert.equal(root.querySelector('#history-dialog'),null,'backdrop click closes history');
const depositFeedback=el.screenFeedback;await el.refresh();
assert.equal(el.screenFeedback,depositFeedback,'polling must not restart the animation');

enter('1.00');await el.act('transact');
assert.match(root.querySelector('.screen .screen-animation.withdraw').textContent,/Gepind!/);
assert.match(root.querySelector('.screen-animation').textContent,/1,00.*afgeschreven/);

const before=accounts[0].balance;enter('999.00');await el.act('transact');
assert.match(root.querySelector('.screen .screen-animation.declined').textContent,/Onvoldoende saldo/);
assert.equal(root.querySelector('.screen-animation').getAttribute('role'),'alert');
assert.equal(accounts[0].balance,before);
assert.equal(root.querySelector('#amount').value,'999.00','failed amount stays editable');

enter('1.25');await el.act('prepare');
assert.equal(root.querySelector('.screen-animation'),null,'preparing NFC is not a completed transaction');
await el.act('execute');
assert.match(root.querySelector('.screen .screen-animation.withdraw').textContent,/1,25.*afgeschreven/);

el.notice='Klaar! Scan de NFC-tag';el.amount='3';
accounts[0].result={success:true,message:'Transactie geslaagd',time:++time};accounts[0].balance+=300;
accounts[0].history.unshift({direction:'deposit',amount:300});await el.refresh();
assert.equal(el.amount,'');assert.equal(el.notice,'');assert.match(root.textContent,/Transactie geslaagd/);
assert.match(root.querySelector('.screen .screen-animation.deposit').textContent,/3,00.*bijgeschreven/);

accounts[0].draft={direction:'withdraw',amount:99900};
accounts[0].result={success:false,message:'Onvoldoende saldo',time:++time};await el.refresh();
assert.match(root.querySelector('.screen .screen-animation.declined').textContent,/Onvoldoende saldo/);
accounts[0].result={success:true,message:'Transactie geslaagd',time:++time};
accounts[0].history.unshift({direction:'withdraw',amount:100});await el.refresh();
assert.match(root.querySelector('.screen .screen-animation.withdraw').textContent,/Gepind!/);
assert.match(root.querySelector('style').textContent,/@media\(prefers-reduced-motion:reduce\)/);

await new Promise(r=>setTimeout(r,2850));
assert.equal(root.querySelector('.screen-animation'),null,'feedback clears after 2.8 seconds');
await el.refresh();assert.equal(root.querySelector('.screen-animation'),null,'old results do not replay');

accounts[0].result={success:true,message:'Transactie geslaagd',time:++time};await el.refresh();
assert.ok(root.querySelector('.screen-animation'));
const select=root.querySelector('#child');select.value='two';select.dispatchEvent(new w.Event('change'));
assert.equal(el.selected,'two');assert.match(root.textContent,/JPY/);
assert.equal(root.querySelector('.screen-animation'),null,'changing children clears feedback');

// NFC-only confirmation prepares both directions, locks the amount and offers cancellation.
accounts[1].nfc_only=true;
await el.refresh();
assert.match(root.querySelector('#pay').textContent,/Bevestig bedrag/);
assert.equal(root.querySelector('#prepare'),null,'no redundant preparation button');
for(const direction of ['withdraw','deposit']) {
  const balance=accounts[1].balance;
  enter('2',direction);
  const start=calls.length;
  root.querySelector('#pay').click();await tick();
  const commands=calls.slice(start).filter(c=>c.type==='zakgeld/action');
  assert.equal(commands.length,1);
  assert.equal(commands[0].action,'prepare','confirm never directly books a payment');
  assert.equal(commands[0].direction,direction);
  assert.equal(accounts[1].balance,balance);
  assert.ok(root.querySelector('#pay').disabled);
  assert.ok(root.querySelector('#amount').disabled);
  assert.ok(root.querySelector('[data-key="1"]').disabled);
  assert.ok(root.querySelector('[data-direction="deposit"]').disabled);
  assert.equal(root.querySelector('#execute'),null,'no dashboard bypass while waiting for NFC');
  assert.match(root.querySelector('.pending').textContent,/Wachten op NFC/);
  assert.equal(root.querySelectorAll('.payment-actions.pending > button').length,2);
  assert.equal(root.querySelector('#cancel').textContent,'','cancel is an icon button');
  assert.equal(root.querySelector('#cancel').getAttribute('aria-label'),'Betaling annuleren');
  assert.ok(root.querySelector('#cancel svg'));
  const realNow=w.Date.now;
  const timeLeft=accounts[1].draft.expires*1000-125000;
  const amountNode=root.querySelector('#amount');
  w.Date.now=()=>timeLeft;el.updateCountdown();
  assert.equal(root.querySelector('#nfc-countdown').textContent,'2:05');
  w.Date.now=()=>timeLeft+1000;el.updateCountdown();
  assert.equal(root.querySelector('#nfc-countdown').textContent,'2:04');
  assert.equal(root.querySelector('#amount'),amountNode,'countdown ticks do not rebuild controls');
  w.Date.now=realNow;
  assert.equal(root.querySelector('.screen-animation'),null,'waiting is not payment success');
  const draftId=accounts[1].draft.id;
  root.querySelector('#cancel').click();await tick();
  const cancel=calls.findLast(c=>c.action==='cancel');
  assert.equal(cancel.draft_id,draftId);
  assert.equal(cancel.amount,undefined);
  assert.equal(accounts[1].balance,balance);
  assert.equal(accounts[1].draft,null);
  assert.equal(root.querySelector('.pending'),null);
  assert.equal(root.querySelector('.screen-animation'),null,'cancellation is not payment success');
  assert.ok(!root.querySelector('#amount').disabled);
  assert.match(root.textContent,/Betaling geannuleerd/);
}
// External cancellation, NFC completion, and expiry all clear the waiting state.
enter('3','deposit');await el.act('prepare');
accounts[1].draft=null;await el.refresh();
assert.equal(root.querySelector('.pending'),null);
assert.ok(!root.textContent.includes('Klaar! Scan'));
enter('3','deposit');await el.act('prepare');
accounts[1].draft=null;accounts[1].balance+=3;
accounts[1].history.unshift({direction:'deposit',amount:3});
accounts[1].result={success:true,message:'Transactie geslaagd',time:++time};await el.refresh();
assert.equal(root.querySelector('.pending'),null);
assert.ok(root.querySelector('.screen-animation.deposit'));
enter('1');await el.act('prepare');
const originalNow=w.Date.now;
w.Date.now=()=>accounts[1].draft.expires*1000+1;
el.updateCountdown();
assert.equal(root.querySelector('.pending'),null,'countdown expiry releases locked controls without waiting for a poll');
assert.ok(!root.querySelector('#amount').disabled);
w.Date.now=originalNow;
await el.act('cancel');
accounts[1].nfc_only=false;await el.refresh();
enter('1');await el.act('prepare');
assert.ok(root.querySelector('#execute'),'normal mode retains manual execution');
assert.ok(root.querySelector('#cancel'),'normal mode also allows cancelling');
root.querySelector('#cancel').click();await tick();
assert.equal(root.querySelector('.pending'),null);

// Every requested language covers the complete UI, independently of HA's language.
const {TRANSLATIONS,resolveLanguage,translate}=module.namespace;
assert.deepEqual(Object.keys(TRANSLATIONS).sort(),['de','en','es','fr','nl']);
for(const lang of Object.keys(TRANSLATIONS)) {
  assert.deepEqual(Object.keys(TRANSLATIONS[lang]).sort(),Object.keys(TRANSLATIONS.en).sort());
  for(const [key,value] of Object.entries(TRANSLATIONS[lang])) {
    assert.ok(value.trim(),`${lang}.${key}`);
    assert.deepEqual((value.match(/\{\w+\}/g)||[]).sort(),(TRANSLATIONS.en[key].match(/\{\w+\}/g)||[]).sort());
  }
}
for(const [ha,want] of [['de-DE','de'],['es-MX','es'],['nl_NL','nl'],['fr-CA','fr'],['en-GB','en'],['it-IT','en'],['sv','en'],['','en']]) {
  assert.equal(resolveLanguage('auto',ha),want);
  assert.equal(resolveLanguage('fr',ha),'fr','forced language overrides Home Assistant');
}
assert.equal(translate('unsupported','cancel_payment'),'Cancel payment');
const expected={en:['Confirm amount','Waiting for NFC','Cancel payment','Transactions','Insufficient funds'],nl:['Bevestig bedrag','Wachten op NFC','Betaling annuleren','Transacties','Onvoldoende saldo'],de:['Betrag bestätigen','Auf NFC warten','Zahlung abbrechen','Transaktionen','Nicht genügend Guthaben'],es:['Confirmar importe','Esperando NFC','Cancelar pago','Transacciones','Saldo insuficiente'],fr:['Confirmer le montant','En attente NFC','Annuler le paiement','Transactions','Solde insuffisant']};
el.selected='one';accounts[0].nfc_only=true;accounts[0].draft=null;accounts[0].result=null;
el.hass={...el._hass,language:'it-IT'};
for(const [lang,labels] of Object.entries(expected)) {
  settings.dashboard_language=lang;await el.refresh();enter('1.25','deposit');
  assert.equal(el.getAttribute('lang'),lang);
  assert.ok(root.querySelector('#pay').textContent.includes(labels[0]),`${lang}: ${root.querySelector('#pay').textContent}, nfc=${el.account.nfc_only}, locale=${el.locale}`);
  const balance=accounts[0].balance;
  await el.act('prepare');
  assert.ok(root.querySelector('#pay').textContent.includes(labels[1]));
  assert.equal(root.querySelector('#cancel').getAttribute('aria-label'),labels[2]);
  root.querySelector('#history-toggle').click();
  assert.equal(root.querySelector('#history-title').textContent,labels[3]);
  root.querySelector('#history-close').click();
  await el.act('cancel');assert.equal(accounts[0].balance,balance);
  el.showScreenFeedback({success:false,code:'insufficient_funds',message:'Onvoldoende saldo'});
  assert.equal(root.querySelector('.screen-animation strong').textContent,labels[4]);
  assert.ok(!root.querySelector('.screen-animation span').textContent.includes('Onvoldoende saldo'));
}
const started=el.screenFeedback.started;
settings.dashboard_language='de';await el.refresh();
assert.equal(el.screenFeedback.started,started,'changing language does not replay the animation');
assert.equal(root.querySelector('.screen-animation strong').textContent,'Nicht genügend Guthaben');
settings.dashboard_language='auto';el.hass={...el._hass,language:'it-IT'};await el.refresh();
assert.equal(el.language,'en');assert.ok(root.querySelector('#pay').textContent.includes('Confirm amount'));
el.hass={...el._hass,language:'de-DE'};
assert.equal(el.language,'de');assert.equal(el.locale,'de-DE');
assert.equal(el.decimalSeparator,',');
assert.ok(root.querySelector('#pay').textContent.includes('Betrag bestätigen'));
settings.dashboard_language='en';await el.refresh();
assert.equal(el.decimalSeparator,'.');
assert.ok(root.querySelector('[data-key="."]'));
enter('');root.querySelector('[data-key="1"]').click();root.querySelector('[data-key="."]').click();root.querySelector('[data-key="5"]').click();
assert.equal(el.amount,'1.5');
await el.act('prepare');const preservedDraft=accounts[0].draft.id;
settings.dashboard_language='fr';await el.refresh();
assert.equal(accounts[0].draft.id,preservedDraft,'changing language preserves the prepared payment');
assert.equal(root.querySelector('#amount').value,'1,50');
assert.equal(root.querySelector('#cancel').getAttribute('aria-label'),'Annuler le paiement');
await el.act('cancel');

el.remove();w.document.body.append(el);await tick();clearInterval(el.timer);
assert.equal(root.querySelector('.screen-animation'),null,'saved results do not animate on reconnect');
el.showScreenFeedback({success:true},{direction:'deposit',amount:5});el.remove();
assert.equal(el.screenFeedback,null,'disconnect clears animation timer and state');
dom.window.close();console.log('Frontend passed: keypad, payments, account switching, three screen animations, NFC outcomes, expiry, no replay, cleanup, reduced motion, NFC-only confirmation, cancellation, pending control locks, history dialog and countdown');
})().catch(e=>{el?.remove();dom.window.close();console.error(e);process.exit(1)});
