// Configuração do cliente — endereço do servidor online próprio.
//
// O jogo abre e joga OFFLINE sem Muse (cliente embutido no APK). O
// online (sala por código de 6 letras, amigos por ID/apelido, X1) fala
// com o servidor próprio do Cesar, já no ar no Render:
//
//   https://dragon-ball-legends-servidor.onrender.com
//
// Pra trocar de servidor um dia: cole a URL pública HTTPS nova abaixo
// (e, no projeto Android editável, o mesmo valor em API_BASE_URL no
// config.properties, com LOAD_MODE=local). Não precisa recompilar o
// main.js: este arquivo é lido na abertura.
//
// NUNCA coloque senha/token/chave aqui: tudo neste arquivo vai dentro do
// APK e qualquer pessoa pode ler.
window.DBZ_SERVER_URL = "https://dragon-ball-legends-servidor.onrender.com";
window.GAME_CONFIG = window.GAME_CONFIG || {
  apiBaseUrl: "https://dragon-ball-legends-servidor.onrender.com",
  loadMode: "local",
};
