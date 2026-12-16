const axios = require('axios');
const { FIREBASE_URL, obterJidEfetivo } = require('../index');

const CLOUDINARY_BASE = 'https://res.cloudinary.com/djh45admn/image/upload/v1778334616';
const IMAGEM_PADRAO = 'https://res.cloudinary.com/djh45admn/image/upload/v1778336777/Picsart_26-05-07_12-17-03-057_nkedrn.png';

function limparId(id) {
    if (!id) return '';
    return String(id).split('@')[0].split(':')[0].replace(/\D/g, '').trim();
}

function gerarSlugPersonagem(charName) {
    return (charName || 'default')
        .toLowerCase()
        .replaceAll(' ', '-')
        .replaceAll('.', '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function obterUrlImagemPersonagem(character) {
    const card = String(character?.card || '').trim();
    if (card) return card;

    const imagem = String(character?.imagem || '').trim();
    if (imagem) {
        if (/^https?:\/\//i.test(imagem)) return imagem;
        return `${CLOUDINARY_BASE}/${imagem}${/\.[a-z0-9]{3,4}$/i.test(imagem) ? '' : '.png'}`;
    }
    return `${CLOUDINARY_BASE}/${gerarSlugPersonagem(character?.charName)}.png`;
}

async function baixarImagemBuffer(url) {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 10000 });
    return Buffer.from(res.data);
}

async function obterBufferImagemPersonagem(character) {
    try {
        return await baixarImagemBuffer(obterUrlImagemPersonagem(character));
    } catch (e) {
        try {
            return await baixarImagemBuffer(IMAGEM_PADRAO);
        } catch (e2) {
            return null;
        }
    }
}

function buscarUidPlayer(playersData, idBuscado) {
    if (!playersData || !idBuscado) return null;

    if (playersData[idBuscado]) return idBuscado;

    const idLimpo = limparId(idBuscado);

    return Object.keys(playersData).find(uid => {
        if (uid === idBuscado || uid === idLimpo) return true;

        const player = playersData[uid];
        if (!player) return false;

        const numLid = limparId(player.number?.LID);
        const numN = limparId(player.number?.n);

        return numLid === idLimpo || numN === idLimpo;
    });
}

async function enviarCardJogador(sock, from, playerInfo) {
    try {
        if (!playerInfo) return;

        const character = playerInfo.character || {};
        const stats = playerInfo.player?.stats || playerInfo.stats || {};

        const charName = (character.charName || playerInfo.nome || 'Lutador').toUpperCase();

        const str = Number(stats.str ?? 0);
        const res = Number(stats.res ?? 0);
        const dex = Number(stats.dex ?? 0);
        const agi = Number(stats.agi ?? 0);
        const sta = Number(stats.sta ?? stats.stm ?? 0);
        const hp = Number(stats.hp ?? 0);

        const caption = `*${charName}*\n\n` +
                        `> For: ${str} | Res: ${res}\n` +
                        `> Dex: ${dex} | Agi: ${agi}\n` +
                        `> Stm: ${sta} | HP: ${hp}`;

        const imagemBuffer = await obterBufferImagemPersonagem(character);

        if (imagemBuffer) {
            await sock.sendMessage(from, { image: imagemBuffer, caption });
        } else {
            await sock.sendMessage(from, { text: caption });
        }
    } catch (e) {
        console.error('Erro ao enviar card do jogador:', e.message);
    }
}

async function handleCardCommands(sock, m, text, from) {
    const cmd = String(text || '').trim().toLowerCase();

    if (cmd === '!card' || cmd.startsWith('!card ')) {
        const mentionedJid = m.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        const targetId = mentionedJid || obterJidEfetivo(m, from);

        let playersData = {};
        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            playersData = playersRes.data || {};
        } catch (e) {
            console.error('Erro ao buscar players no !card:', e.message);
            await sock.sendMessage(from, { text: '❌ Erro ao consultar os dados dos jogadores. Tente novamente.' }, { quoted: m });
            return true;
        }

        const uid = buscarUidPlayer(playersData, targetId);
        if (!uid || !playersData[uid]) {
            const msgErro = mentionedJid
                ? '❌ O jogador mencionado não foi encontrado no banco de dados.'
                : '❌ Você não possui um personagem cadastrado no banco de dados.';
            await sock.sendMessage(from, { text: msgErro }, { quoted: m });
            return true;
        }

        await enviarCardJogador(sock, from, playersData[uid]);
        return true;
    }

    return false;
}

module.exports = {
    handleCardCommands,
    enviarCardJogador
};
