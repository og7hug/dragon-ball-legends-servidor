// ============================================================
// Google Play Games — PREPARADO, ainda NÃO ativado (v4.0)
// ============================================================
// O login Play Games, as conquistas oficiais e o XP oficial só
// funcionam depois de: conta de desenvolvedor no Play Console
// (US$ 25, uma vez), app criado lá, Play Games ativado e as
// conquistas criadas no console. Guia passo a passo leigo:
// GuiaPlayGames.txt (entregue junto do APK v40).
//
// QUANDO TIVER OS IDs REAIS: cole cada um no campo "id" abaixo,
// trocando o COLE_AQUI_... correspondente, e cole o App ID do
// Play Games em appId. Depois é preciso gerar um APK novo com o
// SDK do Play Games ligado na ponte nativa (MainActivity.java,
// classe PlayGamesBridge) — só colar ID sem SDK não loga ninguém.
// As conquistas já resgatadas no jogo ficam guardadas numa fila
// neste aparelho (localStorage dbz-playgames-v1) pra sincronizar
// quando ativar. NUNCA coloque senha aqui: login Play Games é
// feito pela tela oficial do Google, nunca dentro do jogo.
// ============================================================
window.PLAY_GAMES_CONFIG = {
  // App ID numérico do Play Games (Play Console > Play Games >
  // Configuração). Placeholder até o app existir no console.
  appId: "COLE_AQUI_APP_ID_PLAY_GAMES",
  achievements: [
  {
    "key": "battles:1",
    "category": "battles",
    "tier": 1,
    "target": 1,
    "unit": "partidas jogadas",
    "name": "Primeira Batalha",
    "description": "Jogue sua primeira partida",
    "xp": 5,
    "id": "COLE_AQUI_ID_BATTLES_1"
  },
  {
    "key": "battles:12",
    "category": "battles",
    "tier": 12,
    "target": 21,
    "unit": "partidas jogadas",
    "name": "Guerreiro de Arena",
    "description": "Jogue 21 partidas",
    "xp": 20,
    "id": "COLE_AQUI_ID_BATTLES_12"
  },
  {
    "key": "battles:18",
    "category": "battles",
    "tier": 18,
    "target": 112,
    "unit": "partidas jogadas",
    "name": "Veterano da Arena",
    "description": "Jogue 115 partidas",
    "xp": 50,
    "id": "COLE_AQUI_ID_BATTLES_18"
  },
  {
    "key": "wins:1",
    "category": "wins",
    "tier": 1,
    "target": 1,
    "unit": "vitórias",
    "name": "Primeira Vitória",
    "description": "Vença sua primeira partida",
    "xp": 5,
    "id": "COLE_AQUI_ID_WINS_1"
  },
  {
    "key": "wins:10",
    "category": "wins",
    "tier": 10,
    "target": 12,
    "unit": "vitórias",
    "name": "Vencedor Nato",
    "description": "Vença 12 partidas",
    "xp": 25,
    "id": "COLE_AQUI_ID_WINS_10"
  },
  {
    "key": "wins:15",
    "category": "wins",
    "tier": 15,
    "target": 49,
    "unit": "vitórias",
    "name": "Lenda da Arena",
    "description": "Vença 49 partidas",
    "xp": 50,
    "id": "COLE_AQUI_ID_WINS_15"
  },
  {
    "key": "perfectWins:1",
    "category": "perfectWins",
    "tier": 1,
    "target": 1,
    "unit": "vitórias perfeitas",
    "name": "Vitória Perfeita",
    "description": "Vença sem sofrer coroa",
    "xp": 10,
    "id": "COLE_AQUI_ID_PERFECTWINS_1"
  },
  {
    "key": "perfectWins:5",
    "category": "perfectWins",
    "tier": 5,
    "target": 5,
    "unit": "vitórias perfeitas",
    "name": "Intocável",
    "description": "Vença 5 partidas sem sofrer coroa",
    "xp": 25,
    "id": "COLE_AQUI_ID_PERFECTWINS_5"
  },
  {
    "key": "crowns:5",
    "category": "crowns",
    "tier": 5,
    "target": 5,
    "unit": "coroas",
    "name": "Caçador de Coroas",
    "description": "Conquiste 5 coroas",
    "xp": 10,
    "id": "COLE_AQUI_ID_CROWNS_5"
  },
  {
    "key": "crowns:15",
    "category": "crowns",
    "tier": 15,
    "target": 49,
    "unit": "coroas",
    "name": "Rei das Coroas",
    "description": "Conquiste 49 coroas",
    "xp": 40,
    "id": "COLE_AQUI_ID_CROWNS_15"
  },
  {
    "key": "fusionsUsed:1",
    "category": "fusionsUsed",
    "tier": 1,
    "target": 1,
    "unit": "fusões",
    "name": "Primeira Fusão",
    "description": "Execute sua primeira fusão na arena",
    "xp": 10,
    "id": "COLE_AQUI_ID_FUSIONSUSED_1"
  },
  {
    "key": "fusionsUsed:10",
    "category": "fusionsUsed",
    "tier": 10,
    "target": 12,
    "unit": "fusões",
    "name": "Mestre da Fusão",
    "description": "Execute 12 fusões na arena",
    "xp": 40,
    "id": "COLE_AQUI_ID_FUSIONSUSED_10"
  },
  {
    "key": "anomalyUsed:1",
    "category": "anomalyUsed",
    "tier": 1,
    "target": 1,
    "unit": "fusões anomalia",
    "name": "Anomalia Viva",
    "description": "Execute uma fusão anomalia",
    "xp": 15,
    "id": "COLE_AQUI_ID_ANOMALYUSED_1"
  },
  {
    "key": "levelUps:10",
    "category": "levelUps",
    "tier": 10,
    "target": 12,
    "unit": "níveis upados",
    "name": "Treinador Incansável",
    "description": "Upe guerreiros 12 níveis no total",
    "xp": 20,
    "id": "COLE_AQUI_ID_LEVELUPS_10"
  },
  {
    "key": "rankedBattles:1",
    "category": "rankedBattles",
    "tier": 1,
    "target": 1,
    "unit": "partidas regionais",
    "name": "Estreia Regional",
    "description": "Jogue na Competição Regional",
    "xp": 10,
    "id": "COLE_AQUI_ID_RANKEDBATTLES_1"
  },
  {
    "key": "rankedBattles:10",
    "category": "rankedBattles",
    "tier": 10,
    "target": 12,
    "unit": "partidas regionais",
    "name": "Competidor Regional",
    "description": "Jogue 12 partidas na Competição Regional",
    "xp": 40,
    "id": "COLE_AQUI_ID_RANKEDBATTLES_10"
  },
  {
    "key": "onlineBattles:1",
    "category": "onlineBattles",
    "tier": 1,
    "target": 1,
    "unit": "partidas online",
    "name": "Duelista Online",
    "description": "Jogue sua primeira partida online 1x1",
    "xp": 15,
    "id": "COLE_AQUI_ID_ONLINEBATTLES_1"
  },
  {
    "key": "onlineBattles:10",
    "category": "onlineBattles",
    "tier": 10,
    "target": 12,
    "unit": "partidas online",
    "name": "Rival Online",
    "description": "Jogue 12 partidas online 1x1",
    "xp": 50,
    "id": "COLE_AQUI_ID_ONLINEBATTLES_10"
  },
  {
    "key": "challengerBattles:5",
    "category": "challengerBattles",
    "tier": 5,
    "target": 5,
    "unit": "partidas Challenger",
    "name": "Desafiante",
    "description": "Jogue 5 partidas Challenger",
    "xp": 25,
    "id": "COLE_AQUI_ID_CHALLENGERBATTLES_5"
  },
  {
    "key": "accountLevel:5",
    "category": "accountLevel",
    "tier": 5,
    "target": 6,
    "unit": "nível de conta",
    "name": "Lenda em Ascensão",
    "description": "Alcance o nível de conta 6",
    "xp": 30,
    "id": "COLE_AQUI_ID_ACCOUNTLEVEL_5"
  },
  {
    "key": "warriorsLv30:1",
    "category": "warriorsLv30",
    "tier": 1,
    "target": 1,
    "unit": "guerreiros nível 30",
    "name": "Deus da Arena",
    "description": "Leve um guerreiro ao nível máximo 30",
    "xp": 50,
    "id": "COLE_AQUI_ID_WARRIORSLV30_1"
  },
  {
    "key": "cardsDonated:1",
    "category": "cardsDonated",
    "tier": 1,
    "target": 1,
    "unit": "cartas doadas",
    "name": "Doador de Cartas",
    "description": "Doe uma carta para um amigo",
    "xp": 10,
    "id": "COLE_AQUI_ID_CARDSDONATED_1"
  },
  {
    "key": "achClaimed:10",
    "category": "achClaimed",
    "tier": 10,
    "target": 12,
    "unit": "conquistas resgatadas",
    "name": "Caçador de Conquistas",
    "description": "Resgate 12 conquistas do jogo",
    "xp": 30,
    "id": "COLE_AQUI_ID_ACHCLAIMED_10"
  },
  {
    "key": "sessions:10",
    "category": "sessions",
    "tier": 10,
    "target": 12,
    "unit": "vezes que abriu o jogo",
    "name": "Presença Diária",
    "description": "Abra o jogo 12 vezes",
    "xp": 15,
    "id": "COLE_AQUI_ID_SESSIONS_10"
  },
  {
    "key": "deckEdits:5",
    "category": "deckEdits",
    "tier": 5,
    "target": 5,
    "unit": "ajustes de deck",
    "name": "Estrategista",
    "description": "Ajuste seu deck 5 vezes",
    "xp": 10,
    "id": "COLE_AQUI_ID_DECKEDITS_5"
  }
]
};
