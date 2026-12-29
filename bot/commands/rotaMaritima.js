const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo, GRUPO_AVISOS, GRUPO_QUIZ_JID } = require('../index');

// Apenas os timers ficam na RAM
const timersRota = {};

// 10 minutos em milissegundos
const TEMPO_AVISO_MS = 10 * 60 * 1000;

const MAX_RODADAS = 7;
const TEMPO_RODADA_MS = 60000;
const PREMIO_TOTAL = 100000;

const ROTAS = {
    norte: { id: 'norte', nome: 'Norte', emoji: '🧭' },
    sul:   { id: 'sul',   nome: 'Sul',   emoji: '🌊' },
    leste: { id: 'leste', nome: 'Leste', emoji: '⛵' },
    oeste: { id: 'oeste', nome: 'Oeste', emoji: '🗺️' }
};

const LISTA_ROTAS = ['norte', 'sul', 'leste', 'oeste'];

const EVENTOS_PERIGO = [
    'foi bombardeada por um Buster Call da Marinha! 💥',
    'foi engolida por um Rei dos Mares gigante! 🐉',
    'caiu em uma tempestade de raios da Grand Line! ⛈️',
    'foi emboscada por navios de guerra! ⚓',
    'entrou em um redemoinho mortal! 🌀'
];

function sanitizeKey(str) {
    return String(str ?? '').replace(/[.#$[\]/%]/g, '_');
}

function rotaUrl(chatJid, subPath = '') {
    const base = `${FIREBASE_URL}/minigames/rota/${sanitizeKey(chatJid)}`;
    return subPath ? `${base}/${subPath}.json` : `${base}.json`;
}

function limparTimer(chatJid) {
    if (timersRota[chatJid]) {
        clearTimeout(timersRota[chatJid]);
        delete timersRota[chatJid];
    }
}

async function lerJogo(chatJid) {
    try {
        const res = await axios.get(rotaUrl(chatJid));
        return res.data || null;
    } catch (e) {
        return null;
    }
}

async function obterMencoesGrupo(sock, groupJid) {
    try {
        const groupMetadata = await sock.groupMetadata(groupJid);
        return groupMetadata.participants.map(p => p.id);
    } catch (e) {
        return [];
    }
}

// Pré-sorteia as 7 rotas letais e seus eventos
function gerarRotasPerigosas() {
    const lista = [];
    for (let i = 0; i < MAX_RODADAS; i++) {
        lista.push({
            rota: LISTA_ROTAS[Math.floor(Math.random() * LISTA_ROTAS.length)],
            evento: EVENTOS_PERIGO[Math.floor(Math.random() * EVENTOS_PERIGO.length)]
        });
    }
    return lista;
}

function parseRota(arg) {
    const limpo = arg.trim().toLowerCase();
    if (limpo === 'norte' || limpo === '1') return 'norte';
    if (limpo === 'sul'   || limpo === '2') return 'sul';
    if (limpo === 'leste' || limpo === '3') return 'leste';
    if (limpo === 'oeste' || limpo === '4') return 'oeste';
    return null;
}

async function iniciarRodada(chatJid, sock) {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    // Limpa escolhas da rodada anterior no Firebase e libera jogadas
    await axios.delete(rotaUrl(chatJid, 'escolhasRodada')).catch(() => {});
    await axios.patch(rotaUrl(chatJid), { aguardandoInicio: false });

    const vivos = jogo.vivos || {};
    const avisoEntrada = jogo.rodadaAtual === 1
        ? `📢 *Inscrições abertas!* Escolha sua rota agora para entrar na viagem.`
        : `⛵ *Sobreviventes atuais:* ${Object.keys(vivos).length} (quem não escolher a tempo fica à deriva!)`;

    const msgRodada =
        `🌊 *ROTA MARÍTIMA — RODADA ${jogo.rodadaAtual}/${MAX_RODADAS}* 🌊\n\n` +
        `${avisoEntrada}\n\n` +
        `1️⃣ *Norte* ➔ \`!ir norte\` (ou \`!ir 1\`)\n` +
        `2️⃣ *Sul* ➔ \`!ir sul\` (ou \`!ir 2\`)\n` +
        `3️⃣ *Leste* ➔ \`!ir leste\` (ou \`!ir 3\`)\n` +
        `4️⃣ *Oeste* ➔ \`!ir oeste\` (ou \`!ir 4\`)\n\n` +
        `⏳ *Tempo da rodada:* 1 minuto!`;

    await sock.sendMessage(chatJid, { text: msgRodada });

    limparTimer(chatJid);

    timersRota[chatJid] = setTimeout(async () => {
        await encerrarRodada(chatJid, sock);
    }, TEMPO_RODADA_MS);
}

async function encerrarRodada(chatJid, sock) {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    const vivos = jogo.vivos || {};
    const eliminados = jogo.eliminados || {};
    const escolhasRodada = jogo.escolhasRodada || {};
    const mentionJids = jogo.mentionJids || {};

    if (jogo.rodadaAtual === 1 && Object.keys(vivos).length === 0) {
        return await finalizarRota(chatJid, sock, 'sem_jogadores');
    }

    // Lê a rota letal pré-sorteada no Firebase para esta rodada
    const sorteioRodada = (jogo.rotasPerigosas || [])[jogo.rodadaAtual - 1] || {
        rota: LISTA_ROTAS[0],
        evento: EVENTOS_PERIGO[0]
    };
    const rotaPerigosa = sorteioRodada.rota;
    const evento = sorteioRodada.evento;
    const infoRota = ROTAS[rotaPerigosa];

    const eliminadosAgora = [];
    const eliminadosDeriva = [];

    for (const senderId of Object.keys(vivos)) {
        const escolha = escolhasRodada[senderId];

        if (!escolha) {
            delete vivos[senderId];
            eliminados[senderId] = true;
            eliminadosDeriva.push(senderId);
        } else if (escolha === rotaPerigosa) {
            delete vivos[senderId];
            eliminados[senderId] = true;
            eliminadosAgora.push(senderId);
        }
    }

    // Atualiza vivos e eliminados no Firebase
    await axios.patch(rotaUrl(chatJid), {
        vivos,
        eliminados
    });

    let textoResultado =
        `💥 *RESULTADO DA RODADA ${jogo.rodadaAtual}/${MAX_RODADAS}* 💥\n\n` +
        `A rota *${infoRota.emoji} ${infoRota.nome.toUpperCase()}* ${evento}\n\n`;

    const mentions = [];

    if (eliminadosAgora.length > 0) {
        textoResultado += `💀 *Naufragaram na rota ${infoRota.nome}:*\n`;
        for (const id of eliminadosAgora) {
            textoResultado += `• @${id}\n`;
            if (mentionJids[id]) mentions.push(mentionJids[id]);
        }
        textoResultado += `\n`;
    } else {
        textoResultado += `🍀 Ninguém foi pela rota *${infoRota.nome}*!\n\n`;
    }

    if (eliminadosDeriva.length > 0) {
        textoResultado += `⏳ *Ficaram à deriva (não escolheram a tempo):*\n`;
        for (const id of eliminadosDeriva) {
            textoResultado += `• @${id}\n`;
            if (mentionJids[id]) mentions.push(mentionJids[id]);
        }
        textoResultado += `\n`;
    }

    const totalVivos = Object.keys(vivos).length;
    textoResultado += `⛵ *Sobreviventes restantes:* ${totalVivos}`;

    await sock.sendMessage(chatJid, { text: textoResultado.trim(), mentions });

    if (totalVivos === 0) {
        return await finalizarRota(chatJid, sock, 'todos_eliminados');
    }

    if (jogo.rodadaAtual >= MAX_RODADAS) {
        return await finalizarRota(chatJid, sock, 'vitoria');
    }

    await axios.patch(rotaUrl(chatJid), { rodadaAtual: jogo.rodadaAtual + 1 });

    limparTimer(chatJid);
    timersRota[chatJid] = setTimeout(() => {
        iniciarRodada(chatJid, sock);
    }, 4000);
}

async function finalizarRota(chatJid, sock, motivo = '') {
    const destinoJogo = chatJid || GRUPO_QUIZ_JID;
    const jogo = await lerJogo(destinoJogo);
    if (!jogo || !jogo.ativo) return;

    limparTimer(destinoJogo);
    await axios.patch(rotaUrl(destinoJogo), { ativo: false });

    let motivoTxt = '🏁 A viagem chegou ao fim!';
    if (motivo === 'vitoria') {
        motivoTxt = `🎉 As ${MAX_RODADAS} rodadas foram concluídas!`;
    } else if (motivo === 'todos_eliminados') {
        motivoTxt = '💀 Todos os navios naufragaram antes de chegar ao destino!';
    } else if (motivo === 'sem_jogadores') {
        motivoTxt = '💨 Nenhum pirata embarcou na Rodada 1.';
    } else if (motivo === 'manual') {
        motivoTxt = '🛑 A Rota Marítima foi encerrada manualmente.';
    }

    let textoFinal = `🌊 *ROTA MARÍTIMA ENCERRADA!* 🌊\n${motivoTxt}\n\n`;

    const sobreviventes = Object.keys(jogo.vivos || {});

    if (motivo !== 'vitoria' || sobreviventes.length === 0) {
        textoFinal += `🏆 *LISTA DE RECOMPENSAS:*\nNinguém levou o baú desta vez!`;
    } else {
        const premioPorJogador = Math.floor(PREMIO_TOTAL / sobreviventes.length);
        textoFinal += `🏆 *SOBREVIVENTES (Baú: ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')}):*\n`;

        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            for (const senderId of sobreviventes) {
                const playerUid = Object.keys(playersData).find(u =>
                    String(playersData[u]?.number?.LID || '').trim() === senderId ||
                    String(playersData[u]?.number?.n || '').trim() === senderId
                );

                let nomePlayer = `@${senderId}`;

                if (playerUid) {
                    nomePlayer = playersData[playerUid]?.character?.charName || playersData[playerUid]?.nome || 'Lutador';
                    const saldoAtual = playersData[playerUid]?.info?.saldo || 0;
                    await axios.patch(`${FIREBASE_URL}/players/${playerUid}/info.json`, {
                        saldo: saldoAtual + premioPorJogador
                    });
                }

                textoFinal += `⛵ *${nomePlayer}:* +฿ ${premioPorJogador.toLocaleString('pt-BR')}\n`;
            }
        } catch (e) {
            console.error('Erro ao premiar Rota Marítima:', e.message);
            textoFinal += `\n⚠️ Ocorreu um erro ao salvar parte das recompensas no banco.`;
        }
    }

    await sock.sendMessage(destinoJogo, { text: textoFinal.trim() });
    await axios.delete(rotaUrl(destinoJogo)).catch(() => {});
}

async function dispararRotaNoGrupo(chatJid, sock) {
    const destinoJogo = GRUPO_QUIZ_JID || chatJid;
    const chatRetorno = chatJid || destinoJogo;

    const existente = await lerJogo(destinoJogo);
    if (existente && existente.ativo) {
        await sock.sendMessage(chatRetorno, { text: '⚠️ Já existe uma Rota Marítima em andamento ou agendada!' });
        return;
    }

    // Monta e salva as 7 rotas letais + estado inicial no Firebase
    await axios.put(rotaUrl(destinoJogo), {
        ativo: true,
        aguardandoInicio: true,
        rodadaAtual: 1,
        rotasPerigosas: gerarRotasPerigosas(),
        vivos: {},
        eliminados: {},
        escolhasRodada: {},
        mentionJids: {}
    });

    // 1ª MENSAGEM — Sempre enviada no GRUPO_AVISOS (10 minutos antes)
    const msgAviso =
        `🌊 *— ROTA MARÍTIMA —* 🌊\n\n` +
        `⏰️ A Rota Marítima vai começar em 10 minutos!\n\n` +
        `> Baú Final: ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')}\n` +
        `> Rodadas: ${MAX_RODADAS} (1 min cada)\n\n` +
        `1. Escolha entre *Norte*, *Sul*, *Leste* ou *Oeste* usando *!ir* (ex: !ir norte ou !ir 1).\n` +
        `2. A cada rodada, uma rota é destruída e quem escolheu ela (ou não respondeu a tempo) naufraga.\n` +
        `3. Só pode continuar nas próximas rodadas quem embarcar desde a Rodada 1.\n` +
        `4. O baú de ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')} será dividido igualmente entre os sobreviventes.\n\n` +
        `@todos`;

    if (GRUPO_AVISOS) {
        const mentionsAvisos = await obterMencoesGrupo(sock, GRUPO_AVISOS);
        await sock.sendMessage(GRUPO_AVISOS, { text: msgAviso, mentions: mentionsAvisos });
    }

    // Aguarda 10 minutos para enviar a 2ª mensagem no grupo do minigame
    limparTimer(destinoJogo);
    timersRota[destinoJogo] = setTimeout(async () => {
        const estadoAtual = await lerJogo(destinoJogo);
        if (!estadoAtual || !estadoAtual.ativo) return;

        const mentionsJogo = await obterMencoesGrupo(sock, destinoJogo);
        const msgInicio =
            `🌊 — ROTA MARÍTIMA — 🌊\n\n` +
            `*ROTA MARÍTIMA INICIADA!* A 1ª rodada será enviada em instantes...\n\n` +
            `@todos`;

        await sock.sendMessage(destinoJogo, { text: msgInicio, mentions: mentionsJogo });

        timersRota[destinoJogo] = setTimeout(() => {
            iniciarRodada(destinoJogo, sock);
        }, 4000);
    }, TEMPO_AVISO_MS);
}

async function dispararRotaAdm(chatJid, sock) {
    const existente = await lerJogo(chatJid);
    if (existente && existente.ativo) {
        await sock.sendMessage(chatJid, { text: '⚠️ Já existe uma Rota Marítima em andamento neste grupo!' });
        return;
    }

    await axios.put(rotaUrl(chatJid), {
        ativo: true,
        aguardandoInicio: false,
        rodadaAtual: 1,
        rotasPerigosas: gerarRotasPerigosas(),
        vivos: {},
        eliminados: {},
        escolhasRodada: {},
        mentionJids: {}
    });

    await iniciarRodada(chatJid, sock);
}

async function handleRotaCommands(sock, m, text, from) {
    const cmd = text.trim().toLowerCase();
    const destinoJogo = GRUPO_QUIZ_JID || from;

    if (cmd === '!rota' || cmd === '!rotamaritima') {
        await dispararRotaNoGrupo(from, sock);
        return true;
    }

    if (cmd === '!rotaadm') {
        await dispararRotaAdm(from, sock);
        return true;
    }

    if (cmd === '!encerrarrota') {
        const jogoLocal = await lerJogo(from);
        if (jogoLocal && jogoLocal.ativo) {
            await finalizarRota(from, sock, 'manual');
            return true;
        }
        const jogo = await lerJogo(destinoJogo);
        if (jogo && jogo.ativo) {
            await finalizarRota(destinoJogo, sock, 'manual');
            return true;
        }
        return false;
    }

    if (cmd.startsWith('!ir')) {
        const jogo = await lerJogo(from);
        if (!jogo || !jogo.ativo || jogo.aguardandoInicio) return false;

        const senderId = obterJidEfetivo(m, from);
        const safeSender = sanitizeKey(senderId);
        const mentionJid = m.key.participant || m.key.remoteJid || from;

        const vivos = jogo.vivos || {};
        const eliminados = jogo.eliminados || {};
        const escolhasRodada = jogo.escolhasRodada || {};

        if (eliminados[safeSender]) {
            await sock.sendMessage(from, {
                text: `💀 Seu navio já naufragou nesta viagem! Aguarde a próxima Rota Marítima.`
            }, { quoted: m });
            return true;
        }

        if (jogo.rodadaAtual > 1 && !vivos[safeSender]) {
            await sock.sendMessage(from, {
                text: `🚫 A viagem já partiu! Só pode continuar quem embarcou desde a *Rodada 1*.`
            }, { quoted: m });
            return true;
        }

        if (escolhasRodada[safeSender]) {
            const rotaAtual = ROTAS[escolhasRodada[safeSender]];
            await sock.sendMessage(from, {
                text: `⏳ Você já escolheu a rota *${rotaAtual.emoji} ${rotaAtual.nome}* na Rodada ${jogo.rodadaAtual}! Aguarde o fim do tempo.`
            }, { quoted: m });
            return true;
        }

        const arg = text.slice(3).trim();
        const rotaEscolhida = parseRota(arg);

        if (!rotaEscolhida) {
            await sock.sendMessage(from, {
                text: `❌ Rota inválida! Use *!ir norte*, *!ir sul*, *!ir leste* ou *!ir oeste* (ou *!ir 1*, *2*, *3*, *4*).`
            }, { quoted: m });
            return true;
        }

        const patch = {
            [`mentionJids/${safeSender}`]: mentionJid,
            [`escolhasRodada/${safeSender}`]: rotaEscolhida
        };
        if (jogo.rodadaAtual === 1) {
            patch[`vivos/${safeSender}`] = true;
        }

        await axios.patch(rotaUrl(from), patch);

        const infoRota = ROTAS[rotaEscolhida];
        await sock.sendMessage(from, {
            text: `✅ @${senderId} definiu o curso para o *${infoRota.emoji} ${infoRota.nome}*!`,
            mentions: [mentionJid]
        }, { quoted: m });

        return true;
    }

    return false;
}

module.exports = { handleRotaCommands, dispararRotaNoGrupo };
