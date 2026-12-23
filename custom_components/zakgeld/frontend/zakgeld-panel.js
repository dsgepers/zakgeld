/* Local, dependency-free Home Assistant custom panel. */
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
class ZakgeldPanel extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:"open"}); this.accounts=[]; this.selected="";
    this.amount=""; this.direction="withdraw"; this.busy=false; this.notice="";
    this.polling=false; this.requestId=null;
  }
  set hass(value) { this._hass=value; if (!this.started && this.isConnected) this.start(); }
  connectedCallback() { if (this._hass) this.start(); }
  disconnectedCallback() { clearInterval(this.timer); this.started=false; }
  start() { if(this.started) return; this.started=true; this.render(); this.refresh(); this.timer=setInterval(()=>this.refresh(),2000); }
  async refresh() {
    if(this.polling || !this._hass) return; this.polling=true;
    try {
      const accounts=await this._hass.callWS({type:"zakgeld/accounts"});
      const changed=JSON.stringify(accounts)!==JSON.stringify(this.accounts);
      const previous=this.account;
      const current=accounts.find(a=>a.id===this.selected);
      if(!this.busy && current?.result && JSON.stringify(current.result)!==JSON.stringify(previous?.result)) {
        this.notice="";
        if(current.result.success) { this.amount=""; this.requestId=null; }
      }
      this.accounts=accounts;
      if(!accounts.some(a=>a.id===this.selected)) this.selected=accounts[0]?.id || "";
      if(changed || this.offline) { this.offline=false; this.render(); }
    } catch { this.offline=true; this.failed=true; this.notice="Verbinding verbroken. Probeer het opnieuw."; this.render(); }
    finally { this.polling=false; }
  }
  get account() { return this.accounts.find(a=>a.id===this.selected); }
  money(units) { const a=this.account; return new Intl.NumberFormat("nl-NL",{style:"currency",currency:a?.currency||"EUR"}).format(units/10**(a?.precision??2)); }
  changed() { this.requestId=null; this.notice=""; }
  async act(action) {
    if(this.busy || !this.account) return;
    const accountId=this.selected;
    this.busy=true; this.notice=""; this.render();
    try {
      const data={type:"zakgeld/action",action,account_id:accountId};
      if(action!=="execute") Object.assign(data,{amount:this.amount,direction:this.direction});
      if(action==="transact") { this.requestId ||= crypto.randomUUID(); data.request_id=this.requestId; }
      await this._hass.callWS(data);
      this.notice=action==="prepare"?"Klaar! Scan de NFC-tag binnen 5 minuten.":"Gelukt! Je saldo is bijgewerkt.";
      this.failed=false;
      if(action!=="prepare") { this.amount=""; this.requestId=null; }
    } catch(e) { this.notice=e.message || "Transactie mislukt. Probeer opnieuw."; this.failed=true; }
    finally { this.busy=false; await this.refresh(); this.render(); }
  }
  render() {
    const a=this.account;
    const draft=a?.draft && a.draft.expires>Date.now()/1000?a.draft:null;
    const result=a?.result;
    const feedback=this.notice || (result?result.message:"");
    const failed=this.notice?this.failed:result?.success===false;
    this.shadowRoot.innerHTML=`
      <style>
      :host{display:block;height:100%;overflow:auto;background:#edf2f0;color:#153b35;font-family:Inter,system-ui,-apple-system,sans-serif;--mint:#b9f574}*{box-sizing:border-box}
      header{height:64px;display:flex;align-items:center;gap:12px;padding:0 20px;background:#fff;border-bottom:1px solid #dfe7e2;font-weight:750}header button{background:none;border:0;padding:10px;font-size:23px;color:#153b35}header small{margin-left:auto;font-size:11px;letter-spacing:2px;color:#6b8279}
      main{max-width:440px;margin:32px auto;padding:0 16px 32px}.eyebrow{font-size:11px;letter-spacing:2px;font-weight:800;text-transform:uppercase;color:#648178;margin:0 0 12px 4px}.terminal{border-radius:30px;background:#163e37;padding:23px;box-shadow:0 20px 50px #173a3526;color:white}.brand{display:flex;justify-content:space-between;align-items:center;margin-bottom:22px;font-size:17px;font-weight:750}.contactless{font-size:28px;transform:rotate(90deg);color:var(--mint)}
      .screen{background:#e8f4e3;color:#173e35;border-radius:17px;padding:18px;margin-bottom:18px}.screen label,.muted{display:block;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#587363}select{font:inherit;width:100%;padding:8px 0;border:0;border-bottom:1px solid #c9d8c3;background:transparent;color:#173e35;font-weight:750;font-size:20px;margin-bottom:12px;border-radius:0}.balance{display:flex;align-items:center;justify-content:space-between;font-size:13px}.balance strong{font-size:18px;font-variant-numeric:tabular-nums}.amount{display:flex;align-items:center;gap:8px;margin-top:22px}.amount span{font-size:17px;color:#587363}input{width:100%;min-width:0;background:transparent;border:0;outline:0;font:650 43px/1.3 system-ui;color:#173e35;text-align:right;font-variant-numeric:tabular-nums}input::placeholder{color:#92a58b}
      .directions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:18px}button{cursor:pointer;font:inherit;touch-action:manipulation}button:disabled,select:disabled,input:disabled{opacity:.5;cursor:wait}button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #75b8ff;outline-offset:3px}.dir{border:1px solid #66857b;background:transparent;border-radius:12px;padding:12px;color:#c5d6cd;font-size:13px;font-weight:650}.dir.active{background:var(--mint);border-color:var(--mint);color:#163e37}
      .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.key{border:0;border-radius:11px;background:#295047;color:white;font-size:26px;font-weight:550;min-height:54px}.key:active{background:#426c5f}.confirm{width:100%;border:0;background:var(--mint);color:#153b35;border-radius:12px;margin-top:15px;min-height:54px;font-weight:800;font-size:16px}.nfc{width:100%;border:1px solid #66857b;background:transparent;color:#e3eee7;border-radius:12px;padding:13px;font-size:13px;margin-top:9px}.note{text-align:center;color:#abc4b7;font-size:11px;line-height:1.5;margin:15px 0 0}
      .feedback{border-radius:13px;padding:14px 16px;margin-top:15px;background:#d9edcb;color:#254d27;font-size:14px;line-height:1.5}.feedback.error{background:#fbe2df;color:#8b302b}.pending{background:#fff1cc;color:#665123}.history{margin:27px 4px 0}.history h2{font-size:15px;margin-bottom:15px}.row{display:flex;justify-content:space-between;align-items:center;padding:13px 0;border-top:1px solid #d8e3dc;font-size:13px}.row small{display:block;color:#74857b;margin-top:4px;font-size:11px}.row strong{font-size:16px}.empty{padding:30px;line-height:1.7;background:white;border-radius:20px}.empty a{color:#25604c}footer{margin-top:22px;text-align:center;font-size:11px;color:#74857b}
      @media(max-width:480px){main{margin:18px auto;padding:0 12px 24px}.terminal{padding:20px}.key{min-height:51px}header{height:55px}.brand{margin-bottom:16px}}
      </style>
      <header><button id="menu" aria-label="Menu openen">☰</button>Zakgeld<small>MIJN EIGEN GELD</small></header>
      <main><p class="eyebrow">Een klein bedrag. Grote plannen.</p>${a?`
      <section class="terminal" aria-label="Zakgeld pinterminal"><div class="brand"><span>zakgeld<span style="color:var(--mint)">.</span></span><span class="contactless" aria-hidden="true">)))</span></div>
      <div class="screen"><label for="child">Rekening van</label><select id="child" ${this.busy?'disabled':''}>${this.accounts.map(c=>`<option value="${esc(c.id)}" ${c.id===this.selected?'selected':''}>${esc(c.name)}</option>`).join("")}</select><div class="balance"><span>Beschikbaar saldo</span><strong>${esc(this.money(a.balance))}</strong></div><div class="amount"><span>${esc(a.currency)}</span><input id="amount" inputmode="decimal" aria-label="Bedrag" placeholder="0${a.precision?',': ''}${'0'.repeat(a.precision)}" value="${esc(this.amount)}" maxlength="16" autocomplete="off" ${this.busy?'disabled':''}></div></div>
      <div class="directions"><button class="dir ${this.direction==='withdraw'?'active':''}" data-direction="withdraw" aria-pressed="${this.direction==='withdraw'}">− Afschrijven</button><button class="dir ${this.direction==='deposit'?'active':''}" data-direction="deposit" aria-pressed="${this.direction==='deposit'}">+ Bijschrijven</button></div>
      <div class="keys">${['1','2','3','4','5','6','7','8','9',',','0','⌫'].map(k=>`<button class="key" data-key="${k}" aria-label="${k==='⌫'?'Wis laatste cijfer':k}">${k}</button>`).join('')}</div>
      <button class="confirm" id="pay">${this.busy?'Even wachten…':this.direction==='withdraw'?'✓ Bedrag pinnen':'＋ Geld bijschrijven'}</button><button class="nfc" id="prepare">Klaarzetten voor NFC</button><p class="note">Kies je bedrag en bevestig met de knop.<br>Of zet het klaar en scan daarna je NFC-tag.</p></section>
      ${draft?`<div class="feedback pending" role="status">NFC klaar: ${draft.direction==='deposit'?'+':'−'} ${esc(this.money(draft.amount))}<br>Geldig tot ${esc(new Date(draft.expires*1000).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'}))}. <button id="execute">Nu uitvoeren</button></div>`:''}
      ${feedback?`<div class="feedback ${failed?'error':''}" role="${failed?'alert':'status'}">${esc(feedback)}</div>`:''}
      <section class="history"><h2>Laatste transacties</h2>${a.history.length?a.history.slice(0,8).map(t=>`<div class="row"><div>${t.direction==='deposit'?'Bijgeschreven':'Gepind'}<small>${esc(new Date(t.time*1000).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</small></div><strong>${t.direction==='deposit'?'+':'−'} ${esc(this.money(t.amount))}</strong></div>`).join(''):'<p class="muted">Je eerste transactie begint hier.</p>'}</section>`:
      `<div class="empty"><h2>Welkom bij Zakgeld</h2>Maak voor ieder kind een rekening aan via <a href="/config/integrations/dashboard/add?domain=zakgeld">Instellingen → Integraties → Zakgeld toevoegen</a>. Daarna verschijnt de pinterminal hier vanzelf.</div>`}<footer>Zakgeld · Gespaard voor iets moois</footer></main>`;
    const root=this.shadowRoot;
    root.querySelector('#menu').onclick=()=>this.dispatchEvent(new CustomEvent('hass-toggle-menu',{bubbles:true,composed:true}));
    if(!a) return;
    if(this.busy) root.querySelectorAll('button:not(#menu)').forEach(b=>b.disabled=true);
    root.querySelector('#child').onchange=e=>{this.selected=e.target.value;this.amount='';this.changed();this.render();};
    root.querySelector('#amount').oninput=e=>{this.amount=e.target.value;this.changed();};
    root.querySelectorAll('[data-direction]').forEach(b=>b.onclick=()=>{this.direction=b.dataset.direction;this.changed();this.render();});
    root.querySelectorAll('[data-key]').forEach(b=>b.onclick=()=>{const k=b.dataset.key;if(k==='⌫')this.amount=this.amount.slice(0,-1);else if(k===','){if(!/[,.]/.test(this.amount)&&a.precision)this.amount=(this.amount||'0')+',';}else if(this.amount.length<16)this.amount+=k;this.changed();this.render();});
    root.querySelector('#pay').onclick=()=>this.act('transact');
    root.querySelector('#prepare').onclick=()=>this.act('prepare');
    if(draft)root.querySelector('#execute').onclick=()=>this.act('execute');
  }
}
if(!customElements.get('zakgeld-panel')) customElements.define('zakgeld-panel',ZakgeldPanel);
