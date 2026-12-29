// Servidor online standalone do Dragon Ball Legends.
//
// Node puro, zero dependências: `node server.mjs` (porta $PORT ou 3000).
// Implementa as mesmas ações do servidor original (salas 1×1 por código de
// 6 letras, amigos por ID/apelido, convites de desafio) com a mesma lógica
// e mensagens. A partida é lockstep: os dois aparelhos simulam a mesma
// batalha com a mesma semente; aqui só guardamos sala + jogadas.
//
// Persistência simples em data.json ao lado deste arquivo (escrita via
// arquivo temporário + rename). Quando crescer, troque por SQLite/Postgres
// mantendo as ações iguais. Também serve o cliente da raiz do projeto
// (index.html/main.js/game.css/config.js), pra hospedar tudo num serviço só.
//
// Endpoints:
//   GET  /          cliente do jogo (index.html da raiz)
//   POST /actions   {action, args} -> {result} | {error:{message}}

import { createServer } from "node:http";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(here, "data.json");
const DIST_DIR = join(here, "..");
const STATIC_ALLOW = new Set(["index.html", "main.js", "game.css", "config.js", "cyber.js", "cyber.css"]);
const PORT = Number(process.env.PORT || 3000);

// ---------- estado ----------
let db = { rooms: {}, moves: [], players: {}, friendships: [], invites: [], nextMoveId: 1, nextLinkId: 1, nextInviteId: 1 };
try {
  if (existsSync(DATA_FILE)) db = { ...db, ...JSON.parse(readFileSync(DATA_FILE, "utf8")) };
} catch (e) {
  console.error("data.json ilegível, começando vazio:", e.message);
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      writeFileSync(DATA_FILE + ".tmp", JSON.stringify(db));
      renameSync(DATA_FILE + ".tmp", DATA_FILE);
    } catch (e) {
      console.error("Falha ao salvar data.json:", e.message);
    }
  }, 150);
}

// ---------- helpers ----------
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomCode(len) {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}
function fail(message) {
  const e = new Error(message);
  e.expose = true;
  throw e;
}
function str(v, min, max, label) {
  if (typeof v !== "string" || v.trim().length < min || v.trim().length > max) fail(label);
  return v.trim();
}
function token(v) {
  return str(v, 8, 64, "Token do aparelho inválido. Reabre o jogo e tenta de novo.");
}
function deck(v) {
  if (!Array.isArray(v) || v.length !== 8 || v.some((c) => typeof c !== "string" || !c || c.length > 40)) {
    fail("Deck inválido: monta teu deck de 8 cartas antes.");
  }
  return v.slice();
}
function champs(v) {
  if (!Array.isArray(v) || v.length > 8) return [];
  return v.filter((c) => typeof c === "string" && c && c.length <= 40);
}
function roomCode(v) {
  const c = String(v || "").trim().toUpperCase();
  if (c.length !== 6) fail("Código da sala inválido. Confere as 6 letras e tenta de novo.");
  return c;
}
function publicRoom(r) {
  return {
    code: r.code, hostName: r.hostName, guestName: r.guestName,
    hostDeck: r.hostDeck, guestDeck: r.guestDeck,
    hostChamps: r.hostChamps, guestChamps: r.guestChamps,
    status: r.status, seed: r.seed, arena: r.arena, matchId: r.matchId,
    startAt: r.startAt, hostRematch: !!r.hostRematch, guestRematch: !!r.guestRematch,
  };
}
function loadRoom(code) {
  const r = db.rooms[code];
  if (!r) fail("Sala não encontrada. Confere o código e tenta de novo.");
  return r;
}
function roleOf(room, tok) {
  if (room.hostToken === tok) return "host";
  if (room.guestToken && room.guestToken === tok) return "guest";
  fail("Você não está nesta sala.");
}
function beginMatch(room) {
  const now = Date.now();
  room.status = "playing";
  room.seed = Math.floor(Math.random() * 2_000_000_000) + 1;
  room.matchId += 1;
  room.startAt = now + 3500;
  room.hostRematch = 0;
  room.guestRematch = 0;
  room.updatedAt = now;
  db.moves = db.moves.filter((m) => m.code !== room.code);
  save();
  return room;
}

// ---------- jogadores / amigos ----------
function normNickname(name) {
  return String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
function normPlayerId(raw) {
  const clean = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}
function publicPlayer(p) {
  return { playerId: p.playerId, nickname: p.nickname, avatarId: p.avatarId };
}
function playerByToken(tok) {
  const me = Object.values(db.players).find((p) => p.token === tok);
  if (!me) fail("Seu jogador ainda não foi registrado. Abre a aba ONLINE de novo.");
  return me;
}
function linkBetween(a, b) {
  return db.friendships.find(
    (l) => (l.requesterId === a && l.addresseeId === b) || (l.requesterId === b && l.addresseeId === a),
  ) || null;
}
function friendsPayload(me) {
  const friends = [], incoming = [], outgoing = [];
  for (const link of db.friendships) {
    if (link.requesterId !== me.playerId && link.addresseeId !== me.playerId) continue;
    const otherId = link.requesterId === me.playerId ? link.addresseeId : link.requesterId;
    const other = db.players[otherId];
    if (!other) continue;
    if (link.status === "accepted") friends.push(publicPlayer(other));
    else if (link.addresseeId === me.playerId) incoming.push(publicPlayer(other));
    else outgoing.push(publicPlayer(other));
  }
  const invites = [];
  for (const inv of db.invites.filter((i) => i.toId === me.playerId && i.status === "pending").slice(-20).reverse()) {
    if (Date.now() - inv.createdAt > 2 * 60 * 60 * 1000) continue;
    const from = db.players[inv.fromId];
    if (from) invites.push({ id: inv.id, from: publicPlayer(from), roomCode: inv.roomCode, createdAt: inv.createdAt });
  }
  const byName = (a, b) => a.nickname.localeCompare(b.nickname);
  return { me: publicPlayer(me), friends: friends.sort(byName), incoming: incoming.sort(byName), outgoing: outgoing.sort(byName), invites };
}

// ---------- ações ----------
const actions = {
  createRoom(args) {
    const tok = token(args.token);
    const name = str(args.name, 1, 24, "Escreve teu nome de guerreiro.");
    const myDeck = deck(args.deck);
    const now = Date.now();
    // Limpeza oportunista de salas velhas (mais de 2 dias sem uso).
    for (const r of Object.values(db.rooms)) {
      if (r.updatedAt < now - 2 * 24 * 60 * 60 * 1000) {
        delete db.rooms[r.code];
        db.moves = db.moves.filter((m) => m.code !== r.code);
      }
    }
    let code = randomCode(6);
    for (let i = 0; i < 8 && db.rooms[code]; i++) code = randomCode(6);
    const room = {
      code, hostToken: tok, guestToken: null, hostName: name, guestName: null,
      hostDeck: myDeck, guestDeck: null,
      hostChamps: champs(args.champs), guestChamps: [],
      status: "lobby", seed: 1,
      arena: Number.isInteger(args.arena) ? Math.min(59, Math.max(0, args.arena)) : 0,
      matchId: 0, startAt: null, hostRematch: 0, guestRematch: 0,
      createdAt: now, updatedAt: now,
    };
    db.rooms[code] = room;
    save();
    return { room: publicRoom(room), role: "host" };
  },

  joinRoom(args) {
    const code = roomCode(args.code);
    const tok = token(args.token);
    const room = loadRoom(code);
    if (room.hostToken === tok) return { room: publicRoom(room), role: "host" };
    if (room.status === "closed") fail("Essa sala já foi encerrada. Pede um código novo.");
    if (room.guestToken && room.guestToken !== tok) fail("Essa sala já está cheia (1 × 1). Pede pro amigo criar outra.");
    room.guestToken = tok;
    room.guestName = str(args.name, 1, 24, "Escreve teu nome de guerreiro.");
    room.guestDeck = deck(args.deck);
    room.guestChamps = champs(args.champs);
    if (room.status !== "playing") room.status = "lobby";
    room.updatedAt = Date.now();
    save();
    return { room: publicRoom(room), role: "guest" };
  },

  getRoom(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    const since = Number(args.sinceMoveId) || 0;
    const fullReplay = Number(args.matchId) !== room.matchId || since === 0;
    const moves = db.moves
      .filter((m) => m.code === room.code && m.matchId === room.matchId && (fullReplay || m.id > since))
      .sort((a, b) => a.id - b.id)
      .slice(0, 600)
      .map((m) => ({ id: m.id, matchId: m.matchId, player: m.player, tick: m.tick, type: m.type, cardId: m.cardId, x: m.x, y: m.y, clientId: m.clientId }));
    return { room: publicRoom(room), role, moves, serverNow: Date.now() };
  },

  startMatch(args) {
    const room = loadRoom(roomCode(args.code));
    if (roleOf(room, token(args.token)) !== "host") fail("Só quem criou a sala pode iniciar a batalha.");
    if (!room.guestToken) fail("Espera seu amigo entrar na sala primeiro.");
    if (room.status === "playing") return { room: publicRoom(room) };
    return { room: publicRoom(beginMatch(room)) };
  },

  sendMove(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (room.status !== "playing" || room.matchId !== Number(args.matchId)) fail("A partida não está rolando agora.");
    if (!["deploy", "champ", "surrender"].includes(args.type)) fail("Jogada inválida.");
    const move = {
      id: db.nextMoveId++, code: room.code, matchId: room.matchId, player: role,
      tick: Math.min(30 * 60 * 10, Math.max(0, Math.floor(Number(args.tick) || 0))),
      type: args.type, cardId: String(args.cardId || "").slice(0, 40),
      x: Math.min(410, Math.max(-50, Number(args.x) || 0)),
      y: Math.min(610, Math.max(-50, Number(args.y) || 0)),
      clientId: String(args.clientId || "").slice(0, 24), createdAt: Date.now(),
    };
    db.moves.push(move);
    if (args.type === "surrender") {
      room.status = "finished";
      room.updatedAt = Date.now();
    }
    save();
    const { code, createdAt, ...pub } = move;
    return { move: pub };
  },

  updateDeck(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (room.status !== "lobby") fail("O deck só muda antes da batalha começar.");
    if (role === "host") { room.hostDeck = deck(args.deck); room.hostChamps = champs(args.champs); }
    else { room.guestDeck = deck(args.deck); room.guestChamps = champs(args.champs); }
    room.updatedAt = Date.now();
    save();
    return { room: publicRoom(room) };
  },

  requestRematch(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (role === "host") room.hostRematch = 1; else room.guestRematch = 1;
    if (room.hostRematch && room.guestRematch && room.guestToken) {
      return { room: publicRoom(beginMatch(room)) };
    }
    room.updatedAt = Date.now();
    save();
    return { room: publicRoom(room) };
  },

  setArena(args) {
    const room = loadRoom(roomCode(args.code));
    if (roleOf(room, token(args.token)) !== "host") fail("Só quem criou a sala escolhe a arena.");
    if (room.status !== "lobby") fail("A arena só muda antes da batalha começar.");
    room.arena = Math.min(59, Math.max(0, Math.floor(Number(args.arena) || 0)));
    room.updatedAt = Date.now();
    save();
    return { room: publicRoom(room) };
  },

  leaveRoom(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (role === "host") {
      room.status = "closed";
    } else {
      room.guestToken = null; room.guestName = null; room.guestDeck = null;
      room.guestChamps = []; room.guestRematch = 0;
      room.status = room.status === "playing" ? "finished" : "lobby";
    }
    room.updatedAt = Date.now();
    save();
    return { ok: true };
  },

  registerPlayer(args) {
    const tok = token(args.token);
    const now = Date.now();
    const wanted = String(args.nickname || "").trim().slice(0, 24);
    const avatarId = String(args.avatarId || "goku").trim().slice(0, 40) || "goku";
    let me = Object.values(db.players).find((p) => p.token === tok);
    const nicknameTaken = (nick, exceptId) =>
      Object.values(db.players).some((p) => p.nicknameNorm === normNickname(nick) && p.playerId !== exceptId);
    if (!me) {
      let playerId = `${randomCode(4)}-${randomCode(4)}`;
      for (let i = 0; i < 10 && db.players[playerId]; i++) playerId = `${randomCode(4)}-${randomCode(4)}`;
      const nickname = wanted || `Guerreiro ${playerId.slice(0, 4)}`;
      if (nicknameTaken(nickname, null)) {
        fail(`O apelido "${nickname}" já é de outro jogador. Escolhe outro apelido pra te acharem por ele.`);
      }
      me = { playerId, token: tok, nickname, nicknameNorm: normNickname(nickname), avatarId, createdAt: now, updatedAt: now, lastSeenAt: now };
      db.players[playerId] = me;
    } else {
      me.lastSeenAt = now;
      me.avatarId = avatarId;
      if (wanted && normNickname(wanted) !== me.nicknameNorm) {
        if (nicknameTaken(wanted, me.playerId)) {
          fail(`O apelido "${wanted}" já é de outro jogador. Escolhe outro apelido pra te acharem por ele.`);
        }
        me.nickname = wanted;
        me.nicknameNorm = normNickname(wanted);
        me.updatedAt = now;
      }
    }
    save();
    return friendsPayload(me);
  },

  getFriends(args) {
    const me = playerByToken(token(args.token));
    me.lastSeenAt = Date.now();
    save();
    return friendsPayload(me);
  },

  searchPlayers(args) {
    const me = playerByToken(token(args.token));
    const query = str(args.query, 2, 32, "Digita o ID ou o apelido pra buscar.");
    const byId = normPlayerId(query);
    const byNick = normNickname(query);
    const results = Object.values(db.players)
      .filter((p) => p.playerId !== me.playerId &&
        (p.playerId === byId || p.nicknameNorm === byNick || p.nicknameNorm.includes(byNick)))
      .slice(0, 10)
      .map((p) => {
        const link = linkBetween(me.playerId, p.playerId);
        const relation = !link ? "none"
          : link.status === "accepted" ? "friend"
          : link.addresseeId === me.playerId ? "incoming" : "outgoing";
        return { ...publicPlayer(p), relation };
      });
    results.sort((a, b) => (a.playerId === byId ? -1 : b.playerId === byId ? 1 : a.nickname.localeCompare(b.nickname)));
    return { results };
  },

  addFriend(args) {
    const me = playerByToken(token(args.token));
    const targetId = normPlayerId(args.targetId);
    if (targetId === me.playerId) fail("Esse é o teu próprio ID, dev 😅");
    const target = db.players[targetId];
    if (!target) fail("Jogador não encontrado. Confere o ID ou o apelido.");
    const now = Date.now();
    const link = linkBetween(me.playerId, target.playerId);
    if (link) {
      if (link.status !== "accepted" && link.addresseeId === me.playerId) {
        link.status = "accepted";
        link.updatedAt = now;
      }
    } else {
      db.friendships.push({ id: db.nextLinkId++, requesterId: me.playerId, addresseeId: target.playerId, status: "pending", createdAt: now, updatedAt: now });
    }
    save();
    return friendsPayload(me);
  },

  respondFriend(args) {
    const me = playerByToken(token(args.token));
    const link = linkBetween(me.playerId, normPlayerId(args.fromId));
    if (!link || link.addresseeId !== me.playerId || link.status !== "pending") fail("Esse pedido não está mais pendente.");
    if (args.accept) {
      link.status = "accepted";
      link.updatedAt = Date.now();
    } else {
      db.friendships = db.friendships.filter((l) => l.id !== link.id);
    }
    save();
    return friendsPayload(me);
  },

  removeFriend(args) {
    const me = playerByToken(token(args.token));
    const link = linkBetween(me.playerId, normPlayerId(args.friendId));
    if (link) db.friendships = db.friendships.filter((l) => l.id !== link.id);
    save();
    return friendsPayload(me);
  },

  challengeFriend(args) {
    const me = playerByToken(token(args.token));
    const friendId = normPlayerId(args.friendId);
    const link = linkBetween(me.playerId, friendId);
    if (!link || link.status !== "accepted") fail("Só dá pra desafiar quem já é teu amigo aceito.");
    db.invites.push({ id: db.nextInviteId++, fromId: me.playerId, toId: friendId, roomCode: roomCode(args.roomCode), status: "pending", createdAt: Date.now() });
    save();
    return { ok: true };
  },

  dismissInvite(args) {
    const me = playerByToken(token(args.token));
    const inv = db.invites.find((i) => i.id === Number(args.inviteId) && i.toId === me.playerId);
    if (inv) inv.status = "dismissed";
    save();
    return friendsPayload(me);
  },
};

// ---------- HTTP ----------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(body);
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method === "POST" && url.pathname === "/actions") {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      try {
        const { action, args } = JSON.parse(raw || "{}");
        const fn = actions[action];
        if (!fn) return sendJson(res, 404, { error: { message: `Ação desconhecida: ${action}` } });
        return sendJson(res, 200, { result: fn(args || {}) });
      } catch (e) {
        const message = e && e.expose ? e.message : "Erro no servidor online. Tenta de novo.";
        if (!e.expose) console.error(e);
        return sendJson(res, 400, { error: { message } });
      }
    });
    return;
  }
  if (req.method === "GET") {
    // Serve o cliente compilado, se existir (hospedagem num serviço só).
    const rel = url.pathname === "/" ? "index.html" : normalize(url.pathname).replace(/^\/+/, "");
    const file = join(DIST_DIR, rel);
    if (STATIC_ALLOW.has(rel) && existsSync(file) && MIME[extname(file)]) {
      res.writeHead(200, { "content-type": MIME[extname(file)], "access-control-allow-origin": "*" });
      return res.end(readFileSync(file));
    }
    return sendJson(res, 200, { ok: true, jogo: "Dragon Ball Legends", servidor: "online" });
  }
  return sendJson(res, 405, { error: { message: "Método não suportado." } });
});

server.listen(PORT, () => {
  console.log(`⚔ Dragon Ball Legends — servidor online na porta ${PORT}`);
  console.log(`   POST /actions · cliente na raiz do projeto (index.html)`);
});
