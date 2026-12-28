const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');

// Apenas os timers ficam na RAM
const timersQuiz = {};

function sanitizeKey(str) {
    return String(str ?? '').replace(/[.#$[\]/%]/g, '_');
}

function quizUrl(chatJid, subPath = '') {
    const base = `${FIREBASE_URL}/minigames/quiz/${sanitizeKey(chatJid)}`;
    return subPath ? `${base}/${subPath}.json` : `${base}.json`;
}

function limparTimer(chatJid) {
    if (timersQuiz[chatJid]) {
        clearTimeout(timersQuiz[chatJid]);
        delete timersQuiz[chatJid];
    }
}

function normalizarTexto(str) {
    if (!str) return '';
    return String(str)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function obterRespostaCorreta(q) {
    if (!q) return '';
    if (q.resposta !== undefined && q.resposta !== null) return String(q.resposta);
    if (q.correta !== undefined && q.correta !== null) return String(q.correta);
    if (q.opcaoCorreta !== undefined && q.opcaoCorreta !== null) return String(q.opcaoCorreta);
    return '';
}

async function lerJogo(chatJid) {
    try {
        const res = await axios.get(quizUrl(chatJid));
        return res.data || null;
    } catch (e) {
        return null;
    }
}

async function enviarProximaPergunta(chatJid, sock) {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    const perguntas = jogo.perguntas || [];
    const indice = jogo.perguntaAtual || 0;

    if (indice >= perguntas.length) {
        return await finalizarQuiz(chatJid, sock);
    }

    const q = perguntas[indice];
    await axios.patch(quizUrl(chatJid), { respondida: false });

    let textoOpcoes = '';
    if (Array.isArray(q.opcoes) && q.opcoes.length > 0) {
        textoOpcoes = '\n\n' + q.opcoes.map((opt, i) => `*${i + 1}.* ${opt}`).join('\n');
    } else if (typeof q.opcoes === 'object' && q.opcoes !== null) {
        textoOpcoes = '\n\n' + Object.entries(q.opcoes).map(([k, v]) => `*${k}:* ${v}`).join('\n');
    }

    await sock.sendMessage(chatJid, {
        text: `❓ *PERGUNTA (${indice + 1}/${perguntas.length}):*\n\n${q.pergunta || q.titulo}${textoOpcoes}\n\n⏳ *Tempo:* 30 segundos para responder!`
    });

    limparTimer(chatJid);

    timersQuiz[chatJid] = setTimeout(async () => {
        const estadoAtual = await lerJogo(chatJid);
        if (!estadoAtual || !estadoAtual.ativo || estadoAtual.respondida || estadoAtual.perguntaAtual !== indice) {
            return;
        }

        await axios.patch(quizUrl(chatJid), {
            respondida: true,
            perguntaAtual: indice + 1
        });

        const respExibicao = obterRespostaCorreta(q);
        await sock.sendMessage(chatJid, {
            text: `⏰ *TEMPO ESGOTADO!* Ninguém acertou a tempo.\n💡 *Resposta correta:* ${respExibicao}`
        });

        timersQuiz[chatJid] = setTimeout(() => enviarProximaPergunta(chatJid, sock), 3000);
    }, 30000);
}

async function gerarTabelaPontuacao(pontosObj) {
    const participantes = Object.keys(pontosObj || {});
    if (participantes.length === 0) return 'Ninguém pontuou ainda.';

    participantes.sort((a, b) => pontosObj[b] - pontosObj[a]);

    try {
        const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
        const playersData = playersRes.data || {};

        let tabela = `📊 *TABELA DE PONTUAÇÃO:*\n`;
        participantes.forEach((senderId, idx) => {
            const playerUid = Object.keys(playersData).find(u =>
                String(playersData[u]?.number?.LID || '').trim() === senderId ||
                String(playersData[u]?.number?.n || '').trim() === senderId
            );
            const nome = playerUid
                ? (playersData[playerUid]?.character?.charName || playersData[playerUid]?.nome || 'Lutador')
                : `@${senderId}`;
            tabela += `${idx + 1}º ${nome} — ${pontosObj[senderId]} Pt(s)\n`;
        });
        return tabela.trim();
    } catch (e) {
        return 'Erro ao carregar ranking.';
    }
}

async function finalizarQuiz(chatJid, sock, motivo = '') {
    const jogo = await lerJogo(chatJid);
    if (!jogo || !jogo.ativo) return;

    limparTimer(chatJid);
    await axios.patch(quizUrl(chatJid), { ativo: false });

    const motivoTxt = motivo === 'manual' ? '🛑 *O Quiz foi encerrado manualmente.*\n\n' : '';
    let textoFinal = `🏴‍☠️ *O QUIZ FOI ENCERRADO!* 🏴‍☠️\n${motivoTxt}🏆 *GANHADORES DA RODADA:*\n`;

    const pontos = jogo.pontos || {};
    const participantes = Object.keys(pontos);
    const totalPerguntas = (jogo.perguntas || []).length || 1;

    if (participantes.length === 0) {
        textoFinal += `Ninguém pontuou nesta rodada! 💀`;
    } else {
        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            for (const senderId of participantes) {
                const acertos = pontos[senderId];
                const premioGanhado = acertos * Math.floor((jogo.premioTotal || 30000) / totalPerguntas);

                const playerUid = Object.keys(playersData).find(u =>
                    String(playersData[u]?.number?.LID || '').trim() === senderId ||
                    String(playersData[u]?.number?.n || '').trim() === senderId
                );
                let nomePlayer = 'Lutador';

                if (playerUid) {
                    nomePlayer = playersData[playerUid]?.character?.charName || playersData[playerUid]?.nome || 'Lutador';
                    const saldoAtual = playersData[playerUid]?.info?.saldo || 0;
                    await axios.patch(`${FIREBASE_URL}/players/${playerUid}/info.json`, {
                        saldo: saldoAtual + premioGanhado
                    });
                }

                textoFinal += `👤 *${nomePlayer}:* ${acertos} acerto(s) ➔ +฿ ${premioGanhado.toLocaleString('pt-BR')}\n`;
            }
        } catch (e) {
            console.error('Erro ao premiar quiz:', e.message);
        }
    }

    await sock.sendMessage(chatJid, { text: textoFinal.trim() });
    await axios.delete(quizUrl(chatJid)).catch(() => {});
}

async function dispararQuizNoGrupo(chatJid, sock) {
    const existente = await lerJogo(chatJid);
    if (existente && existente.ativo) {
        await sock.sendMessage(chatJid, { text: '⚠️ Já existe um Quiz em andamento neste grupo!' });
        return;
    }

    try {
        const quizRes = await axios.get(`${FIREBASE_URL}/quiz.json`);
        const quizObj = quizRes.data;

        if (!quizObj) {
            await sock.sendMessage(chatJid, { text: '❌ Nenhuma pergunta cadastrada no banco de dados!' });
            return;
        }

        let listaPerguntas = Array.isArray(quizObj) ? quizObj : Object.values(quizObj);
        listaPerguntas = listaPerguntas.filter(q => q && (q.pergunta || q.titulo));

        if (listaPerguntas.length === 0) {
            await sock.sendMessage(chatJid, { text: '❌ Nenhuma pergunta válida encontrada!' });
            return;
        }

        for (let i = listaPerguntas.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [listaPerguntas[i], listaPerguntas[j]] = [listaPerguntas[j], listaPerguntas[i]];
        }

        const QTD_PERGUNTAS = Math.min(30, listaPerguntas.length);
        const perguntasSorteadas = listaPerguntas.slice(0, QTD_PERGUNTAS);
        const PREMIO_TOTAL = 30000;

        // Salva toda a partida + as 30 perguntas no Firebase
        await axios.put(quizUrl(chatJid), {
            ativo: true,
            respondida: false,
            perguntaAtual: 0,
            premioTotal: PREMIO_TOTAL,
            perguntas: perguntasSorteadas,
            pontos: {}
        });

        let mentions = [];
        try {
            const groupMetadata = await sock.groupMetadata(chatJid);
            mentions = groupMetadata.participants.map(p => p.id);
        } catch (e) {}

        const msgInicio =
            `⏰ *HORÁRIO DO QUIZ DIÁRIO!* ⏰\n\n` +
            `🏴‍☠️ *O QUIZ DA GRAND LINE COMEÇOU!*\n\n` +
            `🎯 *Total de Perguntas:* ${QTD_PERGUNTAS}\n` +
            `💰 *Prêmio Total:* ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')}\n\n` +
            `📢 @todos A primeira pergunta será enviada em instantes!`;

        await sock.sendMessage(chatJid, { text: msgInicio, mentions });

        limparTimer(chatJid);
        timersQuiz[chatJid] = setTimeout(() => {
            enviarProximaPergunta(chatJid, sock);
        }, 5000);
    } catch (err) {
        console.error('Erro ao disparar quiz:', err.message);
    }
}

async function handleQuizCommands(sock, m, text, from) {
    const cmd = text.trim().toLowerCase();

    if (cmd === '!iniciarquiz') {
        await dispararQuizNoGrupo(from, sock);
        return true;
    }

    if (cmd === '!encerrarquiz') {
        const jogo = await lerJogo(from);
        if (jogo && jogo.ativo) {
            await finalizarQuiz(from, sock, 'manual');
            return true;
        }
        return false;
    }

    const jogo = await lerJogo(from);
    if (jogo && jogo.ativo && !jogo.respondida) {
        const perguntas = jogo.perguntas || [];
        const indice = jogo.perguntaAtual || 0;
        const qAtual = perguntas[indice];

        if (!qAtual) return false;

        const respostaCerta = obterRespostaCorreta(qAtual);
        const respUsuarioNorm = normalizarTexto(text);
        const respCertaNorm = normalizarTexto(respostaCerta);

        if (respCertaNorm && respUsuarioNorm === respCertaNorm) {
            limparTimer(from);

            const senderId = obterJidEfetivo(m, from);
            const pontos = jogo.pontos || {};
            pontos[senderId] = (pontos[senderId] || 0) + 1;

            await axios.patch(quizUrl(from), {
                respondida: true,
                perguntaAtual: indice + 1,
                [`pontos/${sanitizeKey(senderId)}`]: pontos[senderId]
            });

            const tabelaPontos = await gerarTabelaPontuacao(pontos);
            const msgAcerto = `🎉 *RESPOSTA CORRETA!* @${senderId} acertou!\n\n${tabelaPontos}`;

            await sock.sendMessage(from, {
                text: msgAcerto,
                mentions: [m.key.participant || m.key.remoteJid || from]
            }, { quoted: m });

            timersQuiz[from] = setTimeout(() => enviarProximaPergunta(from, sock), 3000);
            return true;
        }
    }

    return false;
}

module.exports = { handleQuizCommands, dispararQuizNoGrupo };
