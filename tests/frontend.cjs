const {JSDOM}=require('jsdom');
const fs=require('fs');const assert=require('node:assert/strict');
const dom=new JSDOM('<body></body>',{runScripts:'outside-only',url:'https://example.test/zakgeld'});
const w=dom.window;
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
el=w.document.createElement('zakgeld-panel-9-8-7');
el.hass={callWS:async data=>{
  calls.push(data);
  if(data.type==='zakgeld/accounts')return structuredClone(accounts);
  const a=accounts.find(a=>a.id===data.account_id);
  const amount=data.action==='execute'?a.draft.amount:Math.round(Number(data.amount.replace(',','.'))*10**a.precision);
  const direction=data.action==='execute'?a.draft.direction:data.direction;
  if(data.action==='prepare') { a.draft={amount,direction,expires:Date.now()/1000+300};a.result=null;return {success:true}; }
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
assert.equal(root.querySelector('.screen-animation'),null,'no animation on initial load');
root.querySelector('[data-key="2"]').click();root.querySelector('[data-key=","]').click();root.querySelector('[data-key="5"]').click();
assert.equal(root.querySelector('#amount').value,'2,5');
root.querySelector('[data-direction="deposit"]').click();root.querySelector('#pay').click();await tick();
const pay=calls.find(c=>c.action==='transact');assert.equal(pay.amount,'2,5');assert.equal(pay.direction,'deposit');assert.equal(pay.account_id,'one');assert.ok(pay.request_id);
assert.equal(root.querySelector('#amount').value,'');
assert.match(root.querySelector('.screen .screen-animation.deposit').textContent,/Geld erbij!/);
assert.match(root.querySelector('.screen-animation').textContent,/2,50.*bijgeschreven/);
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

el.remove();w.document.body.append(el);await tick();clearInterval(el.timer);
assert.equal(root.querySelector('.screen-animation'),null,'saved results do not animate on reconnect');
el.showScreenFeedback({success:true},{direction:'deposit',amount:5});el.remove();
assert.equal(el.screenFeedback,null,'disconnect clears animation timer and state');
dom.window.close();console.log('Frontend passed: keypad, payments, account switching, three screen animations, NFC outcomes, expiry, no replay, cleanup and reduced motion');
})().catch(e=>{el?.remove();dom.window.close();console.error(e);process.exit(1)});
