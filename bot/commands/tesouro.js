const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');

// Apenas os timers ficam na RAM
const timersTesouro = {};

const LINHAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const EMOJIS_LINHAS = ['🇦', '🇧', '🇨', '🇩', '🇪', '🇫', '🇬', '🇭'];
const TOTAL_COLUNAS = 8;
const TOTAL_CASAS = LINHAS.length * TOTAL_COLUNAS;

const QTD_TESOUROS = 20;
const QTD_BOMBAS = 12;
const VALOR_TESOURO = 10000;
const MAX_RODADAS = 10;
const TEMPO_RODADA_MS = 60000;

function sanitizeKey(str) {
    return String(str ?? '').replace(/[.#$[\]/%]/g, '_');
}

function tesouroUrl(chatJid, subPath = '') {
    const base = `${FIREBASE_URL}/minigames/tesouro/${sanitizeKey(chatJid)}`;
    return subPath ? `${base}/${subPath}.json` : `${base}.json`;
}

function limparTimer(chatJid) {
    if (timersTesouro[chatJid]) {
        clearTimeout(timersTesouro[chatJid]);
        delete timersTesouro[chatJid];
    }
}

async function lerJogo(chatJid) {
    try {
        const res = await axios.get(tesouroUrl(chatJid));
        return res.data || null;
    } catch (e) {
        return null;
    }
}

function criarTabuleiro() {
    const itens = [];
    for (let i = 0; i < QTD_TESOUROS; i++) itens.push('tesouro');
    for (let i = 0; i < QTD_BOMBAS; i++) itens.push('bomba');
    while (itens.length < TOTAL_CASAS) itens.push('vazio');

    for (let i = itens.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [itens[i], itens[j]] = [itens[j], itens[i]];
    }

    const matriz = [];
    let idx = 0;
    for (let l = 0; l < LINHAS.length; l++) {
        const linha = [];
        for (let c = 0; c < TOTAL_COLUNAS; c++) {
            linha.push({
                tipo: itens[idx++],
                aberta: false
            });
        }
        matriz.push(linha);
    }

    return matriz;
}

function renderizarTabuleiro(tabuleiro) {
    let texto = '⬛1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣\n';

    for (let l = 0; l < LINHAS.length; l++) {
        texto += EMOJIS_LINHAS[l];
        for (let c = 0; c < TOTAL_COLUNAS; c++) {
            const casa = tabuleiro[l][c];
            if (!casa.aberta) {
                texto += '⬜';
            } else if (casa.tipo === 'tesouro') {
                texto += '💰';
            } else if (casa.tipo === 'bomba') {
                texto += '💣';
            } else {
                texto += '💨';
            }
        }
        texto += '\n';
    }

    return texto.trim();
}

async function iniciarRodada(chatJid, sock) {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    // Reseta quem já jogou na rodada anterior no Firebase
    await axios.delete(tesouroUrl(chatJid, 'jogouNaRodada')).catch(() => {});

    const eliminados = jogo.eliminados || {};
    const tabuleiroTxt = renderizarTabuleiro(jogo.tabuleiro);
    const casasRestantes = TOTAL_CASAS - (jogo.casasAbertas || 0);

    const msgRodada =
        `🏴‍☠️ *CAÇA AO TESOURO — RODADA ${jogo.rodadaAtual}/${MAX_RODADAS}* 🏴‍☠️\n` +
        `💰 Tesouros restantes: ${jogo.tesourosRestantes} | ⬜ Casas: ${casasRestantes}/${TOTAL_CASAS}\n` +
        `💀 Eliminados: ${Object.keys(eliminados).length}\n\n` +
        `${tabuleiroTxt}\n\n` +
        `👉 Mande *!abrir A1* até *H8* (1 jogada por rodada)\n` +
        `⏳ *Tempo da rodada:* 1 minuto!`;

    await sock.sendMessage(chatJid, { text: msgRodada });

    limparTimer(chatJid);

    timersTesouro[chatJid] = setTimeout(async () => {
        const atual = await lerJogo(chatJid);
        if (!atual || !atual.ativo) return;

        if (atual.rodadaAtual >= MAX_RODADAS || (atual.casasAbertas || 0) >= TOTAL_CASAS) {
            return await finalizarTesouro(chatJid, sock, 'limite_rodadas');
        }

        await axios.patch(tesouroUrl(chatJid), { rodadaAtual: atual.rodadaAtual + 1 });
        await iniciarRodada(chatJid, sock);
    }, TEMPO_RODADA_MS);
}

async function finalizarTesouro(chatJid, sock, motivo = '') {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    limparTimer(chatJid);
    await axios.patch(tesouroUrl(chatJid), { ativo: false });

    let motivoTxt = '🏁 A caçada terminou!';
    if (motivo === 'todas_casas') {
        motivoTxt = '🗺️ Todos os quadrados do mapa foram abertos!';
    } else if (motivo === 'limite_rodadas') {
        motivoTxt = `⏰ As ${MAX_RODADAS} rodadas foram concluídas!`;
    } else if (motivo === 'manual') {
        motivoTxt = '🛑 A caçada foi encerrada manualmente.';
    }

    let textoFinal = `🏴‍☠️ *CAÇA AO TESOURO ENCERRADA!* 🏴‍☠️\n${motivoTxt}\n\n🏆 *LISTA DE RECOMPENSAS:*\n`;

    const tesourosPorJogador = jogo.tesourosPorJogador || {};
    const eliminados = jogo.eliminados || {};
    const participantes = Object.keys(tesourosPorJogador).filter(id => tesourosPorJogador[id] > 0);

    if (participantes.length === 0) {
        textoFinal += `Ninguém encontrou tesouros nesta partida! 💀`;
    } else {
        participantes.sort((a, b) => tesourosPorJogador[b] - tesourosPorJogador[a]);

        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            for (const senderId of participantes) {
                const qtdTesouros = tesourosPorJogador[senderId];
                const premioGanhado = qtdTesouros * VALOR_TESOURO;

                const playerUid = Object.keys(playersData).find(u =>
                    String(playersData[u]?.number?.LID || '').trim() === senderId ||
                    String(playersData[u]?.number?.n || '').trim() === senderId
                );

                let nomePlayer = `@${senderId}`;

                if (playerUid) {
                    nomePlayer = playersData[playerUid]?.character?.charName || playersData[playerUid]?.nome || 'Lutador';
                    const saldoAtual = playersData[playerUid]?.info?.saldo || 0;
                    await axios.patch(`${FIREBASE_URL}/players/${playerUid}/info.json`, {
                        saldo: saldoAtual + premioGanhado
                    });
                }

                const statusIcon = eliminados[senderId] ? '💀' : '👤';
                textoFinal += `${statusIcon} *${nomePlayer}:* ${qtdTesouros} tesouro(s) ➔ +฿ ${premioGanhado.toLocaleString('pt-BR')}\n`;
            }
        } catch (e) {
            console.error('Erro ao premiar Caça ao Tesouro:', e.message);
            textoFinal += `\n⚠️ Ocorreu um erro ao salvar parte das recompensas no banco.`;
        }
    }

    await sock.sendMessage(chatJid, { text: textoFinal.trim() });
    await axios.delete(tesouroUrl(chatJid)).catch(() => {});
}

async function dispararTesouroNoGrupo(chatJid, sock) {
    const existente = await lerJogo(chatJid);
    if (existente && existente.ativo) {
        await sock.sendMessage(chatJid, { text: '⚠️ Já existe uma Caça ao Tesouro em andamento neste grupo!' });
        return;
    }

    // Monta e salva todo o tabuleiro (bombas + tesouros) no Firebase
    await axios.put(tesouroUrl(chatJid), {
        ativo: true,
        tabuleiro: criarTabuleiro(),
        rodadaAtual: 1,
        casasAbertas: 0,
        tesourosRestantes: QTD_TESOUROS,
        tesourosPorJogador: {},
        jogouNaRodada: {},
        eliminados: {}
    });

    let mentions = [];
    try {
        const groupMetadata = await sock.groupMetadata(chatJid);
        mentions = groupMetadata.participants.map(p => p.id);
    } catch (e) {}

    const msgInicio =
        `🏴‍☠️ *CAÇA AO TESOURO INICIADA!* 🏴‍☠️\n\n` +
        `💰 *Tesouros escondidos:* ${QTD_TESOUROS} (฿ ${VALOR_TESOURO.toLocaleString('pt-BR')} cada)\n` +
        `💣 *Bombas:* ${QTD_BOMBAS} (quem explodir sai da partida, mas mantém o que já pegou)\n` +
        `⏱️ *Regras:* ${MAX_RODADAS} rodadas de 1 minuto • 1 quadrado por rodada\n\n` +
        `📢 @todos O mapa será enviado em instantes!`;

    await sock.sendMessage(chatJid, { text: msgInicio, mentions });

    limparTimer(chatJid);
    timersTesouro[chatJid] = setTimeout(() => {
        iniciarRodada(chatJid, sock);
    }, 4000);
}

async function handleTesouroCommands(sock, m, text, from) {
    const cmd = text.trim().toLowerCase();

    if (cmd === '!iniciartesouro' || cmd === '!tesouro') {
        await dispararTesouroNoGrupo(from, sock);
        return true;
    }

    if (cmd === '!encerrartesouro') {
        const jogo = await lerJogo(from);
        if (jogo && jogo.ativo) {
            await finalizarTesouro(from, sock, 'manual');
            return true;
        }
        return false;
    }

    if (cmd.startsWith('!abrir')) {
        const jogo = await lerJogo(from);
        if (!jogo || !jogo.ativo) return false;

        const senderId = obterJidEfetivo(m, from);
        const safeSender = sanitizeKey(senderId);
        const mentionJid = m.key.participant || m.key.remoteJid || from;

        const eliminados = jogo.eliminados || {};
        const jogouNaRodada = jogo.jogouNaRodada || {};
        const tesourosPorJogador = jogo.tesourosPorJogador || {};

        if (eliminados[safeSender]) {
            await sock.sendMessage(from, {
                text: `💀 Você já explodiu uma bomba e saiu desta partida! Seus tesouros coletados estão garantidos no final.`
            }, { quoted: m });
            return true;
        }

        if (jogouNaRodada[safeSender]) {
            await sock.sendMessage(from, {
                text: `⏳ Você já abriu um quadrado na *Rodada ${jogo.rodadaAtual}*! Aguarde a próxima rodada.`
            }, { quoted: m });
            return true;
        }

        const arg = text.slice(6).replace(/\s+/g, '').toUpperCase();
        const match = arg.match(/^([A-H])([1-8])$/);

        if (!match) {
            await sock.sendMessage(from, {
                text: `❌ Coordenada inválida! Use de *A1* até *H8* (exemplo: *!abrir C4*).`
            }, { quoted: m });
            return true;
        }

        const linhaIdx = LINHAS.indexOf(match[1]);
        const colIdx = parseInt(match[2], 10) - 1;
        const casa = jogo.tabuleiro[linhaIdx][colIdx];

        if (casa.aberta) {
            await sock.sendMessage(from, {
                text: `⚠️ O quadrado *${arg}* já foi aberto! Escolha outro.`
            }, { quoted: m });
            return true;
        }

        const novasCasasAbertas = (jogo.casasAbertas || 0) + 1;
        const patch = {
            [`tabuleiro/${linhaIdx}/${colIdx}/aberta`]: true,
            casasAbertas: novasCasasAbertas,
            [`jogouNaRodada/${safeSender}`]: true
        };

        let resposta = '';

        if (casa.tipo === 'tesouro') {
            const novoQtd = (tesourosPorJogador[safeSender] || 0) + 1;
            patch.tesourosRestantes = (jogo.tesourosRestantes || QTD_TESOUROS) - 1;
            patch[`tesourosPorJogador/${safeSender}`] = novoQtd;

            const totalJogador = novoQtd * VALOR_TESOURO;
            resposta =
                `💰 *TESOURO ENCONTRADO!* @${senderId} abriu *${arg}*!\n` +
                `➕ +฿ ${VALOR_TESOURO.toLocaleString('pt-BR')} *(Acumulado: ฿ ${totalJogador.toLocaleString('pt-BR')})*`;
        } else if (casa.tipo === 'bomba') {
            patch[`eliminados/${safeSender}`] = true;
            const acumulado = (tesourosPorJogador[safeSender] || 0) * VALOR_TESOURO;

            resposta =
                `💣 *BUM!!* @${senderId} abriu *${arg}* e pisou numa bomba!\n` +
                `💀 Você saiu da partida, mas mantém *฿ ${acumulado.toLocaleString('pt-BR')}* acumulados.`;
        } else {
            resposta = `💨 @${senderId} abriu *${arg}*... mas não tinha nada lá!`;
        }

        await axios.patch(tesouroUrl(from), patch);

        await sock.sendMessage(from, {
            text: resposta,
            mentions: [mentionJid]
        }, { quoted: m });

        if (novasCasasAbertas >= TOTAL_CASAS) {
            await finalizarTesouro(from, sock, 'todas_casas');
        }

        return true;
    }

    return false;
}

module.exports = { handleTesouroCommands, dispararTesouroNoGrupo };
