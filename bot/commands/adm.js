function limparId(jid) {
    if (!jid) return '';
    return String(jid).split('@')[0].split(':')[0].trim();
}

async function handleAdmCommands(sock, m, text, from) {
    if (text !== '!adm' && !text.startsWith('!adm ')) return false;

    if (!String(from).endsWith('@g.us')) {
        await sock.sendMessage(from, { text: '❌ Este comando só pode ser usado em grupos.' }, { quoted: m });
        return true;
    }

    try {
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

        await sock.groupParticipantsUpdate(from, [alvoJid], 'promote');

        const tagAlvo = limparId(alvoJid);
        await sock.sendMessage(
            from,
            {
                text: `👑 @${tagAlvo} agora é administrador do grupo!`,
                mentions: [alvoJid]
            },
            { quoted: m }
        );
    } catch (err) {
        console.error('[ADM] Erro ao promover participante:', err);
        await sock.sendMessage(from, { text: '❌ Erro ao dar ADM. Verifique se o bot é administrador do grupo.' }, { quoted: m });
    }

    return true;
}

module.exports = { handleAdmCommands };
