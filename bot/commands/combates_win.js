const axios = require('axios');
const {
    FIREBASE_URL,
    RECOMPENSA_ARENA_SALDO,
    RECOMPENSA_ARENA_EXP,
    obterTemporadaAtual,
    obterJidEfetivo
} = require('../index');

async function processarComandoWin(sock, m, from, deps) {
    const {
        obterArenaAtiva,
        limparId,
        buscarUidPlayer,
        limparTimersBatalha,
        resetarArenaAguardando
    } = deps;

    const bat = await obterArenaAtiva(from);
    if (!bat || bat.fase === 'aguardando') {
        return await sock.sendMessage(from, { text: '❌ Não há combate ativo neste grupo!' }, { quoted: m });
    }

    const senderId = obterJidEfetivo(m, from);
    const senderIdLimpo = limparId(senderId);
    const mentionedJid = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
    const targetId = mentionedJid ? limparId(mentionedJid) : null;

    let vencedorObj = null;
    let perdedorObj = null;

    const p1Num = limparId(bat.p1?.numero);
    const p1Lid = limparId(bat.p1?.lid);
    const p2Num = limparId(bat.p2?.numero);
    const p2Lid = limparId(bat.p2?.lid);

    if (targetId) {
        if (p1Num === targetId || p1Lid === targetId) { vencedorObj = bat.p1; perdedorObj = bat.p2; }
        else if (p2Num === targetId || p2Lid === targetId) { vencedorObj = bat.p2; perdedorObj = bat.p1; }
    }

    if (!vencedorObj) {
        if (p1Num === senderIdLimpo || p1Lid === senderIdLimpo) { vencedorObj = bat.p1; perdedorObj = bat.p2; }
        else if (p2Num === senderIdLimpo || p2Lid === senderIdLimpo) { vencedorObj = bat.p2; perdedorObj = bat.p1; }
    }

    if (!vencedorObj) {
        vencedorObj = bat[`p${bat.jogadorVez}`] || bat.p1;
        perdedorObj = (vencedorObj === bat.p1) ? bat.p2 : bat.p1;
    }

    const nomeVencedor = vencedorObj?.nome || 'Combatente Vencedor';

    if (bat.tipo === 'AMISTOSO') {
        const msgWinAmistoso = `🤝 *VITÓRIA NO COMBATE AMISTOSO!* 🤝\n\n` +
                               `O jogador *${nomeVencedor}* venceu o amistoso após ${bat.turnoAtual || 1} rodada${(bat.turnoAtual || 1) > 1 ? 's' : ''}!`;

        await sock.sendMessage(from, { text: msgWinAmistoso });

        limparTimersBatalha(bat);
        await resetarArenaAguardando(from, bat, sock);
        return true;
    }

    if (bat.tipo === 'ATIVIDADE' && bat.grupoOrigemAtividade) {
        try {
            const { registrarResultadoLutaAtividade } = require('./atividades_lutas');
            await registrarResultadoLutaAtividade(sock, bat.grupoOrigemAtividade, vencedorObj, perdedorObj);
        } catch (e) {
            console.error('Erro ao registrar atividade:', e.message);
        }

        const msgWin = `🏆 *VITÓRIA DECLARADA NO COMBATE DE ATIVIDADE!* 🏆\n\nO jogador *${nomeVencedor}* venceu a luta na arena!`;
        await sock.sendMessage(from, { text: msgWin });

        limparTimersBatalha(bat);
        await resetarArenaAguardando(from, bat, sock);
        return true;
    }

    if (bat.tipo === 'COLISEU') {
        try {
            const tempAtual = await obterTemporadaAtual();
            const [playersRes, coliseuRes] = await Promise.all([
                axios.get(`${FIREBASE_URL}/players.json`),
                axios.get(`${FIREBASE_URL}/coliseu/temporadas/temporada_${tempAtual}/jogadores.json`)
            ]);

            const playersData = playersRes.data || {};
            const coliseuData = coliseuRes.data || {};

            const uidVencedor = bat.p1?.uid && vencedorObj === bat.p1 ? bat.p1.uid : (bat.p2?.uid && vencedorObj === bat.p2 ? bat.p2.uid : buscarUidPlayer(playersData, vencedorObj?.numero || vencedorObj?.lid));
            const uidPerdedor = bat.p1?.uid && perdedorObj === bat.p1 ? bat.p1.uid : (bat.p2?.uid && perdedorObj === bat.p2 ? bat.p2.uid : buscarUidPlayer(playersData, perdedorObj?.numero || perdedorObj?.lid));

            if (uidVencedor) {
                const saldoAtual = playersData[uidVencedor]?.info?.saldo || 0;
                await axios.patch(`${FIREBASE_URL}/players/${uidVencedor}/info.json`, {
                    saldo: saldoAtual + RECOMPENSA_ARENA_SALDO
                });
            }

            if (uidVencedor && coliseuData[uidVencedor]) {
                await axios.patch(`${FIREBASE_URL}/coliseu/temporadas/temporada_${tempAtual}/jogadores/${uidVencedor}.json`, {
                    vitorias: (coliseuData[uidVencedor].vitorias || 0) + 1,
                    pontos: (coliseuData[uidVencedor].pontos || 0) + 2
                });
            }

            if (uidPerdedor && coliseuData[uidPerdedor]) {
                await axios.patch(`${FIREBASE_URL}/coliseu/temporadas/temporada_${tempAtual}/jogadores/${uidPerdedor}.json`, {
                    derrotas: (coliseuData[uidPerdedor].derrotas || 0) + 1,
                    pontos: (coliseuData[uidPerdedor].pontos || 0) + 1
                });
            }
        } catch (e) {
            console.error('Erro no processamento do Coliseu:', e.message);
        }

        const desafioKey1 = `${bat.p1?.numero}_VS_${bat.p2?.numero}`;
        const desafioKey2 = `${bat.p1?.lid}_VS_${bat.p2?.lid}`;
        await axios.delete(`${FIREBASE_URL}/desafios_coliseu/${desafioKey1}.json`).catch(() => {});
        await axios.delete(`${FIREBASE_URL}/desafios_coliseu/${desafioKey2}.json`).catch(() => {});

        const msgWinColiseu = `🏛️ *VITÓRIA NO COLISEU!* 🏛️\n\n` +
                              `O gladiador *${nomeVencedor}* venceu o combate após ${bat.turnoAtual || 1} rodada${(bat.turnoAtual || 1) > 1 ? 's' : ''}!\n\n` +
                              `RECOMPENSA DO COLISEU:\n` +
                              `💰 +฿ ${RECOMPENSA_ARENA_SALDO.toLocaleString('pt-BR')}\n` +
                              `🏅 +2 Pontos na Temporada (Perdedor: +1 Ponto)`;

        await sock.sendMessage(from, { text: msgWinColiseu });

        limparTimersBatalha(bat);
        await resetarArenaAguardando(from, bat, sock);
        return true;
    }

    let alterouRanking = false;

    try {
        const [rankRes, playersRes] = await Promise.all([
            axios.get(`${FIREBASE_URL}/ranking.json`),
            axios.get(`${FIREBASE_URL}/players.json`)
        ]);

        const rankingObj = rankRes.data || {};
        const playersData = playersRes.data || {};

        const uidVencedor = bat.p1?.uid && vencedorObj === bat.p1 ? bat.p1.uid : (bat.p2?.uid && vencedorObj === bat.p2 ? bat.p2.uid : buscarUidPlayer(playersData, vencedorObj?.numero || vencedorObj?.lid));
        const uidPerdedor = bat.p1?.uid && perdedorObj === bat.p1 ? bat.p1.uid : (bat.p2?.uid && perdedorObj === bat.p2 ? bat.p2.uid : buscarUidPlayer(playersData, perdedorObj?.numero || perdedorObj?.lid));

        if (uidVencedor) {
            const saldoAtual = playersData[uidVencedor]?.info?.saldo || 0;
            const expAtual = playersData[uidVencedor]?.info?.exp || 0;

            await axios.patch(`${FIREBASE_URL}/players/${uidVencedor}/info.json`, {
                saldo: saldoAtual + RECOMPENSA_ARENA_SALDO,
                exp: expAtual + RECOMPENSA_ARENA_EXP
            });

            const posVencedorStr = Object.keys(rankingObj).find(pos => rankingObj[pos] === uidVencedor);
            const posPerdedorStr = uidPerdedor ? Object.keys(rankingObj).find(pos => rankingObj[pos] === uidPerdedor) : null;

            if (posVencedorStr) {
                const posVencedor = parseInt(posVencedorStr, 10);
                const posPerdedor = posPerdedorStr ? parseInt(posPerdedorStr, 10) : null;

                if (posPerdedor && posVencedor > posPerdedor) {
                    const posNova = posVencedor - 1;
                    if (posNova >= 1) {
                        const uidQuemEstavaAcima = rankingObj[String(posNova)];

                        const updates = {};
                        updates[String(posNova)] = uidVencedor;
                        if (uidQuemEstavaAcima) {
                            updates[String(posVencedor)] = uidQuemEstavaAcima;
                        }
                        await axios.patch(`${FIREBASE_URL}/ranking.json`, updates);
                        alterouRanking = true;
                    }
                }
            }
        }
    } catch (e) {
        console.error('❌ Erro ao atualizar recompensas e ranking:', e.message);
    }

    const desafioKey1 = `${bat.p1?.numero}_VS_${bat.p2?.numero}`;
    const desafioKey2 = `${bat.p1?.lid}_VS_${bat.p2?.lid}`;
    await axios.delete(`${FIREBASE_URL}/desafios/${desafioKey1}.json`).catch(() => {});
    await axios.delete(`${FIREBASE_URL}/desafios/${desafioKey2}.json`).catch(() => {});

    const msgSubiuRank = alterouRanking ? ' e subiu 1 posição no ranking!' : '!';
    const msgWin = `🏆 *VITÓRIA DECLARADA!* 🏆\n\n` +
                   `O jogador *${nomeVencedor}* venceu o combate após ${bat.turnoAtual || 1} rodada${(bat.turnoAtual || 1) > 1 ? 's' : ''}${msgSubiuRank}\n\n` +
                   `RECOMPENSAS DO COMBATE:\n` +
                   `💰 +฿ ${RECOMPENSA_ARENA_SALDO.toLocaleString('pt-BR')}\n` +
                   `✨ +${RECOMPENSA_ARENA_EXP} EXP`;

    await sock.sendMessage(from, { text: msgWin });

    limparTimersBatalha(bat);
    await resetarArenaAguardando(from, bat, sock);
    return true;
}

module.exports = {
    processarComandoWin
};
