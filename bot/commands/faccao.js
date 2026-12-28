const axios = require('axios');
const {
    FIREBASE_URL,
    obterJidEfetivo
} = require('../index');

// Remove acentos e deixa minúsculo para facilitar a busca por nome
function normalizarTexto(str) {
    return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

// Monta a lista unificada de facções (tratando os bandos de Piratas como facções individuais)
function montarListaFaccoes(faccoesData, playersData) {
    const lista = [];
    const players = Object.values(playersData || {});

    Object.entries(faccoesData || {}).forEach(([chave, dados]) => {
        if (!dados) return;

        // Ignora o nó "gerais"
        if (normalizarTexto(chave) === 'gerais') return;

        if (chave === 'Piratas') {
            const bandos = dados.bandos || {};
            Object.entries(bandos).forEach(([bandoChave, bandoDados]) => {
                if (!bandoDados) return;

                const membros = [];
                let forca = 0;
                let armazem = 0;

                players.forEach((p) => {
                    if (p?.character?.faction === 'Piratas' && p?.character?.bando === bandoChave) {
                        const level = Number(p?.info?.level || 0);
                        const saldo = Number(p?.info?.saldo || 0);

                        forca += level;
                        armazem += saldo;
                        membros.push({
                            nome: p?.character?.charName || p?.nome || 'Sem personagem',
                            level
                        });
                    }
                });

                membros.sort((a, b) => b.level - a.level);

                lista.push({
                    tipo: 'bando',
                    chave: bandoChave,
                    nome: bandoDados.nome || bandoChave,
                    emoji: bandoDados.emoji || '🏴‍☠️',
                    membros,
                    forca,
                    armazem
                });
            });
            return;
        }

        const membros = [];
        let forca = 0;
        let armazem = 0;

        players.forEach((p) => {
            if (p?.character?.faction === chave) {
                const level = Number(p?.info?.level || 0);
                const saldo = Number(p?.info?.saldo || 0);

                forca += level;
                armazem += saldo;
                membros.push({
                    nome: p?.character?.charName || p?.nome || 'Sem personagem',
                    level
                });
            }
        });

        membros.sort((a, b) => b.level - a.level);

        lista.push({
            tipo: 'faccao',
            chave,
            nome: dados.nome || chave,
            emoji: dados.emoji || '⚜️',
            membros,
            forca,
            armazem
        });
    });

    // Ordena pela maior força (desempate por maior armazém)
    lista.sort((a, b) => (b.forca - a.forca) || (b.armazem - a.armazem));

    return lista;
}

async function handleFaccaoCommands(sock, m, text, from) {
    const textoLimpo = text.trim();
    const textoNorm = normalizarTexto(textoLimpo);

    // ==========================================
    // !faccoes (lista todas as facções e bandos)
    // ==========================================
    if (textoNorm === '!faccoes' || textoNorm.startsWith('!faccoes ')) {
        try {
            const [faccoesRes, playersRes] = await Promise.all([
                axios.get(`${FIREBASE_URL}/faccoes.json`),
                axios.get(`${FIREBASE_URL}/players.json`)
            ]);

            const faccoesData = faccoesRes.data;
            const playersData = playersRes.data || {};

            if (!faccoesData) {
                await sock.sendMessage(from, { text: '❌ Nenhuma facção cadastrada no banco de dados.' }, { quoted: m });
                return true;
            }

            const lista = montarListaFaccoes(faccoesData, playersData);

            if (lista.length === 0) {
                await sock.sendMessage(from, { text: '❌ Nenhuma facção encontrada.' }, { quoted: m });
                return true;
            }

            let msg = `⚜️ *— FACÇÕES —* ⚜️\n\n`;

            lista.forEach((f) => {
                msg += `${f.emoji} *${f.nome}* ${f.emoji}\n`;
                msg += `> Membros: ${f.membros.length}\n`;
                msg += `> Força: ${f.forca.toLocaleString('pt-BR')}\n`;
                msg += `> Armazém: ${f.armazem.toLocaleString('pt-BR')}\n\n`;
            });

            await sock.sendMessage(from, { text: msg.trim() }, { quoted: m });
        } catch (e) {
            await sock.sendMessage(from, { text: '❌ Erro ao buscar lista de facções.' }, { quoted: m });
        }
        return true;
    }

    // ==========================================
    // !faccao ou !faccao <nome>
    // ==========================================
    if (textoNorm === '!faccao' || textoNorm.startsWith('!faccao ')) {
        try {
            const [faccoesRes, playersRes] = await Promise.all([
                axios.get(`${FIREBASE_URL}/faccoes.json`),
                axios.get(`${FIREBASE_URL}/players.json`)
            ]);

            const faccoesData = faccoesRes.data;
            const playersData = playersRes.data || {};

            if (!faccoesData) {
                await sock.sendMessage(from, { text: '❌ Nenhuma facção cadastrada no banco de dados.' }, { quoted: m });
                return true;
            }

            const lista = montarListaFaccoes(faccoesData, playersData);
            const argumento = textoLimpo.slice(textoLimpo.indexOf(' ') + 1).trim();
            const temArgumento = textoLimpo.includes(' ') && argumento.length > 0;

            let faccaoSelecionada = null;

            if (temArgumento) {
                const busca = normalizarTexto(argumento);

                // Tenta match exato primeiro (por nome ou chave); se não achar, tenta parcial
                faccaoSelecionada =
                    lista.find(f => normalizarTexto(f.nome) === busca || normalizarTexto(f.chave) === busca) ||
                    lista.find(f => normalizarTexto(f.nome).includes(busca) || normalizarTexto(f.chave).includes(busca));

                if (!faccaoSelecionada) {
                    await sock.sendMessage(from, { text: `❌ Facção ou bando *"${argumento}"* não encontrado.` }, { quoted: m });
                    return true;
                }
            } else {
                // Sem argumento: busca a facção/bando do próprio jogador
                const senderId = obterJidEfetivo(m, from);
                const playerUid = Object.keys(playersData).find(uid =>
                    String(playersData[uid]?.number?.LID || '').trim() === senderId ||
                    String(playersData[uid]?.number?.n || '').trim() === senderId
                );

                if (!playerUid) {
                    await sock.sendMessage(from, { text: '❌ Você não está cadastrado no sistema!' }, { quoted: m });
                    return true;
                }

                const player = playersData[playerUid];
                const playerFaction = player?.character?.faction;
                const playerBando = player?.character?.bando;

                if (!playerFaction) {
                    await sock.sendMessage(from, { text: '❌ Você ainda não faz parte de nenhuma facção.' }, { quoted: m });
                    return true;
                }

                if (playerFaction === 'Piratas') {
                    if (!playerBando) {
                        await sock.sendMessage(from, { text: '❌ Você é Pirata, mas ainda não está em nenhum bando.' }, { quoted: m });
                        return true;
                    }
                    faccaoSelecionada = lista.find(f => f.tipo === 'bando' && f.chave === playerBando);
                } else {
                    faccaoSelecionada = lista.find(f => f.tipo === 'faccao' && f.chave === playerFaction);
                }

                if (!faccaoSelecionada) {
                    await sock.sendMessage(from, { text: '❌ Sua facção não foi encontrada no banco de dados.' }, { quoted: m });
                    return true;
                }
            }

            const membrosTexto = faccaoSelecionada.membros.length > 0
                ? faccaoSelecionada.membros.map(mem => `- ${mem.nome} (${mem.level})`).join('\n')
                : '- Nenhum membro';

            const msg =
                `${faccaoSelecionada.emoji} *${faccaoSelecionada.nome.toUpperCase()}* ${faccaoSelecionada.emoji}\n\n` +
                `> Força: ${faccaoSelecionada.forca.toLocaleString('pt-BR')}\n` +
                `> Armazém: ${faccaoSelecionada.armazem.toLocaleString('pt-BR')}\n\n` +
                `👤 *— MEMBROS —* 👤\n\n` +
                `${membrosTexto}`;

            await sock.sendMessage(from, { text: msg }, { quoted: m });
        } catch (e) {
            await sock.sendMessage(from, { text: '❌ Erro ao buscar informações da facção.' }, { quoted: m });
        }
        return true;
    }

    return false;
}

module.exports = { handleFaccaoCommands };
