// ============================================================
// Atualização dentro do jogo (v4.1) — Dragon Ball: Royale
// Ao abrir (e a cada 15 min), pergunta ao servidor do Cesar
// (GET /version) se há versão maior que a instalada. Se houver,
// mostra pop-up futurista com o que mudou, ATUALIZAR AGORA e
// DEPOIS. No Android baixa o APK com barra de progresso pela
// ponte nativa (AndroidUpdate) e abre o instalador do sistema
// (o Android sempre pede a confirmação — nada é silencioso).
// Ao instalar por cima, o sistema fecha o jogo antigo; tocar
// em ABRIR no instalador já entra na versão nova (reinício).
// No iPhone/navegador, ATUALIZAR limpa o cache e recarrega.
// ============================================================
(function () {
  "use strict";
  var FALLBACK_CODE = 26; // versionCode desta versão (web/iPhone)
  var API = (window.GAME_CONFIG && window.GAME_CONFIG.apiBaseUrl) ||
            window.DBZ_SERVER_URL ||
            "https://dragon-ball-legends-servidor.onrender.com";
  var showing = false, downloading = false, latest = null;

  function currentCode() {
    try {
      if (window.AndroidUpdate && AndroidUpdate.getVersionCode)
        return AndroidUpdate.getVersionCode();
    } catch (e) {}
    return FALLBACK_CODE;
  }

  function snoozed(code) {
    try {
      var s = JSON.parse(localStorage.getItem("dbz-update-snooze") || "{}");
      return s.code === code && Date.now() < s.until;
    } catch (e) { return false; }
  }

  function check() {
    if (showing || downloading) return;
    fetch(API + "/version?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.versionCode) return;
        if (v.versionCode > currentCode() && !snoozed(v.versionCode)) {
          latest = v;
          // espera a intro OG Games (7s) passar pra não cobrir a abertura
          var wait = Math.max(0, (window.__dbzIntroUntil || 0) - Date.now());
          setTimeout(function () { if (!showing) showPopup(v); }, wait + 400);
        }
      })
      .catch(function () { /* offline/servidor dormindo: tenta na próxima */ });
  }

  function el(tag, css, html) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function showPopup(v) {
    showing = true;
    var back = el("div",
      "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;" +
      "justify-content:center;background:rgba(4,2,18,.78);backdrop-filter:blur(3px);" +
      "font-family:system-ui,sans-serif;padding:18px;box-sizing:border-box");
    var card = el("div",
      "width:min(420px,94vw);background:linear-gradient(160deg,#160a3d,#0b0620 60%,#1d0533);" +
      "border:2px solid #00e5ff;border-radius:20px;padding:22px 20px;color:#fff;" +
      "box-shadow:0 0 32px rgba(0,229,255,.55),0 0 70px rgba(255,0,170,.35);text-align:center");
    var changes = (v.changes || []).map(function (c) {
      return "<li style='margin:4px 0;text-align:left'>⚡ " + String(c).replace(/</g, "&lt;") + "</li>";
    }).join("");
    card.appendChild(el("div",
      "font-size:26px;font-weight:900;letter-spacing:.04em;color:#ffd700;" +
      "text-shadow:0 0 14px rgba(255,180,0,.8)",
      "🚀 NOVA ATUALIZAÇÃO"));
    card.appendChild(el("div", "margin-top:6px;font-size:15px;color:#bffcff",
      "Dragon Ball: Royale <b>v" + String(v.versionName || v.versionCode).replace(/</g, "&lt;") +
      "</b> já está disponível!"));
    if (changes) card.appendChild(el("ul",
      "margin:14px 4px 4px;padding-left:18px;font-size:14px;line-height:1.35;color:#e8e4ff", changes));

    var barWrap = el("div",
      "display:none;margin:16px 0 4px;height:16px;border-radius:9px;overflow:hidden;" +
      "background:rgba(255,255,255,.14);border:1px solid rgba(0,229,255,.6)");
    var bar = el("div",
      "height:100%;width:0%;border-radius:9px;transition:width .25s;" +
      "background:linear-gradient(90deg,#00e5ff,#ff00aa,#ffd700)");
    barWrap.appendChild(bar);
    var status = el("div", "display:none;margin-top:6px;font-size:13px;color:#bffcff", "");
    card.appendChild(barWrap); card.appendChild(status);

    var btnCss = "flex:1;padding:14px 8px;border-radius:14px;border:0;cursor:pointer;" +
      "font-size:16px;font-weight:900;letter-spacing:.03em";
    var row = el("div", "display:flex;gap:10px;margin-top:18px");
    var later = el("button", btnCss + ";background:rgba(255,255,255,.14);color:#fff", "DEPOIS");
    var now = el("button", btnCss +
      ";background:linear-gradient(90deg,#ffd700,#ff8a00);color:#241100;" +
      "box-shadow:0 0 18px rgba(255,170,0,.65)", "ATUALIZAR AGORA");
    row.appendChild(later); row.appendChild(now);
    card.appendChild(row);
    card.appendChild(el("div", "margin-top:10px;font-size:11px;color:#9d94c9",
      "Teu progresso fica salvo. Atualiza dentro do jogo e reinicia sozinho."));
    back.appendChild(card);
    document.body.appendChild(back);

    later.onclick = function () {
      try {
        localStorage.setItem("dbz-update-snooze",
          JSON.stringify({ code: v.versionCode, until: Date.now() + 6 * 3600 * 1000 }));
      } catch (e) {}
      back.remove(); showing = false;
    };

    window.__updateProgress = function (pct, msg) {
      barWrap.style.display = "block"; status.style.display = "block";
      if (pct >= 0) bar.style.width = Math.min(100, pct) + "%";
      status.textContent = msg || ("Baixando atualização… " + pct + "%");
      if (pct >= 100 && window.__hotUpdate) { status.textContent = "Atualizado! Reiniciando o jogo… 🚀"; setTimeout(function(){ location.reload(); }, 900); }
      else if (pct >= 100) status.textContent = "Download pronto! Confirma a instalação 👇";
      if (pct < 0) { // erro
        downloading = false; now.disabled = false; now.textContent = "TENTAR DE NOVO";
        status.textContent = msg || "Falhou o download. Confere a internet e tenta de novo.";
      }
    };

    now.onclick = function () {
      if (downloading) return;
      var apkUrl = v.apkUrl || (API + "/atualizacao.apk");
      if (apkUrl.charAt(0) === "/") apkUrl = API + apkUrl;
      if (window.AndroidUpdate && AndroidUpdate.downloadHotUpdate && v.hot !== false) {
        // Atualização leve (v4.6): baixa só os arquivos do jogo (~2MB),
        // sem APK de 35MB que o GitHub não aceita subir pelo celular.
        downloading = true; window.__hotUpdate = true; now.disabled = true; now.textContent = "BAIXANDO…";
        window.__updateProgress(0, "Baixando atualização… 0%");
        try { AndroidUpdate.downloadHotUpdate(API, v.versionCode); }
        catch (e) { window.__updateProgress(-1, "Não consegui baixar a atualização. Tenta de novo."); }
      } else if (window.AndroidUpdate && AndroidUpdate.downloadAndInstall) {
        downloading = true; now.disabled = true; now.textContent = "BAIXANDO…";
        window.__updateProgress(0, "Baixando atualização… 0%");
        try { AndroidUpdate.downloadAndInstall(apkUrl); }
        catch (e) { window.__updateProgress(-1, "Não consegui baixar aqui. Abre o link no navegador."); window.open(apkUrl, "_blank"); }
      } else {
        // iPhone/navegador: cliente novo já está no servidor, só recarregar limpo
        now.textContent = "ATUALIZANDO…";
        var done = function () { location.reload(); };
        try {
          if (window.caches) caches.keys().then(function (ks) {
            return Promise.all(ks.map(function (k) { return caches.delete(k); }));
          }).then(done, done); else done();
        } catch (e) { done(); }
      }
    };
  }

  window.__checkGameUpdate = check;
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", function () { setTimeout(check, 1200); });
  else setTimeout(check, 1200);
  setInterval(check, 15 * 60 * 1000);
})();
