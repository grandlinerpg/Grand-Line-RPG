const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');

const jogosRota = {};

// Configurações do minigame
const MAX_RODADAS = 7;
const TEMPO_RODADA_MS = 60000; // 1 minuto por rodada
const PREMIO_TOTAL = 100000;   // Baú dividido entre os sobreviventes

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

// Normaliza o comando do jogador (aceita nome ou número 1, 2, 3, 4)
function parseRota(arg) {
    const limpo = arg.trim().toLowerCase();
    if (limpo === 'norte' || limpo === '1') return 'norte';
    if (limpo === 'sul'   || limpo === '2') return 'sul';
    if (limpo === 'leste' || limpo === '3') return 'leste';
    if (limpo === 'oeste' || limpo === '4') return 'oeste';
    return null;
}

// Inicia uma rodada de 1 minuto
async function iniciarRodada(chatJid, sock) {
    const jogo = jogosRota[chatJid];
    if (!jogo || !jogo.ativo) return;

    jogo.escolhasRodada = {}; // { senderId: 'norte' | 'sul' | 'leste' | 'oeste' }

    const avisoEntrada = jogo.rodadaAtual === 1
        ? `📢 *Inscrições abertas!* Escolha sua rota agora para entrar na viagem.`
        : `⛵ *Sobreviventes atuais:* ${jogo.vivos.size} (quem não escolher a tempo fica à deriva!)`;

    const msgRodada =
        `🌊 *ROTA MARÍTIMA — RODADA ${jogo.rodadaAtual}/${MAX_RODADAS}* 🌊\n\n` +
        `${avisoEntrada}\n\n` +
        `1️⃣ *Norte* ➔ \`!ir norte\` (ou \`!ir 1\`)\n` +
        `2️⃣ *Sul* ➔ \`!ir sul\` (ou \`!ir 2\`)\n` +
        `3️⃣ *Leste* ➔ \`!ir leste\` (ou \`!ir 3\`)\n` +
        `4️⃣ *Oeste* ➔ \`!ir oeste\` (ou \`!ir 4\`)\n\n` +
        `⏳ *Tempo da rodada:* 1 minuto!`;

    await sock.sendMessage(chatJid, { text: msgRodada });

    if (jogo.timerRodada) clearTimeout(jogo.timerRodada);

    jogo.timerRodada = setTimeout(async () => {
        await encerrarRodada(chatJid, sock);
    }, TEMPO_RODADA_MS);
}

// Avalia o resultado da rodada atual
async function encerrarRodada(chatJid, sock) {
    const jogo = jogosRota[chatJid];
    if (!jogo || !jogo.ativo) return;

    // Se ninguém entrou na Rodada 1, encerra logo
    if (jogo.rodadaAtual === 1 && jogo.vivos.size === 0) {
        return await finalizarRota(chatJid, sock, 'sem_jogadores');
    }

    // Sorteia a rota que será atacada
    const rotaPerigosa = LISTA_ROTAS[Math.floor(Math.random() * LISTA_ROTAS.length)];
    const evento = EVENTOS_PERIGO[Math.floor(Math.random() * EVENTOS_PERIGO.length)];
    const infoRota = ROTAS[rotaPerigosa];

    const eliminadosAgora = [];
    const eliminadosDeriva = [];

    for (const senderId of [...jogo.vivos]) {
        const escolha = jogo.escolhasRodada[senderId];

        if (!escolha) {
            // Não escolheu a tempo (só acontece da rodada 2 em diante)
            jogo.vivos.delete(senderId);
            jogo.eliminados.add(senderId);
            eliminadosDeriva.push(senderId);
        } else if (escolha === rotaPerigosa) {
            jogo.vivos.delete(senderId);
            jogo.eliminados.add(senderId);
            eliminadosAgora.push(senderId);
        }
    }

    let textoResultado =
        `💥 *RESULTADO DA RODADA ${jogo.rodadaAtual}/${MAX_RODADAS}* 💥\n\n` +
        `A rota *${infoRota.emoji} ${infoRota.nome.toUpperCase()}* ${evento}\n\n`;

    const mentions = [];

    if (eliminadosAgora.length > 0) {
        textoResultado += `💀 *Naufragaram na rota ${infoRota.nome}:*\n`;
        for (const id of eliminadosAgora) {
            textoResultado += `• @${id}\n`;
            if (jogo.mentionJids[id]) mentions.push(jogo.mentionJids[id]);
        }
        textoResultado += `\n`;
    } else {
        textoResultado += `🍀 Ninguém foi pela rota *${infoRota.nome}*!\n\n`;
    }

    if (eliminadosDeriva.length > 0) {
        textoResultado += `⏳ *Ficaram à deriva (não escolheram a tempo):*\n`;
        for (const id of eliminadosDeriva) {
            textoResultado += `• @${id}\n`;
            if (jogo.mentionJids[id]) mentions.push(jogo.mentionJids[id]);
        }
        textoResultado += `\n`;
    }

    textoResultado += `⛵ *Sobreviventes restantes:* ${jogo.vivos.size}`;

    await sock.sendMessage(chatJid, { text: textoResultado.trim(), mentions });

    // Verifica condições de fim de jogo
    if (jogo.vivos.size === 0) {
        return await finalizarRota(chatJid, sock, 'todos_eliminados');
    }

    if (jogo.rodadaAtual >= MAX_RODADAS) {
        return await finalizarRota(chatJid, sock, 'vitoria');
    }

    // Próxima rodada após 4 segundos para o pessoal ler o resultado
    jogo.rodadaAtual++;
    jogo.timerRodada = setTimeout(() => {
        iniciarRodada(chatJid, sock);
    }, 4000);
}

// Encerra o minigame e distribui o prêmio no Firebase
async function finalizarRota(chatJid, sock, motivo = '') {
    const jogo = jogosRota[chatJid];
    if (!jogo || !jogo.ativo) return;

    jogo.ativo = false;
    if (jogo.timerRodada) clearTimeout(jogo.timerRodada);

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

    const sobreviventes = [...jogo.vivos];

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

    await sock.sendMessage(chatJid, { text: textoFinal.trim() });
    delete jogosRota[chatJid];
}

// Inicia uma nova partida no grupo
async function dispararRotaNoGrupo(chatJid, sock) {
    if (jogosRota[chatJid] && jogosRota[chatJid].ativo) {
        await sock.sendMessage(chatJid, { text: '⚠️ Já existe uma Rota Marítima em andamento neste grupo!' });
        return;
    }

    jogosRota[chatJid] = {
        ativo: true,
        rodadaAtual: 1,
        vivos: new Set(),
        eliminados: new Set(),
        escolhasRodada: {},
        mentionJids: {}, // { senderId: jidCompleto }
        timerRodada: null
    };

    let mentions = [];
    try {
        const groupMetadata = await sock.groupMetadata(chatJid);
        mentions = groupMetadata.participants.map(p => p.id);
    } catch (e) {}

    const msgInicio =
        `🌊 *ROTA MARÍTIMA INICIADA!* 🌊\n\n` +
        `💰 *Baú Final:* ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')} (dividido entre os sobreviventes)\n` +
        `⏱️ *Regras:* ${MAX_RODADAS} rodadas de 1 minuto • Escolha entre *Norte*, *Sul*, *Leste* ou *Oeste*\n` +
        `⚠️ *Atenção:* Só continua nas próximas rodadas quem participar desde a *Rodada 1*!\n\n` +
        `📢 @todos Preparem os navios, a 1ª rodada começa em instantes!`;

    await sock.sendMessage(chatJid, { text: msgInicio, mentions });

    setTimeout(() => {
        iniciarRodada(chatJid, sock);
    }, 4000);
}

// Handler de comandos para plugar no index.js
async function handleRotaCommands(sock, m, text, from) {
    const cmd = text.trim().toLowerCase();

    if (cmd === '!iniciarrota' || cmd === '!rotamaritima') {
        await dispararRotaNoGrupo(from, sock);
        return true;
    }

    if (cmd === '!encerrarrota') {
        if (jogosRota[from] && jogosRota[from].ativo) {
            await finalizarRota(from, sock, 'manual');
            return true;
        }
        return false;
    }

    if (cmd.startsWith('!ir')) {
        const jogo = jogosRota[from];
        if (!jogo || !jogo.ativo) return false;

        const senderId = obterJidEfetivo(m, from);
        const mentionJid = m.key.participant || m.key.remoteJid || from;

        // Verifica se já foi eliminado
        if (jogo.eliminados.has(senderId)) {
            await sock.sendMessage(from, {
                text: `💀 Seu navio já naufragou nesta viagem! Aguarde a próxima Rota Marítima.`
            }, { quoted: m });
            return true;
        }

        // Da rodada 2 em diante, bloqueia quem não participou desde a rodada 1
        if (jogo.rodadaAtual > 1 && !jogo.vivos.has(senderId)) {
            await sock.sendMessage(from, {
                text: `🚫 A viagem já partiu! Só pode continuar quem embarcou desde a *Rodada 1*.`
            }, { quoted: m });
            return true;
        }

        // Verifica se já escolheu nesta rodada
        if (jogo.escolhasRodada[senderId]) {
            const rotaAtual = ROTAS[jogo.escolhasRodada[senderId]];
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

        // Registra o jogador na Rodada 1 e salva a escolha
        if (jogo.rodadaAtual === 1) {
            jogo.vivos.add(senderId);
        }
        jogo.mentionJids[senderId] = mentionJid;
        jogo.escolhasRodada[senderId] = rotaEscolhida;

        const infoRota = ROTAS[rotaEscolhida];
        await sock.sendMessage(from, {
            text: `✅ @${senderId} definiu o curso para o *${infoRota.emoji} ${infoRota.nome}*!`,
            mentions: [mentionJid]
        }, { quoted: m });

        return true;
    }

    return false;
}

module.exports = { handleRotaCommands, dispararRotaNoGrupo, jogosRota };
