const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo, GRUPO_AVISOS, GRUPO_QUIZ_JID } = require('../index');

// Apenas os timers ficam na RAM
const timersQuiz = {};

// 10 minutos em milissegundos
const TEMPO_AVISO_MS = 10 * 60 * 1000;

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

async function obterMencoesGrupo(sock, groupJid) {
    try {
        const groupMetadata = await sock.groupMetadata(groupJid);
        return groupMetadata.participants.map(p => p.id);
    } catch (e) {
        return [];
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
        text: `❓ *PERGUNTA (${indice + 1}/${perguntas.length}):*\n\n${q.pergunta || q.titulo}${textoOpcoes}`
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
    const destinoQuiz = GRUPO_QUIZ_JID || chatJid;
    const jogo = await lerJogo(destinoQuiz);
    if (!jogo || !jogo.ativo) return;

    limparTimer(destinoQuiz);
    await axios.patch(quizUrl(destinoQuiz), { ativo: false });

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

    await sock.sendMessage(destinoQuiz, { text: textoFinal.trim() });
    await axios.delete(quizUrl(destinoQuiz)).catch(() => {});
}

async function dispararQuizNoGrupo(chatJid, sock) {
    const destinoQuiz = GRUPO_QUIZ_JID || chatJid;
    const chatRetorno = chatJid || destinoQuiz;

    const existente = await lerJogo(destinoQuiz);
    if (existente && existente.ativo) {
        await sock.sendMessage(chatRetorno, { text: '⚠️ Já existe um Quiz em andamento ou agendado!' });
        return;
    }

    try {
        const quizRes = await axios.get(`${FIREBASE_URL}/quiz.json`);
        const quizObj = quizRes.data;

        if (!quizObj) {
            await sock.sendMessage(chatRetorno, { text: '❌ Nenhuma pergunta cadastrada no banco de dados!' });
            return;
        }

        let listaPerguntas = Array.isArray(quizObj) ? quizObj : Object.values(quizObj);
        listaPerguntas = listaPerguntas.filter(q => q && (q.pergunta || q.titulo));

        if (listaPerguntas.length === 0) {
            await sock.sendMessage(chatRetorno, { text: '❌ Nenhuma pergunta válida encontrada!' });
            return;
        }

        for (let i = listaPerguntas.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [listaPerguntas[i], listaPerguntas[j]] = [listaPerguntas[j], listaPerguntas[i]];
        }

        const QTD_PERGUNTAS = Math.min(30, listaPerguntas.length);
        const perguntasSorteadas = listaPerguntas.slice(0, QTD_PERGUNTAS);
        const PREMIO_TOTAL = 30000;

        // Salva no Firebase sempre vinculado ao GRUPO_QUIZ
        await axios.put(quizUrl(destinoQuiz), {
            ativo: true,
            respondida: true,
            perguntaAtual: 0,
            premioTotal: PREMIO_TOTAL,
            perguntas: perguntasSorteadas,
            pontos: {}
        });

        // 1ª MENSAGEM — Sempre enviada no GRUPO_AVISOS (10 minutos antes)
        const msgAviso =
            `🏴‍☠️ *— QUIZ DA GRAND LINE —* 🏴‍☠️\n\n` +
            `⏰️ O Quiz da Grand Line vai começar em 10 minutos!\n\n` +
            `> Total de Perguntas: ${QTD_PERGUNTAS}\n` +
            `> Prêmio Total: ฿ ${PREMIO_TOTAL.toLocaleString('pt-BR')}\n\n\n` +
            `1. Você tem 30 segundos para responder cada uma.\n` +
            `2. Quem enviar a resposta correta primeiro leva o ponto.\n` +
            `3. Não precisa se preocupar com acentos ou letras maiúsculas.\n` +
            `4. O prêmio será dividido proporcionalmente pelos acertos.\n\n` +
            `@todos`;

        if (GRUPO_AVISOS) {
            const mentionsAvisos = await obterMencoesGrupo(sock, GRUPO_AVISOS);
            await sock.sendMessage(GRUPO_AVISOS, { text: msgAviso, mentions: mentionsAvisos });
        }

        // Aguarda 10 minutos para enviar a 2ª mensagem no GRUPO_QUIZ
        limparTimer(destinoQuiz);
        timersQuiz[destinoQuiz] = setTimeout(async () => {
            const estadoAtual = await lerJogo(destinoQuiz);
            if (!estadoAtual || !estadoAtual.ativo) return;

            const mentionsQuiz = await obterMencoesGrupo(sock, destinoQuiz);
            const msgInicio =
                `🏴‍☠️ — QUIZ DA GRAND LINE — 🏴‍☠️\n\n` +
                `*QUIZ INICIADO!* A primeira pergunta será enviada em instantes...\n\n` +
                `@todos`;

            await sock.sendMessage(destinoQuiz, { text: msgInicio, mentions: mentionsQuiz });

            timersQuiz[destinoQuiz] = setTimeout(() => {
                enviarProximaPergunta(destinoQuiz, sock);
            }, 5000);
        }, TEMPO_AVISO_MS);
    } catch (err) {
        console.error('Erro ao disparar quiz:', err.message);
    }
}

async function handleQuizCommands(sock, m, text, from) {
    const cmd = text.trim().toLowerCase();
    const destinoQuiz = GRUPO_QUIZ_JID || from;

    if (cmd === '!iniciarquiz') {
        await dispararQuizNoGrupo(from, sock);
        return true;
    }

    if (cmd === '!encerrarquiz') {
        const jogo = await lerJogo(destinoQuiz);
        if (jogo && jogo.ativo) {
            await finalizarQuiz(destinoQuiz, sock, 'manual');
            return true;
        }
        return false;
    }

    // Só contabiliza respostas enviadas dentro do grupo do Quiz
    if (from !== destinoQuiz) return false;

    const jogo = await lerJogo(destinoQuiz);
    if (jogo && jogo.ativo && !jogo.respondida) {
        const perguntas = jogo.perguntas || [];
        const indice = jogo.perguntaAtual || 0;
        const qAtual = perguntas[indice];

        if (!qAtual) return false;

        const respostaCerta = obterRespostaCorreta(qAtual);
        const respUsuarioNorm = normalizarTexto(text);
        const respCertaNorm = normalizarTexto(respostaCerta);

        if (respCertaNorm && respUsuarioNorm === respCertaNorm) {
            limparTimer(destinoQuiz);

            const senderId = obterJidEfetivo(m, from);
            const pontos = jogo.pontos || {};
            pontos[senderId] = (pontos[senderId] || 0) + 1;

            await axios.patch(quizUrl(destinoQuiz), {
                respondida: true,
                perguntaAtual: indice + 1,
                [`pontos/${sanitizeKey(senderId)}`]: pontos[senderId]
            });

            const tabelaPontos = await gerarTabelaPontuacao(pontos);
            const msgAcerto = `🎉 *RESPOSTA CORRETA!* @${senderId} acertou!\n\n${tabelaPontos}`;

            await sock.sendMessage(destinoQuiz, {
                text: msgAcerto,
                mentions: [m.key.participant || m.key.remoteJid || from]
            }, { quoted: m });

            timersQuiz[destinoQuiz] = setTimeout(() => enviarProximaPergunta(destinoQuiz, sock), 3000);
            return true;
        }
    }

    return false;
}

module.exports = { handleQuizCommands, dispararQuizNoGrupo };
