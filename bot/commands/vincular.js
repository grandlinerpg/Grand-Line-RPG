const axios = require('axios');
const { FIREBASE_URL } = require('../index');

async function handleVincularCommands(sock, m, text, from) {
    if (text.startsWith('!vincular')) {
        const args = text.split(' ').slice(1);

        if (args.length === 0) {
            const msgAjuda = `❌ *Uso incorreto do comando!*\n\n` +
                             `📌 *Como usar:*\n` +
                             `• !vincular <PERSONAGEM> <NUMERO>\n\n` +
                             `💡 *Exemplo:* !vincular Luffy 5511999998888`;
            await sock.sendMessage(from, { text: msgAjuda }, { quoted: m });
            return true;
        }

        // Verifica a flag de forçar sobrescrita (-f)
        const forcar = args[args.length - 1] === '-f';
        if (forcar) args.pop();

        // Extrai o número informado pelo jogador e o nome do personagem
        const numeroBruto = args.pop() || '';
        const buscaNome = args.join(' ').trim().toLowerCase();

        // Higieniza o número enviado (remove +, -, (), espaços, etc)
        const numeroLimpo = numeroBruto.replace(/\D/g, '');

        if (!buscaNome || !numeroLimpo) {
            const msgErroFormato = `❌ *Informações incompletas!*\n\n` +
                                   `Você precisa informar o *Nome do Personagem* e o seu *Número com DDD*.\n\n` +
                                   `💡 *Exemplo:* !vincular Luffy 5511999998888`;
            await sock.sendMessage(from, { text: msgErroFormato }, { quoted: m });
            return true;
        }

        try {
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

            // Trava de segurança para impedir sobrescrita indevida
            const numExistente = playerData?.number?.n;
            if (numExistente && String(numExistente).trim() !== '' && String(numExistente) !== numeroLimpo && !forcar) {
                const msgTrava = `⚠️ *ESTA FICHA JÁ POSSUI UM NÚMERO VINCULADO!*\n\n` +
                                 `👤 *Personagem:* ${nomeChar}\n` +
                                 `📱 *Registrado:* \`${numExistente}\`\n\n` +
                                 `Caso esta ficha seja sua e deseje sobrescrever, repita com \`-f\` no final:\n` +
                                 `\`!vincular ${nomeChar} ${numeroLimpo} -f\``;
                await sock.sendMessage(from, { text: msgTrava }, { quoted: m });
                return true;
            }

            // 1. Procura o @lid real diretamente nos metadados da mensagem
            const candidatosJid = [
                m.key?.participant,
                m.key?.participantAlt,
                m.key?.remoteJid,
                m.key?.remoteJidAlt
            ].filter(Boolean);

            let lidBruto = candidatosJid.find(jid => jid.endsWith('@lid'));

            // 2. Fallback: se não veio direto na mensagem, tenta buscar no lidMapping do Baileys
            if (!lidBruto && sock?.signalRepository?.lidMapping?.getLIDForPN) {
                const jidNumero = candidatosJid.find(jid => jid.endsWith('@s.whatsapp.net'));
                if (jidNumero) {
                    try {
                        lidBruto = await sock.signalRepository.lidMapping.getLIDForPN(jidNumero);
                    } catch (_) {}
                }
            }

            if (!lidBruto) {
                await sock.sendMessage(from, {
                    text: '❌ Não foi possível identificar o seu *LID* nesta mensagem. Tente enviar o comando novamente dentro de um grupo.'
                }, { quoted: m });
                return true;
            }

            // Remove o ":XX" (dispositivo) e o "@lid", salvando apenas os números do LID
            // (Se o seu bot precisar do "@lid" no final, troque a linha abaixo por: lidBruto.replace(/:\d+@/, '@'))
            const lidResgatado = lidBruto.split('@')[0].split(':')[0];

            // Salva no Firebase: LID resgatado pelo bot e n enviado pelo jogador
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

    if (text.trim() === '!teste') {
        const candidatosJid = [
            m.key?.participant,
            m.key?.participantAlt,
            m.key?.remoteJid,
            m.key?.remoteJidAlt
        ].filter(Boolean);

        let numeroBruto = candidatosJid.find(jid => jid.endsWith('@s.whatsapp.net'));
        let lidBruto = candidatosJid.find(jid => jid.endsWith('@lid'));

        // Fallback pelo lidMapping do Baileys caso algum dos dois não venha direto na mensagem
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

        const numeroLimpo = numeroBruto ? numeroBruto.split('@')[0].split(':')[0] : 'Não encontrado';
        const lidLimpo = lidBruto ? lidBruto.split('@')[0].split(':')[0] : 'Não encontrado';

        const msgTeste = `🧪 *TESTE DE IDENTIFICAÇÃO*\n\n` +
                         `📱 *Número:* \`${numeroLimpo}\`\n` +
                         `🔑 *LID:* \`${lidLimpo}\``;

        await sock.sendMessage(from, { text: msgTeste }, { quoted: m });
        return true;
    }

    return false;
}

module.exports = { handleVincularCommands };
