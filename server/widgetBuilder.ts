// Lightweight, < 30KB Shadow DOM embeddable widget builder (Section 9)
// Zero secret keys, zero payment accounts/numbers ever embedded.

export function buildWidgetScript(baseOrigin: string): string {
  const safeBase = baseOrigin.replace(/['"\\]/g, '');
  return `(function(){
  if(window.__nionsoWidgetLoaded) return;
  window.__nionsoWidgetLoaded = true;
  var sc = document.currentScript || (function(){
    var scripts = document.getElementsByTagName('script');
    for(var i=scripts.length-1;i>=0;i--){
      if(scripts[i].getAttribute('data-site-key')) return scripts[i];
    }
    return null;
  })();
  var siteKey = sc ? (sc.getAttribute('data-site-key') || '') : '';
  if(!siteKey) return;
  var originBase = '${safeBase}' || (sc && sc.src ? new URL(sc.src).origin : window.location.origin);

  var host = document.createElement('div');
  host.id = 'nionso-widget-host';
  host.style.cssText = 'position:fixed;z-index:2147483000;bottom:20px;right:20px;';
  document.body.appendChild(host);
  var shadow = host.attachShadow({mode:'open'});

  var cfg = {
    primaryColor:'#F2B705',
    accentColor:'#3B2A1A',
    welcomeMessage:'Bonjour ! Je suis l’assistante NIONSO IA, comment puis-je vous aider ?',
    position:'bottom-right',
    whiteLabel:false,
    name:'NIONSO IA'
  };

  function safeHex(val, fallback){
    return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;
  }

  function render(){
    var pCol = safeHex(cfg.primaryColor, '#F2B705');
    var aCol = safeHex(cfg.accentColor, '#3B2A1A');
    if(cfg.position === 'bottom-left'){
      host.style.right = 'auto';
      host.style.left = '20px';
    }
    shadow.innerHTML = '<style>'
      + '*{box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;}'
      + '.btn{width:56px;height:56px;border-radius:999px;border:none;cursor:pointer;background:'+pCol+';color:'+aCol+';box-shadow:0 8px 24px rgba(0,0,0,.22);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;}'
      + '.panel{display:none;position:fixed;bottom:86px;'+(cfg.position==='bottom-left'?'left:20px;':'right:20px;')+'width:340px;max-width:calc(100vw - 24px);height:460px;max-height:75vh;background:#FFFDF7;border:1px solid #C9A227;border-radius:18px;box-shadow:0 16px 40px rgba(0,0,0,.25);flex-direction:column;overflow:hidden;color:#1A1A1A;}'
      + '.panel.open{display:flex;}'
      + '.hdr{padding:12px 14px;background:'+aCol+';color:#FFF8E7;display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;}'
      + '.msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;font-size:13px;line-height:1.4;}'
      + '.b{padding:8px 11px;border-radius:12px;max-width:85%;word-wrap:break-word;}'
      + '.bu{align-self:flex-end;background:'+aCol+';color:#FFF8E7;}'
      + '.ba{align-self:flex-start;background:#FFF8E7;border:1px solid rgba(201,162,39,.4);}'
      + '.consent{padding:6px 12px;background:#FFF8E7;font-size:10px;color:#555;border-top:1px solid rgba(201,162,39,.25);}'
      + '.frm{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(201,162,39,.3);background:#fff;}'
      + '.inp{flex:1;border:1px solid rgba(201,162,39,.5);border-radius:10px;padding:7px 10px;font-size:13px;outline:none;}'
      + '.snd{border:none;border-radius:10px;padding:0 12px;background:'+pCol+';color:'+aCol+';font-weight:700;cursor:pointer;font-size:12px;}'
      + '</style>'
      + '<div class="panel" id="p">'
      + '  <div class="hdr"><span id="w-title"></span><button id="x" style="background:none;border:none;color:#FFF8E7;cursor:pointer;font-size:16px;">✕</button></div>'
      + '  <div class="msgs" id="m"><div class="b ba" id="w-welcome"></div></div>'
      + '  <div class="consent">Assistant IA · Les échanges restent confidentiels.'+(cfg.whiteLabel?'':' Propulsé par NIONSO IA Studio (Himara Group)')+'</div>'
      + '  <form class="frm" id="f"><input class="inp" id="i" placeholder="Posez votre question..." required /><button class="snd" type="submit">Envoyer</button></form>'
      + '</div>'
      + '<button class="btn" id="b" aria-label="Ouvrir l’assistant">✦</button>';

    var titleEl = shadow.getElementById('w-title');
    var welcomeEl = shadow.getElementById('w-welcome');
    if(titleEl) titleEl.textContent = String(cfg.name || 'NIONSO IA');
    if(welcomeEl) welcomeEl.textContent = String(cfg.welcomeMessage || '');

    var p = shadow.getElementById('p');
    var b = shadow.getElementById('b');
    var x = shadow.getElementById('x');
    var f = shadow.getElementById('f');
    var i = shadow.getElementById('i');
    var m = shadow.getElementById('m');

    b.onclick = function(){ p.classList.toggle('open'); };
    x.onclick = function(){ p.classList.remove('open'); };
    f.onsubmit = function(ev){
      ev.preventDefault();
      var q = (i.value || '').trim();
      if(!q) return;
      i.value = '';
      var ud = document.createElement('div');
      ud.className = 'b bu';
      ud.textContent = q;
      m.appendChild(ud);
      var ad = document.createElement('div');
      ad.className = 'b ba';
      ad.textContent = '...';
      m.appendChild(ad);
      m.scrollTop = m.scrollHeight;

      fetch(originBase + '/api/widget/chat', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ siteKey: siteKey, question: q })
      }).then(function(r){ return r.json(); }).then(function(d){
        ad.textContent = d.answer || d.error || 'Indisponible';
        m.scrollTop = m.scrollHeight;
      }).catch(function(){
        ad.textContent = 'Connexion instable, réessayez.';
      });
    };
  }

  fetch(originBase + '/api/widget/config?siteKey=' + encodeURIComponent(siteKey))
    .then(function(r){ if(!r.ok) throw new Error('blocked'); return r.json(); })
    .then(function(data){
      if(data && data.widget){
        cfg = Object.assign(cfg, data.widget);
        render();
      }
    }).catch(function(){
      host.remove();
    });
})();`;
}
