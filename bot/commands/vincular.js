const axios = require('axios');
const { FIREBASE_URL } = require('../index');

async function extrairNumeroELid(sock, m, from, jidMarcado = null) {
    let numeroBruto = null;
    let lidBruto = null;

    if (jidMarcado) {
        numeroBruto = jidMarcado.endsWith('@s.whatsapp.net') ? jidMarcado : null;
        lidBruto = jidMarcado.endsWith('@lid') ? jidMarcado : null;
    } else {
        const candidatosJid = [
            m.key?.participant,
            m.key?.participantAlt,
            m.key?.remoteJid,
            m.key?.remoteJidAlt
        ].filter(Boolean);

        numeroBruto = candidatosJid.find(jid => jid.endsWith('@s.whatsapp.net')) || null;
        lidBruto = candidatosJid.find(jid => jid.endsWith('@lid')) || null;
    }

    // 1. Fallback pelo lidMapping do Baileys
    if (!lidBruto && numeroBruto && sock?.signalRepository?.lidMapping?.getLIDForPN) {
        try {
            lidBruto = await sock.signalRepository.lidMapping.getLIDForPN(numeroBruto);
        } catch (_) {}
    }

    if (!numeroBruto && lidBruto && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            numeroBruto = await sock.signalRepository.lidMapping.getPNForLID(lidBruto);
        } catch (_) {}
    }

    // 2. Fallback pelos metadados do grupo (útil para marcações)
    if ((!numeroBruto || !lidBruto) && jidMarcado && from.endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(from);
            const p = meta.participants.find(
                x => x.id === jidMarcado || x.lid === jidMarcado || x.phoneNumber === jidMarcado
            );
            if (p) {
                if (!numeroBruto && p.phoneNumber) numeroBruto = p.phoneNumber;
                if (!numeroBruto && p.id?.endsWith('@s.whatsapp.net')) numeroBruto = p.id;
                if (!lidBruto && p.lid) lidBruto = p.lid;
                if (!lidBruto && p.id?.endsWith('@lid')) lidBruto = p.id;
            }
        } catch (_) {}
    }

    return {
        numero: numeroBruto ? numeroBruto.split('@')[0].split(':')[0] : null,
        lid: lidBruto ? lidBruto.split('@')[0].split(':')[0] : null
    };
}

async function handleVincularCommands(sock, m, text, from) {
    // =========================
    // !VINCULAR <PERSONAGEM> [@JOGADOR]
    // =========================
    if (text.startsWith('!vincular')) {
        const mencionados = m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const jidMarcado = mencionados[0] || null;

        // Remove o comando e qualquer @menção do texto para isolar o nome do personagem
        const args = text
            .split(' ')
            .slice(1)
            .filter(arg => arg && !arg.startsWith('@'));

        const buscaNome = args.join(' ').trim().toLowerCase();

        if (!buscaNome) {
            const msgAjuda = `❌ *Uso incorreto do comando!*\n\n` +
                             `📌 *Como usar:*\n` +
                             `• !vincular <PERSONAGEM>\n` +
                             `• !vincular <PERSONAGEM> @jogador\n\n` +
                             `💡 *Exemplo:* !vincular Luffy @jogador`;
            await sock.sendMessage(from, { text: msgAjuda }, { quoted: m });
            return true;
        }

        try {
            const { numero: numeroLimpo, lid: lidResgatado } = await extrairNumeroELid(sock, m, from, jidMarcado);

            if (!numeroLimpo || !lidResgatado) {
                await sock.sendMessage(from, {
                    text: '❌ Não foi possível identificar automaticamente o *Número* e *LID*. Tente enviar o comando novamente dentro de um grupo.'
                }, { quoted: m });
                return true;
            }

            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            const targetUid = Object.keys(playersData).find(uid => {
                const charName = playersData[uid]?.character?.charName || playersData[uid]?.nome || '';
                return charName.toLowerCase() === buscaNome;
            });

            if (!targetUid) {
                const msgNaoEncontrado = `❌ *Personagem não encontrado!*\n\n` +
                                         `Nenhum registro coincide com "*${buscaNome}*".\n` +
                                         `⚠️ _Certifique-se de que a ficha já possui um UID válido cadastrado no banco de dados para permitir o vínculo._`;
                await sock.sendMessage(from, { text: msgNaoEncontrado }, { quoted: m });
                return true;
            }

            const playerData = playersData[targetUid];
            const nomeChar = playerData?.character?.charName || playerData?.nome || 'Combatente';

            // Trava definitiva: não permite vincular por cima
            const numExistente = String(playerData?.number?.n || '').trim();
            const lidExistente = String(playerData?.number?.LID || '').trim();

            if (numExistente !== '' || lidExistente !== '') {
                const msgTrava = `🚫 *ESTA FICHA JÁ ESTÁ VINCULADA!*\n\n` +
                                 `👤 *Personagem:* ${nomeChar}\n` +
                                 `📱 *Número:* \`${numExistente || 'Não definido'}\`\n` +
                                 `🔑 *LID:* \`${lidExistente || 'Não definido'}\`\n\n` +
                                 `⚠️ Não é permitido vincular por cima. Use \`!desvincular ${nomeChar}\` primeiro.`;
                await sock.sendMessage(from, { text: msgTrava }, { quoted: m });
                return true;
            }

            await axios.patch(`${FIREBASE_URL}/players/${targetUid}/number.json`, {
                n: numeroLimpo,
                LID: lidResgatado
            });

            const msgSucesso = `✅ *VINCULAÇÃO CONCLUÍDA COM SUCESSO!*\n\n` +
                               `👤 *Personagem:* ${nomeChar}\n` +
                               `📱 *Número:* \`${numeroLimpo}\`\n` +
                               `🔑 *LID:* \`${lidResgatado}\``;

            await sock.sendMessage(from, { text: msgSucesso }, { quoted: m });

        } catch (e) {
            await sock.sendMessage(from, { text: '❌ Ocorreu um erro ao tentar vincular os dados no Firebase.' }, { quoted: m });
        }
        return true;
    }

    // =========================
    // !DESVINCULAR <PERSONAGEM> [@JOGADOR]
    // =========================
    if (text.startsWith('!desvincular')) {
        const mencionados = m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const jidMarcado = mencionados[0] || null;

        const args = text
            .split(' ')
            .slice(1)
            .filter(arg => arg && !arg.startsWith('@'));

        const buscaNome = args.join(' ').trim().toLowerCase();

        if (!buscaNome) {
            const msgAjuda = `❌ *Uso incorreto do comando!*\n\n` +
                             `📌 *Como usar:*\n` +
                             `• !desvincular <PERSONAGEM>\n` +
                             `• !desvincular <PERSONAGEM> @jogador\n\n` +
                             `💡 *Exemplo:* !desvincular Luffy @jogador`;
            await sock.sendMessage(from, { text: msgAjuda }, { quoted: m });
            return true;
        }

        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            const targetUid = Object.keys(playersData).find(uid => {
                const charName = playersData[uid]?.character?.charName || playersData[uid]?.nome || '';
                return charName.toLowerCase() === buscaNome;
            });

            if (!targetUid) {
                const msgNaoEncontrado = `❌ *Personagem não encontrado!*\n\n` +
                                         `Nenhum registro coincide com "*${buscaNome}*".`;
                await sock.sendMessage(from, { text: msgNaoEncontrado }, { quoted: m });
                return true;
            }

            const playerData = playersData[targetUid];
            const nomeChar = playerData?.character?.charName || playerData?.nome || 'Combatente';

            // Se marcou alguém, confere se o jogador marcado é realmente quem está vinculado na ficha
            if (jidMarcado) {
                const { numero: numMarcado, lid: lidMarcado } = await extrairNumeroELid(sock, m, from, jidMarcado);
                const numExistente = String(playerData?.number?.n || '').trim();
                const lidExistente = String(playerData?.number?.LID || '').trim();

                const bateNumero = numMarcado && numExistente && numMarcado === numExistente;
                const bateLid = lidMarcado && lidExistente && lidMarcado === lidExistente;

                if ((numExistente || lidExistente) && !bateNumero && !bateLid) {
                    await sock.sendMessage(from, {
                        text: `⚠️ O jogador marcado não está vinculado à ficha de *${nomeChar}*.`
                    }, { quoted: m });
                    return true;
                }
            }

            await axios.patch(`${FIREBASE_URL}/players/${targetUid}/number.json`, {
                n: '',
                LID: ''
            });

            const msgSucesso = `🔓 *DESVINCULAÇÃO CONCLUÍDA!*\n\n` +
                               `👤 *Personagem:* ${nomeChar}\n` +
                               `🧹 *Número* e *LID* foram limpos com sucesso.`;

            await sock.sendMessage(from, { text: msgSucesso }, { quoted: m });

        } catch (e) {
            await sock.sendMessage(from, { text: '❌ Ocorreu um erro ao tentar desvincular os dados no Firebase.' }, { quoted: m });
        }
        return true;
    }

    return false;
}

module.exports = { handleVincularCommands };
