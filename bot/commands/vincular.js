const axios = require('axios');
const { FIREBASE_URL } = require('../index');

async function handleVincularCommands(sock, m, text, from) {
    // =========================
    // !VINCULAR <PERSONAGEM>
    // =========================
    if (text.startsWith('!vincular')) {
        const args = text.split(' ').slice(1).filter(Boolean);

        if (args.length === 0) {
            const msgAjuda = `❌ *Uso incorreto do comando!*\n\n` +
                             `📌 *Como usar:*\n` +
                             `• !vincular <PERSONAGEM>\n\n` +
                             `💡 *Exemplo:* !vincular Luffy`;
            await sock.sendMessage(from, { text: msgAjuda }, { quoted: m });
            return true;
        }

        const buscaNome = args.join(' ').trim().toLowerCase();

        try {
            // 1. Extrai número e LID dos metadados da mensagem
            const candidatosJid = [
                m.key?.participant,
                m.key?.participantAlt,
                m.key?.remoteJid,
                m.key?.remoteJidAlt
            ].filter(Boolean);

            let numeroBruto = candidatosJid.find(jid => jid.endsWith('@s.whatsapp.net'));
            let lidBruto = candidatosJid.find(jid => jid.endsWith('@lid'));

            // 2. Fallback pelo lidMapping do Baileys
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

            if (!numeroBruto || !lidBruto) {
                await sock.sendMessage(from, {
                    text: '❌ Não foi possível identificar automaticamente o seu *Número* e *LID* nesta mensagem. Tente enviar o comando novamente dentro de um grupo.'
                }, { quoted: m });
                return true;
            }

            const numeroLimpo = numeroBruto.split('@')[0].split(':')[0];
            const lidResgatado = lidBruto.split('@')[0].split(':')[0];

            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};

            // Busca o personagem no Firebase pelo nome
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

            // Bloqueia vínculo por cima se já existir número ou LID registrado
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

            // Salva no Firebase: número (n) e LID resgatados automaticamente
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
    // !DESVINCULAR <PERSONAGEM>
    // =========================
    if (text.startsWith('!desvincular')) {
        const args = text.split(' ').slice(1).filter(Boolean);

        if (args.length === 0) {
            const msgAjuda = `❌ *Uso incorreto do comando!*\n\n` +
                             `📌 *Como usar:*\n` +
                             `• !desvincular <PERSONAGEM>\n\n` +
                             `💡 *Exemplo:* !desvincular Luffy`;
            await sock.sendMessage(from, { text: msgAjuda }, { quoted: m });
            return true;
        }

        const buscaNome = args.join(' ').trim().toLowerCase();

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

    // =========================
    // !TESTE @JOGADOR
    // =========================
    if (text.startsWith('!teste')) {
        const mencionados = m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const jidMarcado = mencionados[0];

        if (!jidMarcado) {
            await sock.sendMessage(from, {
                text: '❌ Marque um jogador para testar.\n💡 *Exemplo:* !teste @Jogador'
            }, { quoted: m });
            return true;
        }

        let numeroBruto = jidMarcado.endsWith('@s.whatsapp.net') ? jidMarcado : null;
        let lidBruto = jidMarcado.endsWith('@lid') ? jidMarcado : null;

        // 1. Tenta completar pelo lidMapping do Baileys
        if (!numeroBruto && lidBruto && sock?.signalRepository?.lidMapping?.getPNForLID) {
            try {
                numeroBruto = await sock.signalRepository.lidMapping.getPNForLID(lidBruto);
            } catch (_) {}
        }

        if (!lidBruto && numeroBruto && sock?.signalRepository?.lidMapping?.getLIDForPN) {
            try {
                lidBruto = await sock.signalRepository.lidMapping.getLIDForPN(numeroBruto);
            } catch (_) {}
        }

        // 2. Fallback: busca nos metadados do grupo
        if ((!numeroBruto || !lidBruto) && from.endsWith('@g.us')) {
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

        const numeroLimpo = numeroBruto ? numeroBruto.split('@')[0].split(':')[0] : 'Não encontrado';
        const lidLimpo = lidBruto ? lidBruto.split('@')[0].split(':')[0] : 'Não encontrado';

        const msgTeste = `🧪 *TESTE DE MARCAÇÃO*\n\n` +
                         `📱 *Número:* \`${numeroLimpo}\`\n` +
                         `🔑 *LID:* \`${lidLimpo}\``;

        await sock.sendMessage(from, { text: msgTeste }, { quoted: m });
        return true;
    }

    return false;
}

module.exports = { handleVincularCommands };
