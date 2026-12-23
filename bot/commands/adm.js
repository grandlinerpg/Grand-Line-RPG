function limparId(jid) {
    if (!jid) return '';
    return String(jid).split('@')[0].split(':')[0].trim();
}

function encontrarParticipante(participants, jids) {
    const lista = (Array.isArray(jids) ? jids : [jids])
        .map(limparId)
        .filter(Boolean);

    if (!lista.length) return null;

    return participants.find((p) => {
        const ids = [p.id, p.phoneNumber, p.lid]
            .map(limparId)
            .filter(Boolean);
        return ids.some((id) => lista.includes(id));
    }) || null;
}

async function handleAdmCommands(sock, m, text, from) {
    if (text !== '!adm' && !text.startsWith('!adm ')) return false;

    if (!String(from).endsWith('@g.us')) {
        await sock.sendMessage(from, { text: '❌ Este comando só pode ser usado em grupos.' }, { quoted: m });
        return true;
    }

    try {
        const metadata = await sock.groupMetadata(from);
        const participants = metadata.participants || [];

        // Verifica se quem digitou já é ADM do grupo
        const autor = encontrarParticipante(participants, [
            m.key.participant,
            m.key.participantPn,
            m.key.participantAlt
        ]);

        if (!autor || !autor.admin) {
            await sock.sendMessage(from, { text: '❌ Apenas administradores do grupo podem usar este comando.' }, { quoted: m });
            return true;
        }

        // Verifica se o bot é ADM do grupo
        const bot = encontrarParticipante(participants, [
            sock.user?.id,
            sock.user?.lid
        ]);

        if (!bot || !bot.admin) {
            await sock.sendMessage(from, { text: '❌ Eu preciso ser administrador do grupo para dar ADM a alguém.' }, { quoted: m });
            return true;
        }

        // Pega o jogador marcado (@Jogador) ou a pessoa da mensagem respondida
        const contextInfo =
            m.message?.extendedTextMessage?.contextInfo ||
            m.message?.imageMessage?.contextInfo ||
            m.message?.videoMessage?.contextInfo;

        const mencionados = contextInfo?.mentionedJid || [];
        const alvoJid = mencionados[0] || contextInfo?.participant;

        if (!alvoJid) {
            await sock.sendMessage(
                from,
                { text: '⚠️ Marque alguém para dar ADM.\nExemplo: *!adm @Jogador* (ou responda a mensagem da pessoa com *!adm*).' },
                { quoted: m }
            );
            return true;
        }

        const alvo = encontrarParticipante(participants, alvoJid);

        if (!alvo) {
            await sock.sendMessage(from, { text: '❌ Não encontrei esse jogador no grupo.' }, { quoted: m });
            return true;
        }

        if (alvo.admin) {
            await sock.sendMessage(from, { text: 'ℹ️ Esse jogador já é administrador do grupo.' }, { quoted: m });
            return true;
        }

        await sock.groupParticipantsUpdate(from, [alvo.id], 'promote');

        const tagAlvo = limparId(alvo.id);
        await sock.sendMessage(
            from,
            {
                text: `👑 @${tagAlvo} agora é administrador do grupo!`,
                mentions: [alvo.id]
            },
            { quoted: m }
        );
    } catch (err) {
        console.error('[ADM] Erro ao promover participante:', err);
        await sock.sendMessage(from, { text: '❌ Erro ao dar ADM. Verifique se eu sou administrador do grupo.' }, { quoted: m });
    }

    return true;
}

module.exports = { handleAdmCommands };
