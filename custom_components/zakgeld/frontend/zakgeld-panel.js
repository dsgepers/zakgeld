/* Local, dependency-free Home Assistant custom panel. */
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
class ZakgeldPanel extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:"open"}); this.accounts=[]; this.selected="";
    this.amount=""; this.direction="withdraw"; this.busy=false; this.notice="";
    this.polling=false; this.requestId=null; this.screenFeedback=null; this.historyOpen=false;
  }
  set hass(value) { this._hass=value; if (!this.started && this.isConnected) this.start(); }
  connectedCallback() { if (this._hass) this.start(); }
  disconnectedCallback() { clearInterval(this.timer); clearInterval(this.countdownTimer); this.clearScreenFeedback(); this.historyOpen=false; this.shadowRoot.querySelector('dialog')?.close(); this.started=false; }
  start() { if(this.started) return; this.started=true; this.render(); this.refresh(); this.timer=setInterval(()=>this.refresh(),2000); this.countdownTimer=setInterval(()=>this.updateCountdown(),1000); }
  async refresh() {
    if(this.polling || !this._hass) return; this.polling=true;
    try {
      const accounts=await this._hass.callWS({type:"zakgeld/accounts"});
      const changed=JSON.stringify(accounts)!==JSON.stringify(this.accounts);
      const previous=this.account;
      const current=accounts.find(a=>a.id===this.selected);
      const pendingExpired=this.shadowRoot.querySelector('.pending') && current?.draft?.expires<=Date.now()/1000;
      if(!this.busy && previous?.draft && (!current?.draft || pendingExpired) && !current?.result) this.notice="";
      if(!this.busy && previous && current?.result && JSON.stringify(current.result)!==JSON.stringify(previous.result)) {
        this.notice="";
        if(current.result.success) { this.amount=""; this.requestId=null; }
        this.showScreenFeedback(current.result, current.result.success?current.history[0]:current.draft);
      }
      this.accounts=accounts;
      if(!accounts.some(a=>a.id===this.selected)) this.selected=accounts[0]?.id || "";
      if(changed || this.offline || pendingExpired) { this.offline=false; this.render(); }
    } catch { this.offline=true; this.failed=true; this.notice="Verbinding verbroken. Probeer het opnieuw."; this.render(); }
    finally { this.polling=false; }
  }
  get account() { return this.accounts.find(a=>a.id===this.selected); }
  money(units) { const a=this.account; return new Intl.NumberFormat("nl-NL",{style:"currency",currency:a?.currency||"EUR"}).format(units/10**(a?.precision??2)); }
  countdown(draft) {
    const seconds=Math.max(0,Math.ceil(draft.expires-Date.now()/1000));
    return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  }
  updateCountdown() {
    const timer=this.shadowRoot.querySelector('#nfc-countdown');
    if(!timer || !this.account?.draft) return;
    if(this.account.draft.expires<=Date.now()/1000) {
      this.notice="De klaargezette betaling is verlopen."; this.failed=false; this.render();
    } else timer.textContent=this.countdown(this.account.draft);
  }
  closeHistory() {
    this.historyOpen=false; this.render(); this.shadowRoot.querySelector('#history-toggle')?.focus();
  }
  clearScreenFeedback() {
    clearTimeout(this.feedbackTimer); this.screenFeedback=null;
    this.shadowRoot.querySelector('.screen-animation')?.remove();
  }
  showScreenFeedback(result, transaction) {
    this.clearScreenFeedback();
    if(!this.isConnected) return;
    const success=result.success===true;
    const direction=transaction?.direction || this.direction;
    const kind=success?(direction==='deposit'?'deposit':'withdraw'):'declined';
    const title=success?(kind==='deposit'?'Geld erbij!':'Gepind!'):
      (/onvoldoende/i.test(result.message)?'Onvoldoende saldo':'Niet gelukt');
    const detail=success && Number.isInteger(transaction?.amount)?
      `${this.money(transaction.amount)} ${kind==='deposit'?'bijgeschreven':'afgeschreven'}`:
      (success?'Je saldo is bijgewerkt.':result.message || 'Probeer het opnieuw.');
    this.screenFeedback={kind,title,detail,accountId:this.selected,started:Date.now()};
    this.feedbackTimer=setTimeout(()=>{ this.clearScreenFeedback(); },2800);
    this.render();
  }
  changed() { this.requestId=null; this.notice=""; this.clearScreenFeedback(); }
  async act(action) {
    if(this.busy || !this.account) return;
    if(action==='transact' && this.account.nfc_only) action='prepare';
    const accountId=this.selected;
    this.clearScreenFeedback();
    const draft=this.account.draft;
    this.busy=true; this.notice=""; this.render();
    try {
      const data={type:"zakgeld/action",action,account_id:accountId};
      if(action==='prepare' || action==='transact') Object.assign(data,{amount:this.amount,direction:this.direction});
      if(action==='cancel' && draft?.id) data.draft_id=draft.id;
      if(action==="transact") { this.requestId ||= crypto.randomUUID(); data.request_id=this.requestId; }
      const result=await this._hass.callWS(data);
      const prepared=action==='prepare' || result.prepared;
      this.notice=prepared?"Klaar! Scan de NFC-tag binnen 5 minuten.":action==='cancel'?
        (result.cancelled?'Betaling geannuleerd.':'Er staat geen betaling meer klaar.'):
        "Gelukt! Je saldo is bijgewerkt.";
      this.failed=false;
      if(!prepared && action!=='cancel') {
        this.showScreenFeedback({success:true},result);
        this.amount=""; this.requestId=null;
      }
    } catch(e) {
      this.notice=e.message || "Transactie mislukt. Probeer opnieuw."; this.failed=true;
      this.showScreenFeedback({success:false,message:this.notice},action==='execute'?draft:null);
    }
    finally { await this.refresh(); this.busy=false; this.render(); }
  }
  render() {
    const historyScroll=this.shadowRoot.querySelector('.history-list')?.scrollTop || 0;
    const a=this.account;
    const draft=a?.draft && a.draft.expires>Date.now()/1000?a.draft:null;
    const waiting=Boolean(draft);
    const displayAmount=waiting?(draft.amount/10**a.precision).toFixed(a.precision).replace('.',','):this.amount;
    const displayDirection=waiting?draft.direction:this.direction;
    const result=a?.result;
    const feedback=this.notice || (result?result.message:"");
    const failed=this.notice?this.failed:result?.success===false;
    const animation=this.screenFeedback?.accountId===this.selected?this.screenFeedback:null;
    const animationMarkup=animation?`<div class="screen-animation ${animation.kind}" role="${animation.kind==='declined'?'alert':'status'}" style="--elapsed:-${Date.now()-animation.started}ms">
      <div class="result-symbol" aria-hidden="true">${animation.kind==='deposit'?
        '<svg viewBox="0 0 100 100"><circle class="coin-back" cx="43" cy="57" r="31"/><circle class="coin" cx="55" cy="43" r="31"/><path class="coin-plus" d="M55 29v28M41 43h28"/></svg>':
        `<svg viewBox="0 0 100 100"><circle class="result-ring" cx="50" cy="50" r="39"/><path class="result-stroke" d="${animation.kind==='declined'?'M36 36l28 28M64 36L36 64':'M29 51l14 14 29-31'}"/></svg>`}</div>
      <strong>${esc(animation.title)}</strong><span>${esc(animation.detail)}</span></div>`:'';
    this.shadowRoot.innerHTML=`
      <style>
      :host{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;background:#edf2f0;color:#153b35;font-family:Inter,system-ui,-apple-system,sans-serif;--mint:#b9f574}*{box-sizing:border-box}
      button{cursor:pointer;font:inherit;touch-action:manipulation}button:disabled,select:disabled,input:disabled{opacity:.5;cursor:default}button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #75b8ff;outline-offset:3px}
      header{flex:0 0 64px;display:flex;align-items:center;gap:12px;padding:0 16px;background:#fff;border-bottom:1px solid #dfe7e2;font-weight:750}header small{margin-left:auto;font-size:10px;letter-spacing:1.6px;color:#6b8279}.icon-button{display:grid;place-items:center;flex-shrink:0;width:44px;height:44px;border:0;border-radius:10px;background:transparent;color:inherit;padding:10px}.icon-button svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}#menu{font-size:23px}#history-toggle{color:#466c60}
      main{display:flex;justify-content:center;align-items:flex-start;flex:1;min-height:0;padding:24px 16px;overflow:auto}.terminal{display:grid;grid-template-rows:auto minmax(128px,1fr) auto minmax(176px,1.2fr) auto auto;gap:12px;width:100%;max-width:440px;height:100%;max-height:800px;min-height:600px;border-radius:28px;background:#163e37;padding:22px;box-shadow:0 20px 50px #173a3526;color:white}.brand{display:flex;justify-content:space-between;align-items:center;font-size:17px;font-weight:750}.contactless{font-size:26px;line-height:1;transform:rotate(90deg);color:var(--mint)}
      .screen{display:flex;flex-direction:column;min-height:0;background:#e8f4e3;color:#173e35;border-radius:17px;padding:16px}.account-picker{display:flex;align-items:center;gap:12px}.screen label{flex-shrink:0;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#587363}select{font:inherit;min-width:0;width:100%;padding:5px 0;border:0;border-bottom:1px solid #c9d8c3;background:transparent;color:#173e35;font-weight:750;font-size:20px;border-radius:0}.balance{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;margin-top:8px}.balance strong{font-size:18px;font-variant-numeric:tabular-nums}.amount{display:flex;align-items:center;gap:8px;margin-top:auto;padding-top:6px}.amount span{font-size:15px;color:#587363}input{width:100%;min-width:0;min-height:0;background:transparent;border:0;outline:0;font:650 46px/1.1 system-ui;color:#173e35;text-align:right;font-variant-numeric:tabular-nums}input::placeholder{color:#92a58b}
      .screen{position:relative;overflow:hidden}.screen-animation{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;text-align:center;background:#e8f4e3;color:#24563c;pointer-events:none;animation:screen-result 2.8s both;animation-delay:var(--elapsed)}.screen-animation.declined{background:#fbe2df;color:#963c35}.screen-animation.deposit{background:#eaf6cb}.screen-animation strong{font-size:22px;line-height:1.2}.screen-animation span{font-size:13px;line-height:1.4}.result-symbol{width:80px;height:80px}.result-symbol svg{width:100%;height:100%;overflow:visible}.result-ring{fill:#d0e7c7;stroke:currentColor;stroke-width:3}.result-stroke{fill:none;stroke:currentColor;stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:100;stroke-dashoffset:100;animation:draw-result .55s .15s both;animation-delay:calc(var(--elapsed) + .15s)}.withdraw .result-symbol{animation:result-pop .55s both;animation-delay:var(--elapsed)}.declined .result-ring{fill:#f4c7c1}.declined .result-symbol{animation:result-shake .55s both;animation-delay:var(--elapsed)}.coin-back{fill:#d7ac36;stroke:#9b7723;stroke-width:2}.coin{fill:#f7d766;stroke:#a67e23;stroke-width:3}.coin-plus{fill:none;stroke:#74571c;stroke-width:5;stroke-linecap:round}.deposit .result-symbol{animation:coin-rise .8s both;animation-delay:var(--elapsed)}
      @keyframes screen-result{0%{opacity:0}7%,88%{opacity:1}100%{opacity:0}}@keyframes draw-result{to{stroke-dashoffset:0}}@keyframes result-pop{0%{transform:scale(.5)}65%{transform:scale(1.12)}100%{transform:scale(1)}}@keyframes result-shake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-7px)}40%,80%{transform:translateX(7px)}}@keyframes coin-rise{0%{opacity:0;transform:translateY(25px) rotate(-18deg)}65%{opacity:1;transform:translateY(-7px) rotate(7deg)}100%{opacity:1;transform:translateY(0) rotate(0)}}
      @media(prefers-reduced-motion:reduce){.screen-animation,.screen-animation .result-symbol,.screen-animation .result-stroke{animation:none}.result-stroke{stroke-dashoffset:0}}
      .directions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.dir{min-height:44px;border:1px solid #66857b;background:transparent;border-radius:12px;padding:8px;color:#c5d6cd;font-size:13px;font-weight:650}.dir.active{background:var(--mint);border-color:var(--mint);color:#163e37}
      .keys{display:grid;min-height:0;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(4,minmax(44px,1fr));gap:8px}.key{min-width:0;border:0;border-radius:11px;background:#295047;color:white;font-size:28px;font-weight:550;padding:4px}.key:active{background:#426c5f}
      .action-area{display:grid;gap:6px}.payment-actions{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:10px}.payment-actions.single{grid-template-columns:1fr}.confirm,.nfc,.cancel{width:100%;min-height:58px;border-radius:12px;padding:10px;border:0;font-weight:750;font-size:15px}.confirm{background:var(--mint);color:#153b35}.nfc{background:transparent;border:1px solid #66857b;color:#e3eee7;font-size:12px;line-height:1.3}.confirm.waiting{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;opacity:1;background:#cfe4be;color:#284e38;font-size:13px}.countdown{font-size:17px;font-weight:800;font-variant-numeric:tabular-nums}.cancel{display:grid;place-items:center;background:#63423b;border:1px solid #a47266;color:#ffe4d8}.cancel svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}.manual-execute{justify-self:center;min-height:30px;padding:3px 12px;border:0;background:transparent;color:#c5d6cd;text-decoration:underline;font-size:12px}
      .terminal-status{min-height:32px;display:flex;align-items:center;justify-content:center;text-align:center;color:#c4dbc8;font-size:12px;line-height:16px}.terminal-status.error{color:#ffbcb2}.empty{max-width:440px;margin:auto;padding:28px;line-height:1.7;background:white;border-radius:20px}.empty a{color:#25604c}
      .history-dialog{width:min(460px,calc(100% - 32px));max-height:calc(100dvh - 40px);padding:0;border:0;border-radius:22px;color:#153b35;background:#f4f8f2;box-shadow:0 24px 80px #071e2b55}.history-dialog::backdrop{background:#071e2bb3;backdrop-filter:blur(4px)}.history-sheet{display:flex;flex-direction:column;max-height:calc(100dvh - 40px);padding:20px}.history-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-shrink:0;padding-bottom:15px}.history-heading h2{margin:0;font-size:22px}.history-heading p{margin:5px 0 0;font-size:13px;color:#648178}.history-list{min-height:0;overflow-y:auto;overscroll-behavior:contain}.row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border-top:1px solid #d8e3dc;font-size:13px}.row small{display:block;color:#74857b;margin-top:4px;font-size:11px}.row strong{white-space:nowrap;font-size:16px}.history-empty{color:#648178;font-size:14px;line-height:1.6}
      @media(max-width:600px){header{flex-basis:55px;padding:0 10px;gap:8px}main{padding:0;align-items:stretch}.terminal{max-width:none;max-height:none;min-height:0;border-radius:0;box-shadow:none;padding:16px;padding-bottom:max(16px,env(safe-area-inset-bottom));grid-template-rows:minmax(128px,1fr) auto minmax(176px,1.25fr) auto auto;gap:12px}.brand{display:none}.screen{padding:14px}.key{font-size:clamp(25px,4dvh,34px)}.history-dialog{width:calc(100% - 24px);border-radius:18px}}
      @media(max-width:600px) and (max-height:720px){.terminal{padding:8px;padding-bottom:max(8px,env(safe-area-inset-bottom));gap:7px;grid-template-rows:minmax(108px,1fr) auto minmax(176px,1.2fr) auto auto}.screen{padding:8px 12px}.screen-animation{padding:10px;gap:5px}.screen-animation strong{font-size:20px}.result-symbol{width:52px;height:52px;flex-shrink:0}.balance{margin-top:4px;font-size:11px}.balance strong{font-size:16px}select{font-size:18px;padding:3px 0}input{font-size:36px}.amount{padding-top:2px}.keys{gap:6px}.confirm,.nfc,.cancel{min-height:52px;padding:7px}.terminal-status{min-height:24px;font-size:11px;line-height:13px}.payment-actions{gap:8px}}
      @media(max-width:360px){header small{font-size:8px;letter-spacing:1px}.screen label{font-size:9px}.confirm{font-size:13px}}
      </style>
      <header><button class="icon-button" id="menu" aria-label="Menu openen">☰</button>Zakgeld<small>MIJN EIGEN GELD</small><button class="icon-button" id="history-toggle" aria-label="Transactiegeschiedenis openen" title="Transactiegeschiedenis" aria-haspopup="dialog" aria-controls="history-dialog" aria-expanded="${this.historyOpen}" ${a?'':'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.6 7.4M3 5v6h6M12 7v5l3 2"/></svg></button></header>
      <main>${a?`
      <section class="terminal" aria-label="Zakgeld pinterminal"><div class="brand"><span>zakgeld<span style="color:var(--mint)">.</span></span><span class="contactless" aria-hidden="true">)))</span></div>
      <div class="screen"><div class="account-picker"><label for="child">Rekening van</label><select id="child" ${this.busy?'disabled':''}>${this.accounts.map(c=>`<option value="${esc(c.id)}" ${c.id===this.selected?'selected':''}>${esc(c.name)}</option>`).join("")}</select></div><div class="balance"><span>Beschikbaar saldo</span><strong>${esc(this.money(a.balance))}</strong></div><div class="amount"><span>${esc(a.currency)}</span><input id="amount" inputmode="decimal" aria-label="Bedrag" placeholder="0${a.precision?',': ''}${'0'.repeat(a.precision)}" value="${esc(displayAmount)}" maxlength="16" autocomplete="off" ${this.busy || waiting?'disabled':''}></div>${animationMarkup}</div>
      <div class="directions"><button class="dir ${displayDirection==='withdraw'?'active':''}" data-direction="withdraw" aria-pressed="${displayDirection==='withdraw'}">− Afschrijven</button><button class="dir ${displayDirection==='deposit'?'active':''}" data-direction="deposit" aria-pressed="${displayDirection==='deposit'}">+ Bijschrijven</button></div>
      <div class="keys">${['1','2','3','4','5','6','7','8','9',',','0','⌫'].map(k=>`<button class="key" data-key="${k}" aria-label="${k==='⌫'?'Wis laatste cijfer':k}">${k}</button>`).join('')}</div>
      <div class="action-area"><div class="payment-actions ${draft?'pending':a.nfc_only?'single':''}">
      <button class="confirm ${draft?'waiting':''}" id="pay" ${waiting?'disabled':''}>${this.busy?'Even wachten…':draft?`<span>Wachten op NFC</span><span class="countdown" id="nfc-countdown" role="timer" aria-label="Resterende tijd" aria-live="off">${this.countdown(draft)}</span>`:a.nfc_only?'✓ Bevestig bedrag':this.direction==='withdraw'?'✓ Bedrag pinnen':'＋ Geld bijschrijven'}</button>
      ${draft?'<button class="cancel" id="cancel" aria-label="Betaling annuleren" title="Annuleren"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>':a.nfc_only?'':'<button class="nfc" id="prepare" aria-label="Klaarzetten voor NFC">Klaarzetten<br>voor NFC</button>'}
      </div>${draft&&!a.nfc_only?'<button class="manual-execute" id="execute">Nu uitvoeren</button>':''}</div>
      <div class="terminal-status ${failed?'error':''}" role="${failed?'alert':'status'}">${esc(feedback)}</div></section>`:
      `<div class="empty"><h2>Welkom bij Zakgeld</h2>Maak voor ieder kind een rekening aan via <a href="/config/integrations/dashboard/add?domain=zakgeld">Instellingen → Integraties → Zakgeld toevoegen</a>. Daarna verschijnt de pinterminal hier vanzelf.</div>`}</main>
      ${this.historyOpen && a?`<dialog class="history-dialog" id="history-dialog" aria-labelledby="history-title"><section class="history-sheet"><div class="history-heading"><div><h2 id="history-title">Transacties</h2><p>${esc(a.name)} · ${esc(this.money(a.balance))}</p></div><button class="icon-button" id="history-close" aria-label="Geschiedenis sluiten"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><div class="history-list">${a.history.length?a.history.map(t=>`<div class="row"><div>${t.direction==='deposit'?'Bijgeschreven':'Gepind'}<small>${esc(new Date(t.time*1000).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))}</small></div><strong>${t.direction==='deposit'?'+':'−'} ${esc(this.money(t.amount))}</strong></div>`).join(''):'<p class="history-empty">Nog geen transacties voor deze rekening.</p>'}</div></section></dialog>`:''}`;
    const root=this.shadowRoot;
    root.querySelector('#menu').onclick=()=>this.dispatchEvent(new CustomEvent('hass-toggle-menu',{bubbles:true,composed:true}));
    if(!a) return;
    root.querySelector('#history-toggle').onclick=()=>{this.historyOpen=true;this.render();};
    if(this.historyOpen) {
      const dialog=root.querySelector('#history-dialog');
      dialog.showModal();
      root.querySelector('.history-list').scrollTop=historyScroll;
      root.querySelector('#history-close').onclick=()=>this.closeHistory();
      dialog.oncancel=event=>{event.preventDefault();this.closeHistory();};
      dialog.onclick=event=>{if(event.target===dialog)this.closeHistory();};
    }
    if(this.busy) root.querySelectorAll('.terminal button').forEach(b=>b.disabled=true);
    if(waiting) root.querySelectorAll('[data-key],[data-direction]').forEach(b=>b.disabled=true);
    root.querySelector('#child').onchange=e=>{this.selected=e.target.value;this.amount='';this.changed();this.render();};
    root.querySelector('#amount').oninput=e=>{this.amount=e.target.value;this.changed();};
    root.querySelectorAll('[data-direction]').forEach(b=>b.onclick=()=>{this.direction=b.dataset.direction;this.changed();this.render();});
    root.querySelectorAll('[data-key]').forEach(b=>b.onclick=()=>{const k=b.dataset.key;if(k==='⌫')this.amount=this.amount.slice(0,-1);else if(k===','){if(!/[,.]/.test(this.amount)&&a.precision)this.amount=(this.amount||'0')+',';}else if(this.amount.length<16)this.amount+=k;this.changed();this.render();});
    root.querySelector('#pay').onclick=()=>this.act(a.nfc_only?'prepare':'transact');
    if(!draft && !a.nfc_only) root.querySelector('#prepare').onclick=()=>this.act('prepare');
    if(draft) {
      if(!a.nfc_only) root.querySelector('#execute').onclick=()=>this.act('execute');
      root.querySelector('#cancel').onclick=()=>this.act('cancel');
    }
  }
}
const release = new URL(import.meta.url).searchParams.get('v') || 'local';
const componentName = `zakgeld-panel-${release.toLowerCase().replace(/[^a-z0-9_-]/g,'-')}`;
if(!customElements.get(componentName)) customElements.define(componentName,ZakgeldPanel);
