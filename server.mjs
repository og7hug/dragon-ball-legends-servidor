// Servidor próprio do Dragon Ball Legends (jogo do Cesar).
//
// Node puro, ZERO dependências: `node server.mjs` (porta $PORT ou 3000).
// É o servidor online independente para o APK apontar via API_BASE_URL:
// salas 1×1 por código de 6 letras, amigos por ID/apelido, solicitação de
// amizade (aceitar/recusar/ver perfil), desafio X1, salas de amigos
// esperando rival, convite por link com amizade automática, escolha de
// mapa na sala, pronto/deck com prazo de 1 minuto, partida lockstep
// (os dois aparelhos simulam a mesma batalha com a mesma semente; aqui
// só guardamos sala + jogadas), revanche e retorno à sala.
//
// Persistência simples em data.json ao lado deste arquivo (escrita via
// arquivo temporário + rename, para não corromper). Quando crescer,
// troque por SQLite/Postgres mantendo as ações iguais.
//
// Endpoints:
//   GET  /health    saúde do servidor
//   GET  /version   versão mais nova do jogo (pop-up de atualização no APK)
//   GET  /          saúde (+ cliente compilado em ./public, se existir)
//   POST /actions   {action, args} -> {result} | {error:{message}}
//
// CORS aberto para o APK/WebView e para o navegador chamarem de qualquer
// origem. Não há senha/chave: a identidade é o token do aparelho, igual
// ao servidor original do jogo. Nunca coloque segredo no cliente/APK.

import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = process.env.DATA_FILE || join(here, "data.json");
const PUBLIC_DIR = join(here, "public");
const PORT = Number(process.env.PORT || 3000);
const READY_WINDOW_MS = 60 * 1000; // 1 minuto pra escolher o deck e dar OK

// ---------- estado ----------
let db = { rooms: {}, moves: [], players: {}, friendships: [], invites: [], donations: [], nextMoveId: 1, nextLinkId: 1, nextInviteId: 1, nextDonationId: 1 };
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
function kiMax(v) { const n = Math.floor(Number(v) || 13); return Math.min(20, Math.max(13, n)); }
function roomCode(v) {
  // Aceita o código puro, com espaços/minúsculas, ou a mensagem inteira
  // colada do WhatsApp (procura um código de 6 letras/números dentro dela).
  const raw = String(v || "").trim().toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(raw)) return raw;
  const found = raw.match(/\b[A-Z0-9]{6}\b/);
  if (found) return found[0];
  fail("Código da sala inválido. Confere as 6 letras e tenta de novo.");
}
function publicRoom(r) {
  return {
    code: r.code, hostName: r.hostName, guestName: r.guestName,
    hostDeck: r.hostDeck, guestDeck: r.guestDeck,
    hostChamps: r.hostChamps, guestChamps: r.guestChamps,
    status: r.status, seed: r.seed, arena: r.arena, matchId: r.matchId,
    startAt: r.startAt, hostRematch: !!r.hostRematch, guestRematch: !!r.guestRematch,
    hostReady: !!r.hostReady, guestReady: !!r.guestReady,
    readyDeadline: r.readyDeadline || null, deckDeadline: r.readyDeadline || null,
    hostPlayerId: r.hostPlayerId || null, guestPlayerId: r.guestPlayerId || null,
    hostKiMax: kiMax(r.hostKiMax), guestKiMax: kiMax(r.guestKiMax),
    createdAt: r.createdAt,
  };
}
function loadRoom(code) {
  const r = db.rooms[code];
  if (!r) fail("Sala não encontrada. Confere o código e tenta de novo. Lembra: os dois precisam estar no mesmo servidor/link.");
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
  room.hostReady = 0;
  room.guestReady = 0;
  room.readyDeadline = null;
  room.updatedAt = now;
  db.moves = db.moves.filter((m) => m.code !== room.code);
  save();
  return room;
}
function cleanupOldRooms(now) {
  db.invites = (db.invites || []).filter((i) => now - i.createdAt < 2 * 60 * 60 * 1000);
  db.donations = (db.donations || []).filter((d) => !d.claimed || now - d.createdAt < 30 * 24 * 60 * 60 * 1000);
  for (const r of Object.values(db.rooms)) {
    if (r.updatedAt < now - 2 * 24 * 60 * 60 * 1000) {
      delete db.rooms[r.code];
      db.moves = db.moves.filter((m) => m.code !== r.code);
    }
  }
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
  const fresh = Date.now() - (p.lastSeenAt || 0) < 30 * 1000;
  const presence = !fresh || p.presenceState === "offline" ? "offline" : (p.inMatch ? "inMatch" : "online");
  return {
    playerId: p.playerId, nickname: p.nickname, avatarId: p.avatarId,
    createdAt: p.createdAt, lastSeenAt: p.lastSeenAt,
    online: presence !== "offline", inMatch: presence === "inMatch", presence,
  };
}
function touchPresence(me, args={}) {
  me.lastSeenAt = Date.now();
  me.presenceState = "online";
  if (typeof args.inMatch === "boolean") me.inMatch = args.inMatch;
}
function playerByToken(tok) {
  const me = Object.values(db.players).find((p) => p.token === tok);
  if (!me) fail("Seu jogador ainda não foi registrado. Abre a aba ONLINE de novo.");
  return me;
}
function playerIdByToken(tok) {
  const p = Object.values(db.players).find((x) => x.token === tok);
  return p ? p.playerId : null;
}
function linkBetween(a, b) {
  return db.friendships.find(
    (l) => (l.requesterId === a && l.addresseeId === b) || (l.requesterId === b && l.addresseeId === a),
  ) || null;
}
function relationOf(me, otherId) {
  const link = linkBetween(me.playerId, otherId);
  if (!link) return "none";
  if (link.status === "accepted") return "friend";
  return link.addresseeId === me.playerId ? "incoming" : "outgoing";
}
function friendsPayload(me) {
  const friends = [], incoming = [], outgoing = [];
  for (const link of db.friendships) {
    if (link.requesterId !== me.playerId && link.addresseeId !== me.playerId) continue;
    const otherId = link.requesterId === me.playerId ? link.addresseeId : link.requesterId;
    const other = db.players[otherId];
    if (!other) continue;
    const entry = { ...publicPlayer(other), relation: relationOf(me, otherId), since: link.createdAt };
    if (link.status === "accepted") friends.push(entry);
    else if (link.addresseeId === me.playerId) incoming.push(entry);
    else outgoing.push(entry);
  }
  const invites = [];
  for (const inv of db.invites.filter((i) => i.toId === me.playerId && i.status === "pending").slice(-20).reverse()) {
    if (Date.now() - inv.createdAt > 2 * 60 * 60 * 1000) continue;
    const from = db.players[inv.fromId];
    if (from) invites.push({ id: inv.id, from: publicPlayer(from), roomCode: inv.roomCode, createdAt: inv.createdAt });
  }
  const byName = (a, b) => a.nickname.localeCompare(b.nickname);
  const donations = (db.donations||[]).filter(d=>d.toId===me.playerId && !d.claimed).map(d=>({id:d.id,fromId:d.fromId,from:db.players[d.fromId]?publicPlayer(db.players[d.fromId]):null,cardId:d.cardId,amount:d.amount,createdAt:d.createdAt}));
  const donatedTotal = (db.donations||[]).filter(d=>d.fromId===me.playerId).reduce((a,d)=>a+d.amount,0);
  return { me: publicPlayer(me), friends: friends.sort(byName), incoming: incoming.sort(byName), outgoing: outgoing.sort(byName), invites, donations, donatedTotal };
}

// ---------- ações ----------
const actions = {
  // ----- salas / partida -----
  createRoom(args) {
    const tok = token(args.token);
    const name = str(args.name, 1, 24, "Escreve teu nome de guerreiro.");
    const myDeck = deck(args.deck);
    const now = Date.now();
    cleanupOldRooms(now);
    let code = randomCode(6);
    for (let i = 0; i < 8 && db.rooms[code]; i++) code = randomCode(6);
    const room = {
      code, hostToken: tok, guestToken: null, hostName: name, guestName: null,
      hostPlayerId: playerIdByToken(tok), guestPlayerId: null,
      hostDeck: myDeck, guestDeck: null,
      hostChamps: champs(args.champs), guestChamps: [],
      hostKiMax: kiMax(args.kiMax), guestKiMax: 13,
      status: "lobby", seed: 1,
      arena: Number.isInteger(args.arena) ? Math.min(59, Math.max(0, args.arena)) : 0,
      matchId: 0, startAt: null, hostRematch: 0, guestRematch: 0,
      hostReady: 0, guestReady: 0, readyDeadline: null,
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
    const rejoining = room.guestToken === tok;
    room.guestToken = tok;
    room.guestName = str(args.name, 1, 24, "Escreve teu nome de guerreiro.");
    room.guestPlayerId = playerIdByToken(tok);
    room.guestDeck = deck(args.deck);
    room.guestChamps = champs(args.champs);
    room.guestKiMax = kiMax(args.kiMax);
    if (room.status !== "playing") {
      room.status = "lobby";
      if (!rejoining) {
        // Entrou rival: começa o minuto pra escolher o deck e dar OK.
        room.hostReady = 0;
        room.guestReady = 0;
        room.readyDeadline = null;
      }
    }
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

  // Salas de amigos aceitos esperando rival (aparece sozinha pro amigo).
  listOpenRooms(args) {
    const me = playerByToken(token(args.token));
    me.lastSeenAt = Date.now();
    const now = Date.now();
    cleanupOldRooms(now);
    const friendIds = new Set(
      db.friendships
        .filter((l) => l.status === "accepted" && (l.requesterId === me.playerId || l.addresseeId === me.playerId))
        .map((l) => (l.requesterId === me.playerId ? l.addresseeId : l.requesterId)),
    );
    const rooms = Object.values(db.rooms)
      .filter((r) => r.status === "lobby" && !r.guestToken && r.hostPlayerId && friendIds.has(r.hostPlayerId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map((r) => ({
        code: r.code, arena: r.arena, createdAt: r.createdAt,
        host: db.players[r.hostPlayerId] ? publicPlayer(db.players[r.hostPlayerId]) : { nickname: r.hostName },
      }));
    save();
    return { rooms };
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

  updateDeck(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (room.status !== "lobby") fail("O deck só muda antes da batalha começar.");
    if (role === "host") { room.hostDeck = deck(args.deck); room.hostChamps = champs(args.champs); room.hostKiMax = kiMax(args.kiMax); }
    else { room.guestDeck = deck(args.deck); room.guestChamps = champs(args.champs); room.guestKiMax = kiMax(args.kiMax); }
    room.updatedAt = Date.now();
    save();
    return { room: publicRoom(room) };
  },

  // Marca "escolhi o deck, OK pra começar" dentro do minuto da sala.
  // Se o prazo passar sem os dois darem OK, o cliente sorteia o deck de
  // quem não escolheu e chama startMatch (regra combinada no jogo).
  setReady(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (room.status !== "lobby") fail("A sala não está esperando os decks agora.");
    if (args.deck) {
      if (role === "host") { room.hostDeck = deck(args.deck); room.hostChamps = champs(args.champs); room.hostKiMax = kiMax(args.kiMax); }
      else { room.guestDeck = deck(args.deck); room.guestChamps = champs(args.champs); room.guestKiMax = kiMax(args.kiMax); }
    }
    if (role === "host") room.hostReady = 1; else room.guestReady = 1;
    room.updatedAt = Date.now();
    const bothReady = !!(room.hostReady && room.guestReady && room.guestToken);
    if (bothReady) beginMatch(room); else save();
    return { room: publicRoom(room), bothReady };
  },

  startMatch(args) {
    const room = loadRoom(roomCode(args.code));
    roleOf(room, token(args.token));
    if (!room.guestToken) fail("Espera seu amigo entrar na sala primeiro.");
    if (room.status !== "playing" && !(room.hostReady && room.guestReady)) fail("A partida só começa quando os dois derem PRONTO.");
    if (room.status === "playing") return { room: publicRoom(room) };
    return { room: publicRoom(beginMatch(room)) };
  },

  sendMove(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (room.status !== "playing" || room.matchId !== Number(args.matchId)) fail("A partida não está rolando agora.");
    if (!["deploy", "champ", "surrender"].includes(args.type)) fail("Jogada inválida.");
    const clientId = String(args.clientId || "").slice(0, 24);
    // Retry do cliente com o mesmo clientId não duplica a jogada.
    if (clientId) {
      const dup = db.moves.find((m) => m.code === room.code && m.matchId === room.matchId && m.player === role && m.clientId === clientId);
      if (dup) {
        const { code, createdAt, ...pub } = dup;
        return { move: pub, deduplicated: true };
      }
    }
    const move = {
      id: db.nextMoveId++, code: room.code, matchId: room.matchId, player: role,
      tick: Math.min(30 * 60 * 10, Math.max(0, Math.floor(Number(args.tick) || 0))),
      type: args.type, cardId: String(args.cardId || "").slice(0, 40),
      x: Math.min(410, Math.max(-50, Number(args.x) || 0)),
      y: Math.min(610, Math.max(-50, Number(args.y) || 0)),
      clientId, createdAt: Date.now(),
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

  leaveRoom(args) {
    const room = loadRoom(roomCode(args.code));
    const role = roleOf(room, token(args.token));
    if (role === "host") {
      room.status = "closed";
    } else {
      room.guestToken = null; room.guestName = null; room.guestDeck = null;
      room.guestChamps = []; room.guestRematch = 0; room.guestReady = 0;
      room.guestPlayerId = null; room.readyDeadline = null;
      room.status = room.status === "playing" ? "finished" : "lobby";
    }
    room.updatedAt = Date.now();
    save();
    return { ok: true };
  },

  // ----- backup de progresso vinculado ao e-mail Google (sem senha) -----
  saveBackup(args) {
    const email = String(args.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 80) fail("E-mail inválido.");
    const data = args.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) fail("Backup inválido.");
    const clean = {};
    for (const [k, v] of Object.entries(data)) {
      if (k.startsWith("dbz-") && typeof v === "string") clean[k] = v;
    }
    if (JSON.stringify(clean).length > 2_000_000) fail("Backup grande demais.");
    db.backups = db.backups || {};
    db.backups[email] = { data: clean, savedAt: Date.now() };
    save();
    return { ok: true, savedAt: db.backups[email].savedAt };
  },
  loadBackup(args) {
    const email = String(args.email || "").trim().toLowerCase();
    const b = (db.backups || {})[email];
    if (!b) return { ok: true, data: null };
    return { ok: true, data: b.data, savedAt: b.savedAt };
  },

  // ----- jogadores / amigos -----
  registerPlayer(args) {
    const tok = token(args.token);
    const now = Date.now();
    const wanted = String(args.nickname || "").trim().slice(0, 24);
    const avatarId = String(args.avatarId || "goku").trim().slice(0, 40) || "goku";
    let me = Object.values(db.players).find((p) => p.token === tok);
    const nicknameTaken = (nick, exceptId) =>
      Object.values(db.players).some((p) => p.nicknameNorm === normNickname(nick) && p.playerId !== exceptId);
    const uniqueNickname = (base, exceptId) => {
      if (!nicknameTaken(base, exceptId)) return base;
      if (args.explicitNickname) fail("Esse apelido já está em uso por outro jogador. Escolhe outro nick.");
      for (let i = 0; i < 20; i++) {
        const candidate = `${base.slice(0, 19)} ${randomCode(4)}`;
        if (!nicknameTaken(candidate, exceptId)) return candidate;
      }
      return `${base.slice(0, 15)} ${randomCode(8)}`;
    };
    if (!me) {
      let playerId = `${randomCode(4)}-${randomCode(4)}`;
      for (let i = 0; i < 10 && db.players[playerId]; i++) playerId = `${randomCode(4)}-${randomCode(4)}`;
      const nickname = uniqueNickname(wanted || `Guerreiro ${playerId.slice(0, 4)}`, null);
      me = { playerId, token: tok, nickname, nicknameNorm: normNickname(nickname), avatarId, createdAt: now, updatedAt: now, lastSeenAt: now, presenceState: "online", inMatch: !!args.inMatch };
      db.players[playerId] = me;
    } else {
      touchPresence(me, args);
      me.avatarId = avatarId;
      if (wanted && normNickname(wanted) !== me.nicknameNorm) {
        me.nickname = uniqueNickname(wanted, me.playerId);
        me.nicknameNorm = normNickname(me.nickname);
        me.updatedAt = now;
      }
    }
    save();
    return friendsPayload(me);
  },

  getFriends(args) {
    const me = playerByToken(token(args.token));
    touchPresence(me, args);
    save();
    return friendsPayload(me);
  },
  setPresence(args) {
    const me = playerByToken(token(args.token));
    if (args.state === "offline") { me.presenceState = "offline"; me.inMatch = false; me.lastSeenAt = Date.now(); }
    else touchPresence(me, args);
    save();
    return friendsPayload(me);
  },
  donateCards(args) {
    const me = playerByToken(token(args.token));
    const friendId = normPlayerId(args.friendId);
    const link = linkBetween(me.playerId, friendId);
    if (!link || link.status !== "accepted") fail("Só dá pra doar pra amigo aceito.");
    const cardId = str(args.cardId, 1, 48, "Carta inválida.");
    const amount = Math.floor(Number(args.amount));
    if (!Number.isInteger(amount) || amount < 1 || amount > 10) fail("Doa de 1 a 10 cópias por vez.");
    db.donations = db.donations || [];
    const donation = { id: db.nextDonationId++, fromId: me.playerId, toId: friendId, cardId, amount, createdAt: Date.now(), claimed: 0 };
    db.donations.push(donation);
    touchPresence(me, args);
    save();
    return { ...friendsPayload(me), donation: { id: donation.id, cardId, amount } };
  },
  claimDonations(args) {
    const me = playerByToken(token(args.token));
    const ids = Array.isArray(args.ids) ? args.ids.map(Number) : [];
    for (const d of (db.donations||[])) if (d.toId === me.playerId && ids.includes(d.id)) d.claimed = 1;
    touchPresence(me, args);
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
      .map((p) => ({ ...publicPlayer(p), relation: relationOf(me, p.playerId) }));
    results.sort((a, b) => (a.playerId === byId ? -1 : b.playerId === byId ? 1 : a.nickname.localeCompare(b.nickname)));
    return { results };
  },

  // Perfil de outro jogador (foto, ID, presença, desde quando joga, relação).
  getProfile(args) {
    const me = playerByToken(token(args.token));
    const target = db.players[normPlayerId(args.targetId)];
    if (!target) fail("Jogador não encontrado. Confere o ID ou o apelido.");
    return { profile: { ...publicPlayer(target), relation: relationOf(me, target.playerId) } };
  },

  addFriend(args) {
    const me = playerByToken(token(args.token));
    const targetId = normPlayerId(args.targetId);
    if (targetId === me.playerId) fail("Esse é o teu próprio ID, dev 😅");
    const target = db.players[targetId];
    if (!target) fail("Jogador não encontrado. Confere o ID ou o apelido. Lembra: os dois precisam estar no mesmo servidor/link.");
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

  // Quem entra pelo link de convite já vira amigo aceito de quem convidou.
  linkFriend(args) {
    const me = playerByToken(token(args.token));
    const inviterId = normPlayerId(args.inviterId);
    if (inviterId === me.playerId) return friendsPayload(me);
    const inviter = db.players[inviterId];
    if (!inviter) fail("Quem te convidou não foi encontrado neste servidor.");
    const now = Date.now();
    const link = linkBetween(me.playerId, inviter.playerId);
    if (link) {
      if (link.status !== "accepted") {
        link.status = "accepted";
        link.updatedAt = now;
      }
    } else {
      db.friendships.push({ id: db.nextLinkId++, requesterId: inviter.playerId, addresseeId: me.playerId, status: "accepted", createdAt: now, updatedAt: now });
    }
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
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".webmanifest": "application/manifest+json", ".apk": "application/vnd.android.package-archive", ".txt": "text/plain; charset=utf-8" };

function sendJson(res, status, obj) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-max-age": "86400",
    "cache-control": "no-store",
    connection: "keep-alive",
  });
  res.end(status === 204 ? "" : JSON.stringify(obj));
}


// ---------- cliente estático (public/ OU arquivos soltos na raiz) ----------
// O upload pelo celular no GitHub pode achatar public/, sons/ e imagens/,
// deixando index.html, main.js, *.mp3 e *.png todos soltos na raiz.
// Por isso procuramos, nesta ordem: public/<caminho>, <caminho> na raiz,
// public/<nome>, sons/<nome>, imagens/<nome> e <nome> solto na raiz.
// Assim /sons/menu.mp3 e /imagens/icon-192.png funcionam nos dois casos.
const BLOCKED_FILES = new Set(["server.mjs", "test.mjs", "data.json", "package.json", "dockerfile", "readme.md", ".gitignore"]);
function findClientFile(rel) {
  if (!rel || rel.includes("..")) return null;
  const name = basename(rel);
  if (!name || BLOCKED_FILES.has(name.toLowerCase())) return null;
  if (!MIME[extname(name).toLowerCase()]) return null;
  const candidates = [
    join(PUBLIC_DIR, rel),
    join(here, rel),
    join(PUBLIC_DIR, name),
    join(here, "sons", name),
    join(here, "imagens", name),
    join(PUBLIC_DIR, "sons", name),
    join(PUBLIC_DIR, "imagens", name),
    join(here, name),
  ];
  for (const file of candidates) {
    const inside = file === here || file.startsWith(here + "/");
    if (inside && existsSync(file)) return file;
  }
  return null;
}
function serveClientFile(req, res, rel) {
  const file = findClientFile(rel);
  if (!file) return false;
  // Streaming (v4.3): nunca carregar arquivo inteiro na memória.
  // APK tem 35MB; readFileSync+res.end(buffer) estourava/timeout no
  // Render free e o download do pop-up cancelava no meio.
  const size = statSync(file).size;
  const ext = extname(file).toLowerCase();
  const headers = { "content-type": MIME[ext], "access-control-allow-origin": "*",
    "accept-ranges": "bytes", connection: "keep-alive",
    // sem compressão: APK já é zip; gzip quebrava content-length/retomada
    "content-encoding": "identity",
    "cache-control": ext === ".apk" ? "public, max-age=86400, immutable" : "no-cache" };
  let start = 0, end = size - 1, status = 200;
  const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1; }
    else { const n = Number(range[2]); start = Math.max(0, size - n); }
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}`, "accept-ranges": "bytes" });
      return res.end(), true;
    }
    status = 206;
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["content-length"] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD") { res.end(); return true; }
  const stream = createReadStream(file, { start, end, highWaterMark: 256 * 1024 });
  stream.on("error", () => res.destroy());
  req.on("close", () => stream.destroy());
  stream.pipe(res);
  return true;
}


// APK em partes (v4.6): o GitHub pelo celular recusa arquivo >25MB e o
// APK tem 35MB — era por isso que /DBRoyaleV45.apk dava 404 no Render e
// a atualização dentro do jogo sempre errava. Agora sobem .part1/.part2
// (~18MB cada) e o servidor junta as partes na hora de baixar, com Range.
function findApkParts(rel) {
  const name = basename(rel);
  if (!name.toLowerCase().endsWith(".apk")) return null;
  const parts = [];
  for (let i = 1; i <= 9; i++) {
    const cand = [join(here, name + ".part" + i), join(PUBLIC_DIR, name + ".part" + i)];
    const f = cand.find((c) => existsSync(c));
    if (!f) break;
    parts.push({ file: f, size: statSync(f).size });
  }
  return parts.length ? parts : null;
}
function serveApkParts(req, res, rel) {
  const parts = findApkParts(rel);
  if (!parts) return false;
  const size = parts.reduce((a, p) => a + p.size, 0);
  const headers = { "content-type": "application/vnd.android.package-archive",
    "access-control-allow-origin": "*", "accept-ranges": "bytes",
    connection: "keep-alive", "content-encoding": "identity",
    "cache-control": "public, max-age=86400, immutable" };
  let start = 0, end = size - 1, status = 200;
  const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1; }
    else { const n = Number(range[2]); start = Math.max(0, size - n); }
    if (start > end || start >= size) {
      res.writeHead(416, { "content-range": `bytes */${size}`, "accept-ranges": "bytes" });
      return res.end(), true;
    }
    status = 206; headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["content-length"] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD") { res.end(); return true; }
  // stream sequencial das partes, respeitando start/end globais
  let offset = 0, idx = 0, stream = null, closed = false;
  req.on("close", () => { closed = true; if (stream) stream.destroy(); });
  const next = () => {
    if (closed) return;
    while (idx < parts.length) {
      const p = parts[idx++];
      const pStart = offset, pEnd = offset + p.size - 1; offset += p.size;
      if (pEnd < start || pStart > end) continue;
      const s0 = Math.max(0, start - pStart), s1 = Math.min(p.size - 1, end - pStart);
      stream = createReadStream(p.file, { start: s0, end: s1, highWaterMark: 256 * 1024 });
      stream.on("error", () => res.destroy());
      stream.on("end", next);
      stream.pipe(res, { end: false });
      return;
    }
    res.end();
  };
  next();
  return true;
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method === "POST" && url.pathname === "/actions") {
    let raw = "";
    let tooBig = false;
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000 && !tooBig) {
        tooBig = true;
        sendJson(res, 413, { error: { message: "Pedido grande demais." } });
        req.destroy();
      }
    });
    req.on("end", () => {
      if (tooBig) return;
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

  // Atualização dentro do jogo: o APK pergunta aqui se há versão nova.
  // Publicar atualização = subir o APK novo + versao.json atualizado
  // no GitHub (ver COMO-ATUALIZAR.txt). Sem versao.json, responde a
  // versão atual conhecida e nenhum pop-up aparece.
  if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/version") {
    const f = findClientFile("versao.json");
    if (f) {
      try { return sendJson(res, 200, JSON.parse(readFileSync(f, "utf8"))); } catch {}
    }
    return sendJson(res, 200, { versionCode: 23, versionName: "4.6-royale", hot: true, apkUrl: "/DBRoyaleV46.apk", changes: ["Atualizacao dentro do jogo corrigida de vez","HP das naves laterais do oponente de volta"] });
  }
  if ((req.method === "GET" || req.method === "HEAD") && (url.pathname === "/health" || url.pathname === "/")) {
    // Cliente iPhone/PWA: aceita public/index.html OU index.html solto na raiz
    // (upload pelo celular no GitHub achata a pasta public/).
    if (url.pathname === "/" && serveClientFile(req, res, "index.html")) return;
    return sendJson(res, 200, {
      ok: true, jogo: "Dragon Ball: Royale", servidor: "proprio", versao: "4.6-atualizacao-leve",
      jogadores: Object.keys(db.players).length,
      salas: Object.values(db.rooms).filter((r) => r.status !== "closed").length,
      agora: Date.now(),
    });
  }
  if (req.method === "GET" || req.method === "HEAD") {
    let rel = "";
    try { rel = decodeURIComponent(url.pathname); } catch { rel = url.pathname; }
    rel = normalize(rel).replace(/^\/+/, "");
    if (serveApkParts(req, res, rel)) return;
    if (serveClientFile(req, res, rel)) return;
    return sendJson(res, 404, { error: { message: "Não encontrado." } });
  }
  return sendJson(res, 405, { error: { message: "Método não suportado." } });
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.listen(PORT, () => {
  console.log(`⚔ Dragon Ball Legends — servidor próprio na porta ${PORT}`);
  console.log(`   GET /health · POST /actions · banco em ${DATA_FILE}`);
});
