# Servidor próprio — Dragon Ball: Royale

Este é o **servidor online independente** do jogo: salas 1×1 por código,
amigos por ID ou apelido, desafio X1 e partida online. Com ele no ar, o
**APK fica independente: não precisa do Muse para abrir**. O jogador só
precisa de internet — o APK abre o cliente embutido nele, conversa com
este servidor, e os jogadores se acham por **código de sala, ID ou
apelido**.

```
┌─────────────────┐   internet    ┌──────────────────────┐
│  APK do jogador │ ────────────▶ │  ESTE SERVIDOR       │
│  (cliente       │ ◀──────────── │  (hospedagem tua)    │
│   embutido)     │               │  salas · amigos · X1 │
└─────────────────┘               └──────────────────────┘
        ▲                                    ▲
        └────────── outro APK, mesmo servidor ┘
```

> ⚠️ **Regra de ouro:** os dois jogadores precisam estar no **mesmo
> servidor**. Sala e ID criados num servidor não existem no outro. É por
> isso que todo mundo usa o mesmo APK apontando para o mesmo endereço.


> **Atualização 2026-12-29 (v2):** presença verde/laranja/vermelha, nick explícito único, lista de amigos em tempo real (polling 3s no cliente), convite X1 firme, sala por código colado, partida só com os dois PRONTOS (sem contagem), doar cartas + claim. Teste: `node test.mjs` — 35 verificações.

## O que tem aqui

| Arquivo | Para quê |
|---|---|
| `server.mjs` | O servidor inteiro. Node puro, **zero dependências**. |
| `test.mjs` | Teste automático de ponta a ponta (2 jogadores). |
| `package.json` | Nome/scripts (`npm start`, `npm test`). |
| `Dockerfile` | Para hospedagens que aceitam Docker. |
| `data.json` | Banco de dados (criado sozinho ao rodar; não vai pro git). |

O banco é um arquivo JSON simples ao lado do servidor. Serve bem para
começar e para o beta; quando o jogo crescer, troca por SQLite com disco
persistente ou Postgres mantendo as ações iguais.

## 1. Rodar no teu computador (teste local)

Precisa do [Node.js](https://nodejs.org) versão 18 ou maior instalado.

```bash
cd dragon-ball-legends-servidor
node server.mjs
```

Vai aparecer `servidor próprio na porta 3000`. Abre no navegador:

```
http://localhost:3000/health
```

Tem que responder `{"ok":true,"jogo":"Dragon Ball Legends",...}`.
Para parar: `Ctrl+C`. Para usar outra porta: `PORT=8080 node server.mjs`.

Rodar o teste automático (sobe o servidor, registra 2 jogadores, faz
amizade, sala, partida, jogada e revanche):

```bash
node test.mjs
```

## 2. Publicar numa hospedagem (para o APK usar de verdade)

O servidor precisa de um endereço público em **HTTPS**. Qualquer serviço
que rode Node serve. Passo a passo leigo com o **Render** (tem plano
grátis para começar):

1. Cria uma conta em [render.com](https://render.com) (pode entrar com o
   GitHub ou com e-mail).
2. Sobe esta pasta `dragon-ball-legends-servidor` para um repositório no
   GitHub (ou usa a opção de upload, se aparecer).
3. No Render: **New → Web Service** e conecta o repositório.
4. Configura assim:
   - **Root Directory:** a pasta do servidor (se o repositório for só
     ela, deixa vazio)
   - **Runtime:** Node
   - **Build Command:** deixa vazio (não tem dependência para instalar)
   - **Start Command:** `node server.mjs`
   - **Instance Type:** Free, para começar
5. Clica em **Create Web Service** e espera o deploy terminar.
6. O Render te dá um endereço tipo
   `https://dragon-ball-legends-servidor.onrender.com`.
   Abre `esse-endereço/health` no navegador e confere o `{"ok":true,...}`.

Outras opções com a mesma ideia (start `node server.mjs`, porta pela
variável `PORT`, que eles injetam sozinhos): **Railway**, **Fly.io**,
**Replit**. Se a hospedagem pedir Docker, o `Dockerfile` desta pasta já
está pronto.

### Avisos honestos da hospedagem grátis

- **O servidor pode "dormir"** sem uso: a primeira sala do dia demora
  alguns segundos para acordar. Normal no plano grátis.
- **O disco pode zerar** a cada deploy/restart no plano grátis: salas
  somem (ok) e IDs/apelidos de amigos também (chato). Quando tiver
  jogador de verdade, usa um plano com **disco persistente** ou um banco
  externo — o código não muda, só onde o `data.json` mora (variável
  `DATA_FILE` aponta o caminho).
- **Não coloque senha/chave nenhuma no APK**: tudo que vai no APK pode
  ser lido por quem baixar. Este servidor não usa chave; a identidade de
  cada jogador é um token guardado no aparelho dele.

## 3. Apontar o APK para este servidor

No projeto editável (`dragon-ball-legends-editavel`), abre o
`config.properties` da raiz e preenche:

```properties
LOAD_MODE=local
API_BASE_URL=https://dragon-ball-legends-servidor.onrender.com
```

(troca pelo endereço real da tua hospedagem, **sem barra no final**).

- `LOAD_MODE=local` = o APK abre o cliente embutido nele, sem depender
  do Muse nem de link público.
- `API_BASE_URL` = endereço deste servidor; o container injeta em
  `window.GAME_CONFIG.apiBaseUrl` e o cliente usa para o online:
  registrar ID/apelido, amigos, salas, X1.

Depois gera o APK de novo (`./build.sh` na raiz do projeto editável, ou
pelo Android Studio) e instala nos dois aparelhos. Pronto: cada um abre
o APK, entra na aba ONLINE, e se acham por código de sala, ID ou apelido
— só precisa de internet.

> Enquanto o servidor não estiver publicado, deixa `API_BASE_URL` vazia:
> sem endereço real, o online do APK não tem onde conectar.

## 4. Como o cliente chama o servidor

Um endpoint só, igual ao servidor original do jogo:

```
POST /actions
{ "action": "createRoom", "args": { ... } }
→ { "result": { ... } }        (sucesso)
→ { "error": { "message": "…" } }  (erro, mensagem pronta pra mostrar)
```

Ações disponíveis:

| Ação | O que faz |
|---|---|
| `registerPlayer` | Registra o jogador (ID `XXXX-XXXX` + apelido único; repetido ganha sufixo). |
| `getFriends` | Meu ID, amigos, solicitações recebidas/enviadas e convites de desafio. |
| `searchPlayers` | Busca por ID (com/sem hífen) ou apelido. |
| `getProfile` | Ver perfil: foto, ID, presença, desde quando joga, relação. |
| `addFriend` | Envia solicitação de amizade (se ele já te pediu, aceita na hora). |
| `respondFriend` | Aceitar ou recusar solicitação recebida. |
| `removeFriend` | Remover amigo ou cancelar pedido enviado. |
| `linkFriend` | Entrou pelo link de convite → já vira amigo aceito de quem convidou. |
| `challengeFriend` | Convite de desafio X1 para amigo aceito, com o código da sala. |
| `dismissInvite` | Dispensa um convite de desafio. |
| `createRoom` | Cria sala 1×1 com código de 6 letras e o mapa escolhido. |
| `listOpenRooms` | Salas de amigos aceitos esperando rival (entrar com um toque). |
| `joinRoom` | Entra pelo código (aceita colar a mensagem inteira do WhatsApp); começa o prazo de 1 minuto do deck. |
| `setArena` | Anfitrião escolhe/troca o mapa dentro da sala. |
| `updateDeck` | Atualiza o deck guardado na sala antes da batalha. |
| `setReady` | "Escolhi o deck, OK pra começar" dentro do minuto da sala. |
| `startMatch` | Anfitrião inicia: semente + horário de começo nos dois aparelhos. |
| `getRoom` | Estado da sala + jogadas novas (sincroniza e reconecta com replay). |
| `sendMove` | Registra jogada (invocar, habilidade de campeão, desistir); retry não duplica. |
| `requestRematch` | Revanche: quando os dois aceitam, nova partida na mesma sala. |
| `leaveRoom` | Sai da sala (anfitrião sair encerra a sala). |

Toda ação recebe `token` (identidade do aparelho, guardada no cliente).
A partida é **lockstep**: os dois aparelhos simulam a mesma batalha com a
mesma semente e trocam só as jogadas — o servidor não simula o jogo, só
guarda sala, amigos e jogadas. CORS está liberado para o APK/WebView.

Se um dia quiser hospedar o cliente compilado no mesmo serviço, coloca os
arquivos em `./public/` que o servidor serve na raiz.

## 5. Testar depois de publicar

1. Abre `https://teu-endereço/health` — tem que responder `ok:true`.
2. Gera o APK com `API_BASE_URL` apontando para esse endereço (passo 3).
3. Instala em **dois aparelhos**, abre a aba ONLINE nos dois.
4. Num aparelho: copia teu ID. No outro: busca pelo ID ou apelido,
   manda solicitação, aceita no primeiro.
5. Cria a sala escolhendo o mapa, chama o amigo pra X1 (ou ele entra
   pela lista de salas dos amigos / pelo código), os dois dão OK no
   deck e a partida começa.

Se algo não aparecer, confere primeiro: os dois APKs estão apontando
para o **mesmo** `API_BASE_URL`? É o erro mais comum.
