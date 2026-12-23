async function handleAdmCommands(sock, m, text, from) {
    const isDarAdm = text === '!adm' || text.startsWith('!adm ');
    const isTirarAdm =
        text === '!tiraradm' ||
        text.startsWith('!tiraradm ') ||
        text === '!removeradm' ||
        text.startsWith('!removeradm ');

    if (!isDarAdm && !isTirarAdm) return false;
    if (!String(from).endsWith('@g.us')) return true;

    try {
        const contextInfo =
            m.message?.extendedTextMessage?.contextInfo ||
            m.message?.imageMessage?.contextInfo ||
            m.message?.videoMessage?.contextInfo;

        const mencionados = contextInfo?.mentionedJid || [];
        const alvoJid = mencionados[0] || contextInfo?.participant;

        if (!alvoJid) return true;

        const acao = isDarAdm ? 'promote' : 'demote';
        await sock.groupParticipantsUpdate(from, [alvoJid], acao);
    } catch (err) {
        console.error('[ADM] Erro ao alterar cargo do participante:', err);
    }

    return true;
}

module.exports = { handleAdmCommands };
