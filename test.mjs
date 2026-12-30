// Teste de ponta a ponta do servidor próprio: sobe o server.mjs numa
// porta livre com banco temporário e joga o fluxo inteiro com 2 jogadores.
// Uso: node test.mjs   (ou npm test)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 3100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = mkdtempSync(join(tmpdir(), "dbl-servidor-"));
const server = spawn(process.execPath, [join(here, "server.mjs")], {
  env: { ...process.env, PORT: String(PORT), DATA_FILE: join(tmp, "data.json") },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

let passed = 0;
function check(label, cond, extra = "") {
  if (!cond) throw new Error(`FALHOU: ${label} ${extra}`);
  passed++;
  console.log(`  ✓ ${label}`);
}
async function act(action, args) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${action}: ${body?.error?.message || res.status}`);
  return body.result;
}
async function actFails(action, args) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  return !res.ok;
}
const deck = ["goku-ssj", "vegeta-ssj", "piccolo", "kuririn", "gohan-ssj2", "trunks-futuro", "freeza-dourado", "cell-perfeito"];

try {
  // espera subir
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const health = await (await fetch(`${BASE}/health`)).json();
  check("GET /health responde ok", health.ok === true);

  const cors = await fetch(`${BASE}/actions`, { method: "OPTIONS" });
  check("CORS liberado (OPTIONS)", cors.headers.get("access-control-allow-origin") === "*");

  // registrar 2 jogadores
  const a = await act("registerPlayer", { token: "token-aparelho-cesar-1", nickname: "og7hug", avatarId: "goku" });
  const b = await act("registerPlayer", { token: "token-aparelho-amigo-2", nickname: "amigox1", avatarId: "vegeta" });
  check("jogador A registrado com ID XXXX-XXXX", /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(a.me.playerId), a.me.playerId);
  check("jogador B registrado com ID XXXX-XXXX", /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(b.me.playerId), b.me.playerId);
  const dup = await act("registerPlayer", { token: "token-aparelho-terceiro-3", nickname: "og7hug", avatarId: "goku" });
  check("apelido repetido sem escolha explícita ganha sufixo", dup.me.nickname !== "og7hug", dup.me.nickname);
  check("nick explícito já usado é recusado (TH só de um)", await actFails("registerPlayer", { token: "token-aparelho-quarto-4", nickname: "og7hug", explicitNickname: true }));
  check("presença verde online ao registrar", a.me.presence === "online" && a.me.online === true);

  // buscar por apelido e por ID
  const byNick = await act("searchPlayers", { token: "token-aparelho-cesar-1", query: "amigox1" });
  check("busca por apelido acha o amigo", byNick.results.some((p) => p.playerId === b.me.playerId));
  const byId = await act("searchPlayers", { token: "token-aparelho-cesar-1", query: b.me.playerId.toLowerCase().replace("-", " ") });
  check("busca por ID (minúsculas/espaço) acha o amigo", byId.results.some((p) => p.playerId === b.me.playerId));

  // solicitação de amizade: enviar, ver perfil, recusar, reenviar, aceitar
  await act("addFriend", { token: "token-aparelho-cesar-1", targetId: b.me.playerId });
  let bFriends = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("solicitação aparece pra quem recebeu", bFriends.incoming.some((p) => p.playerId === a.me.playerId));
  const profile = await act("getProfile", { token: "token-aparelho-amigo-2", targetId: a.me.playerId });
  check("ver perfil mostra relação incoming + presença", profile.profile.relation === "incoming" && profile.profile.online === true);
  await act("respondFriend", { token: "token-aparelho-amigo-2", fromId: a.me.playerId, accept: false });
  bFriends = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("recusar limpa a solicitação", bFriends.incoming.length === 0 && bFriends.friends.length === 0);
  await act("addFriend", { token: "token-aparelho-cesar-1", targetId: b.me.playerId });
  await act("respondFriend", { token: "token-aparelho-amigo-2", fromId: a.me.playerId, accept: true });
  bFriends = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("aceitar vira amizade dos dois lados", bFriends.friends.some((p) => p.playerId === a.me.playerId));

  // sala: criar escolhendo mapa, aparecer pro amigo, desafio, entrar
  const created = await act("createRoom", { token: "token-aparelho-cesar-1", name: "og7hug", deck, arena: 26, kiMax: 17 });
  check("sala criada com código de 6 letras e mapa escolhido", /^[A-Z0-9]{6}$/.test(created.room.code) && created.room.arena === 26, created.room.code);
  const open = await act("listOpenRooms", { token: "token-aparelho-amigo-2" });
  check("sala aparece em 'salas dos amigos esperando rival'", open.rooms.some((r) => r.code === created.room.code));
  const stranger = await act("listOpenRooms", { token: "token-aparelho-terceiro-3" });
  check("quem não é amigo aceito não vê a sala", stranger.rooms.length === 0);
  await act("challengeFriend", { token: "token-aparelho-cesar-1", friendId: b.me.playerId, roomCode: created.room.code });
  bFriends = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("convite de desafio X1 chega pro amigo", bFriends.invites.some((i) => i.roomCode === created.room.code));
  const joined = await act("joinRoom", { token: "token-aparelho-amigo-2", code: `entra na minha sala ${created.room.code.toLowerCase()} bora`, name: "amigox1", deck, kiMax: 20 });
  check("entrar colando a mensagem do WhatsApp funciona", joined.role === "guest" && joined.room.guestName === "amigox1");
  check("sem contagem regressiva: só começa com os dois prontos", joined.room.readyDeadline === null);
  check("KiMax dos dois guardado na sala (17 e 20)", joined.room.hostKiMax === 17 && joined.room.guestKiMax === 20);
  check("startMatch recusado antes dos dois prontos", await actFails("startMatch", { token: "token-aparelho-cesar-1", code: created.room.code }));

  // trocar mapa na sala, pronto dos dois, iniciar, jogadas, revanche
  const arena = await act("setArena", { token: "token-aparelho-cesar-1", code: created.room.code, arena: 7 });
  check("anfitrião troca o mapa dentro da sala", arena.room.arena === 7);
  await act("setReady", { token: "token-aparelho-cesar-1", code: created.room.code, deck });
  const ready = await act("setReady", { token: "token-aparelho-amigo-2", code: created.room.code, deck });
  check("os dois deram OK no deck", ready.bothReady === true);
  const started = await act("startMatch", { token: "token-aparelho-cesar-1", code: created.room.code });
  check("partida iniciada com semente e matchId", started.room.status === "playing" && started.room.matchId === 1 && started.room.seed > 0);
  const move = await act("sendMove", { token: "token-aparelho-cesar-1", code: created.room.code, matchId: 1, type: "deploy", cardId: "goku-ssj", x: 180, y: 420, tick: 30, clientId: "jogada-1" });
  const retry = await act("sendMove", { token: "token-aparelho-cesar-1", code: created.room.code, matchId: 1, type: "deploy", cardId: "goku-ssj", x: 180, y: 420, tick: 30, clientId: "jogada-1" });
  check("jogada registrada e retry não duplica", move.move.id === retry.move.id && retry.deduplicated === true);
  const seen = await act("getRoom", { token: "token-aparelho-amigo-2", code: created.room.code, sinceMoveId: 0, matchId: -1 });
  check("rival recebe a jogada (replay de reconexão)", seen.moves.length === 1 && seen.moves[0].cardId === "goku-ssj");
  await act("sendMove", { token: "token-aparelho-amigo-2", code: created.room.code, matchId: 1, type: "surrender", tick: 90, clientId: "jogada-2" });
  await act("requestRematch", { token: "token-aparelho-cesar-1", code: created.room.code });
  const rematch = await act("requestRematch", { token: "token-aparelho-amigo-2", code: created.room.code });
  check("revanche dos dois abre a partida 2", rematch.room.status === "playing" && rematch.room.matchId === 2);
  await act("leaveRoom", { token: "token-aparelho-amigo-2", code: created.room.code });
  check("sair da sala funciona", true);

  // link de convite: amizade automática
  await act("linkFriend", { token: "token-aparelho-terceiro-3", inviterId: a.me.playerId });
  const aFriends = await act("getFriends", { token: "token-aparelho-cesar-1" });
  check("entrar pelo link já vira amigo aceito", aFriends.friends.some((p) => p.playerId === dup.me.playerId));

  // presença em partida / offline e doar cartas
  await act("getFriends", { token: "token-aparelho-cesar-1", inMatch: true });
  let pres = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("luz laranja: amigo em partida", pres.friends.find(p=>p.playerId===a.me.playerId)?.presence === "inMatch");
  await act("setPresence", { token: "token-aparelho-cesar-1", state: "offline" });
  pres = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("luz vermelha: amigo offline na hora", pres.friends.find(p=>p.playerId===a.me.playerId)?.presence === "offline");
  await act("setPresence", { token: "token-aparelho-cesar-1", state: "online" });
  const don = await act("donateCards", { token: "token-aparelho-cesar-1", friendId: b.me.playerId, cardId: "gohan-kid", amount: 5 });
  check("doar cartas registra e soma donatedTotal", don.donatedTotal === 5);
  let bDon = await act("getFriends", { token: "token-aparelho-amigo-2" });
  check("amigo recebe doação pendente", bDon.donations?.some(d=>d.cardId==="gohan-kid" && d.amount===5));
  const claimed = await act("claimDonations", { token: "token-aparelho-amigo-2", ids: bDon.donations.map(d=>d.id) });
  check("claim limpa sem duplicar", claimed.donations.length === 0);
  check("ação desconhecida é recusada", await actFails("naoExiste", {}));
  check("token sem registro é recusado", await actFails("getFriends", { token: "token-que-nao-existe-9" }));

  console.log(`\n✅ ${passed} verificações passaram — servidor próprio funcionando de ponta a ponta.`);
} catch (e) {
  console.error("\n❌", e.message);
  console.error(serverLog);
  process.exitCode = 1;
} finally {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
