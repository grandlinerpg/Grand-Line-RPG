const axios = require('axios');
const { 
    FIREBASE_URL, 
    RECOMPENSA_ARENA_SALDO, 
    RECOMPENSA_ARENA_EXP, 
    GRUPO_COLISEU, 
    GRUPOS_ARENA, 
    obterTemporadaAtual, 
    obterJidEfetivo 
} = require('../index');

const CLOUDINARY_BASE = 'https://res.cloudinary.com/djh45admn/image/upload/v1778334616';
const CLOUDINARY_HABILIDADES = 'https://res.cloudinary.com/djh45admn/image/upload/v1781908673';
const IMAGEM_PADRAO = 'https://res.cloudinary.com/djh45admn/image/upload/v1778336777/Picsart_26-05-07_12-17-03-057_nkedrn.png';

const ORDEM_ATRIBUTOS_PASSIVA = ['str', 'res', 'dex', 'agi', 'sta', 'hp'];
const ATRIBUTOS_REVERTIVEIS_EFEITO = ['str', 'res', 'dex', 'agi'];

const batalhas = {};

function limparId(id) {
    if (!id) return '';
    return String(id).split('@')[0].split(':')[0].replace(/\D/g, '').trim();
}

function normalizarTexto(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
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

function obterUrlImagemHabilidade(skill) {
    const img = String(skill?.img || '').trim();
    if (!img) return null;
    if (/^https?:\/\//i.test(img)) return img;
    return `${CLOUDINARY_HABILIDADES}/${img}${/\.[a-z0-9]{3,4}$/i.test(img) ? '' : '.jpg'}`;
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

async function obterBufferImagemHabilidade(skill) {
    const url = obterUrlImagemHabilidade(skill);
    if (!url) return null;
    try {
        return await baixarImagemBuffer(url);
    } catch (e) {
        console.error(`Erro ao baixar imagem da habilidade "${skill?.nome}":`, e.message);
        return null;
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

function entradasObjeto(obj) {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).filter(([, v]) => v && typeof v === 'object');
}

function normalizarChaveAtributo(chave) {
    const k = normalizarTexto(chave);
    if (['for', 'str', 'forca'].includes(k)) return 'str';
    if (['res', 'resistencia'].includes(k)) return 'res';
    if (['dex', 'destreza'].includes(k)) return 'dex';
    if (['agi', 'agilidade'].includes(k)) return 'agi';
    if (['stm', 'sta', 'stamina'].includes(k)) return 'sta';
    if (['hp', 'vida'].includes(k)) return 'hp';
    return null;
}

function obterRotuloAtributo(chaveNormalizada) {
    const mapa = {
        str: 'For',
        res: 'Res',
        dex: 'Dex',
        agi: 'Agi',
        sta: 'Stm',
        hp: 'HP'
    };
    return mapa[chaveNormalizada] || chaveNormalizada;
}

function listarSkillsPassivasJogador(playerInfo, bancoHabilidades) {
    const skillsObj = playerInfo?.skills || playerInfo?.player?.skills;
    if (!skillsObj || typeof skillsObj !== 'object' || !bancoHabilidades || typeof bancoHabilidades !== 'object') {
        return [];
    }

    const idsPossuidos = new Set();
    const nomesPossuidos = new Set();

    for (const [chave, valor] of Object.entries(skillsObj)) {
        if (!valor) continue;
        idsPossuidos.add(chave);
        nomesPossuidos.add(normalizarTexto(chave));
        if (typeof valor === 'string') {
            nomesPossuidos.add(normalizarTexto(valor));
        } else if (typeof valor === 'object' && valor.nome) {
            nomesPossuidos.add(normalizarTexto(valor.nome));
        }
    }

    const passivas = [];
    const jaAdicionadas = new Set();

    for (const [, subs] of entradasObjeto(bancoHabilidades)) {
        for (const [, skills] of entradasObjeto(subs)) {
            for (const [id, skill] of entradasObjeto(skills)) {
                const categoria = normalizarTexto(skill.categoria);
                if (categoria !== 'passiva') continue;

                const nomeNorm = normalizarTexto(skill.nome);
                const possui = idsPossuidos.has(id) || (nomeNorm && nomesPossuidos.has(nomeNorm));

                if (possui && !jaAdicionadas.has(id)) {
                    jaAdicionadas.add(id);
                    passivas.push({ id, skill });
                }
            }
        }
    }

    return passivas;
}

function aplicarPassivasNoJogador(playerInfo, arenaPlayer, bancoHabilidades) {
    const statsBase = playerInfo?.player?.stats || playerInfo?.stats || {};

    arenaPlayer.str = Number(arenaPlayer.str ?? statsBase.str ?? 0);
    arenaPlayer.res = Number(arenaPlayer.res ?? statsBase.res ?? 0);
    arenaPlayer.dex = Number(arenaPlayer.dex ?? statsBase.dex ?? 0);
    arenaPlayer.agi = Number(arenaPlayer.agi ?? statsBase.agi ?? 0);
    arenaPlayer.sta = Number(arenaPlayer.sta ?? statsBase.sta ?? statsBase.stm ?? 100);
    arenaPlayer.hp = Number(arenaPlayer.hp ?? statsBase.hp ?? 100);

    const passivas = listarSkillsPassivasJogador(playerInfo, bancoHabilidades);
    const cardsPassivas = [];

    for (const { skill } of passivas) {
        const linhasAtributos = [];
        const attrsSkill = skill.atributos;

        if (attrsSkill && typeof attrsSkill === 'object') {
            const modsPorChave = {};
            for (const [chaveRaw, valorRaw] of Object.entries(attrsSkill)) {
                const chaveNorm = normalizarChaveAtributo(chaveRaw);
                if (!chaveNorm) continue;

                const mod = Number(valorRaw);
                if (!Number.isFinite(mod) || mod === 0) continue;

                modsPorChave[chaveNorm] = (modsPorChave[chaveNorm] || 0) + mod;
            }

            for (const chaveNorm of ORDEM_ATRIBUTOS_PASSIVA) {
                const mod = modsPorChave[chaveNorm];
                if (!mod) continue;

                const valorAntes = Number(arenaPlayer[chaveNorm]) || 0;
                const valorDepois = valorAntes + mod;
                arenaPlayer[chaveNorm] = valorDepois;

                const sinal = mod > 0 ? '+' : '-';
                const absMod = Math.abs(mod);
                const rotulo = obterRotuloAtributo(chaveNorm);

                linhasAtributos.push(`> ${rotulo}: ${valorAntes} ${sinal} ${absMod} = ${valorDepois}`);
            }
        }

        cardsPassivas.push({
            skill,
            linhasAtributos
        });
    }

    return cardsPassivas;
}

async function enviarCardPassivaArena(sock, from, itemPassiva) {
    try {
        const { skill, linhasAtributos } = itemPassiva;
        const nomeFormatado = String(skill?.nome || 'PASSIVA').toUpperCase();
        const descricao = String(skill?.description || skill?.descricao || '').trim();

        let caption = `*${nomeFormatado}*`;
        if (descricao) {
            caption += `\n\n${descricao}`;
        }
        if (linhasAtributos && linhasAtributos.length > 0) {
            caption += `\n\n${linhasAtributos.join('\n')}`;
        }

        const imagemBuffer = await obterBufferImagemHabilidade(skill);

        if (imagemBuffer) {
            await sock.sendMessage(from, { image: imagemBuffer, caption });
        } else {
            await sock.sendMessage(from, { text: caption });
        }
    } catch (e) {
        console.error('Erro ao enviar card de passiva:', e.message);
    }
}

function limparTimersBatalha(bat) {
    if (!bat) return;
    if (bat.timerApresentacao) clearTimeout(bat.timerApresentacao);
    if (bat.timerTurno) clearTimeout(bat.timerTurno);
    bat.timerApresentacao = null;
    bat.timerTurno = null;
}

function obterHorarioTermino(minutosAdicionais = 30) {
    const agora = new Date();
    const horarioTermino = new Date(agora.getTime() + (minutosAdicionais * 60 * 1000) - (3 * 60 * 60 * 1000));
    const horas = String(horarioTermino.getUTCHours()).padStart(2, '0');
    const minutos = String(horarioTermino.getUTCMinutes()).padStart(2, '0');
    return `${horas}:${minutos}`;
}

function calcularEssencias(turno) {
    const ess = (Number(turno) || 1) + 3;
    return Math.min(10, ess);
}

function normalizarGastosJogador(playerObj) {
    if (!playerObj || typeof playerObj !== 'object') return [];
    const raw = playerObj.gastosStmTurno;
    if (!raw) {
        playerObj.gastosStmTurno = [];
        return [];
    }
    const lista = Array.isArray(raw) ? raw : Object.values(raw);
    const normalizada = lista
        .filter(item => item && typeof item === 'object' && item.skill)
        .map(item => ({
            skill: String(item.skill).trim(),
            gasto: Number(item.gasto) || 0
        }));
    playerObj.gastosStmTurno = normalizada;
    return normalizada;
}

function normalizarEquipamentosJogador(playerObj) {
    if (!playerObj || typeof playerObj !== 'object') return [];
    const raw = playerObj.equipamentosAtivos;
    if (!raw) {
        playerObj.equipamentosAtivos = [];
        return [];
    }
    const lista = Array.isArray(raw) ? raw : Object.values(raw);
    const normalizada = lista
        .filter(item => item && typeof item === 'object' && item.nome)
        .map(item => ({
            id: item.id || '',
            nome: String(item.nome).trim(),
            modo: normalizarTexto(item.modo || item.tipo),
            tipo: normalizarTexto(item.tipo),
            atkBase: Number(item.atkBase) || 0,
            defBase: Number(item.defBase ?? item.atkBase) || 0,
            description: String(item.description || '').trim(),
            img: String(item.img || '').trim(),
            turnoEquipado: Number(item.turnoEquipado) || 1
        }));
    playerObj.equipamentosAtivos = normalizada;
    return normalizada;
}

function normalizarSuportesJogador(playerObj) {
    if (!playerObj || typeof playerObj !== 'object') return [];
    const raw = playerObj.suportesAtivos;
    if (!raw) {
        playerObj.suportesAtivos = [];
        return [];
    }
    const lista = Array.isArray(raw) ? raw : Object.values(raw);
    const normalizada = lista
        .filter(item => item && typeof item === 'object' && item.nome)
        .map(item => ({
            id: item.id || '',
            nome: String(item.nome).trim(),
            img: String(item.img || '').trim(),
            duracao: Number(item.duracao) || 0,
            turnoAtivado: Number(item.turnoAtivado) || 1
        }))
        .filter(item => item.duracao >= 1);
    playerObj.suportesAtivos = normalizada;
    return normalizada;
}

function normalizarEfeitosJogador(playerObj) {
    if (!playerObj || typeof playerObj !== 'object') return [];
    const raw = playerObj.efeitosAtivos;
    if (!raw) {
        playerObj.efeitosAtivos = [];
        return [];
    }
    const lista = Array.isArray(raw) ? raw : Object.values(raw);
    const normalizada = lista
        .filter(item => item && typeof item === 'object' && item.nome)
        .map(item => ({
            chave: String(item.chave || normalizarTexto(item.nome)).trim(),
            nome: String(item.nome).trim(),
            emoji: String(item.emoji || '').trim(),
            duracao: Math.floor(Number(item.duracao) || 0),
            turnoAtivado: Number(item.turnoAtivado) || 1,
            turnoEfeito: Number(item.turnoEfeito) >= 1 ? Math.floor(Number(item.turnoEfeito)) : 1,
            origemSkill: String(item.origemSkill || '').trim(),
            atributos: item.atributos && typeof item.atributos === 'object' ? item.atributos : null,
            deltasAplicados: item.deltasAplicados && typeof item.deltasAplicados === 'object' ? item.deltasAplicados : null
        }))
        .filter(item => item.duracao >= 1);
    playerObj.efeitosAtivos = normalizada;
    return normalizada;
}

function reverterEfeitoNoJogador(arenaPlayer, efeito) {
    if (!arenaPlayer || !efeito || !efeito.deltasAplicados || typeof efeito.deltasAplicados !== 'object') {
        return;
    }

    for (const chaveNorm of ATRIBUTOS_REVERTIVEIS_EFEITO) {
        const delta = Number(efeito.deltasAplicados[chaveNorm]);
        if (!Number.isFinite(delta) || delta === 0) continue;

        const valorAtual = Number(arenaPlayer[chaveNorm]) || 0;
        arenaPlayer[chaveNorm] = Math.max(0, valorAtual - delta);
    }
}

function avancarEfeitosAtivosJogador(arenaPlayer) {
    const efeitos = normalizarEfeitosJogador(arenaPlayer);
    if (!efeitos.length) return false;

    const restantes = [];
    for (const ef of efeitos) {
        const proximoTurno = (Number(ef.turnoEfeito) || 1) + 1;
        if (proximoTurno <= ef.duracao) {
            restantes.push({
                ...ef,
                turnoEfeito: proximoTurno
            });
        } else {
            reverterEfeitoNoJogador(arenaPlayer, ef);
        }
    }

    arenaPlayer.efeitosAtivos = restantes;
    return true;
}

function normalizarArenaDados(arenaObj) {
    if (!arenaObj || typeof arenaObj !== 'object') return arenaObj;
    if (arenaObj.p1) {
        normalizarGastosJogador(arenaObj.p1);
        normalizarEquipamentosJogador(arenaObj.p1);
        normalizarSuportesJogador(arenaObj.p1);
        normalizarEfeitosJogador(arenaObj.p1);
    }
    if (arenaObj.p2) {
        normalizarGastosJogador(arenaObj.p2);
        normalizarEquipamentosJogador(arenaObj.p2);
        normalizarSuportesJogador(arenaObj.p2);
        normalizarEfeitosJogador(arenaObj.p2);
    }
    return arenaObj;
}

async function enviarSuportesAtivosJogador(sock, from, arenaPlayer, turnoAtual = 1) {
    const suportes = normalizarSuportesJogador(arenaPlayer);
    if (!suportes.length) return false;

    const turnoNum = Number(turnoAtual) || 1;
    const suportesRestantes = [];
    let houveAlteracao = false;

    for (const sup of suportes) {
        const turnoAtivado = Number(sup.turnoAtivado) || 1;
        const duracao = Number(sup.duracao) || 0;
        const turnoSkill = (turnoNum - turnoAtivado) + 1;

        if (turnoSkill > duracao) {
            houveAlteracao = true;
            continue;
        }

        if (turnoAtivado !== turnoNum && turnoSkill >= 1 && turnoSkill <= duracao) {
            try {
                const nomeFormatado = String(sup.nome).toUpperCase();
                const caption = `*${nomeFormatado}*\n\n> Turno ${turnoSkill}/${duracao}`;

                const imagemBuffer = await obterBufferImagemHabilidade(sup);
                if (imagemBuffer) {
                    await sock.sendMessage(from, { image: imagemBuffer, caption });
                } else {
                    await sock.sendMessage(from, { text: caption });
                }
            } catch (e) {
                console.error(`Erro ao enviar skill ativa "${sup?.nome}":`, e.message);
            }
        }

        if (turnoSkill < duracao) {
            suportesRestantes.push(sup);
        } else {
            houveAlteracao = true;
        }
    }

    if (houveAlteracao) {
        arenaPlayer.suportesAtivos = suportesRestantes;
    }

    return houveAlteracao;
}

async function enviarEquipamentosAtivosJogador(sock, from, arenaPlayer, turnoAtual = null) {
    const equipamentos = normalizarEquipamentosJogador(arenaPlayer);
    if (!equipamentos.length) return;

    const forAtual = Number(arenaPlayer?.str) || 0;

    for (const eq of equipamentos) {
        if (turnoAtual !== null && Number(eq.turnoEquipado) === Number(turnoAtual)) {
            continue;
        }

        try {
            const nomeFormatado = String(eq.nome).toUpperCase();
            let caption = '';

            if (eq.modo === 'ofensivo') {
                const ataqueTotal = (Number(eq.atkBase) || 0) + forAtual;
                caption = `*${nomeFormatado}*\n\n> Atk: ${eq.atkBase} + ${forAtual} (For) = ${ataqueTotal}`;
            } else if (eq.modo === 'suporte') {
                caption = `*${nomeFormatado}*\n\nEquipado.`;
            } else {
                continue;
            }

            const imagemBuffer = await obterBufferImagemHabilidade(eq);
            if (imagemBuffer) {
                await sock.sendMessage(from, { image: imagemBuffer, caption });
            } else {
                await sock.sendMessage(from, { text: caption });
            }
        } catch (e) {
            console.error(`Erro ao enviar equipamento ativo "${eq?.nome}":`, e.message);
        }
    }
}

function iniciarEstruturaBatalha(grupoJid, p1, p2, tipo = 'PVP', sock = null) {
    limparTimersBatalha(batalhas[grupoJid]);

    const essenciasIniciais = calcularEssencias(1);

    const novaBatalha = {
        grupoJid,
        tipo,
        p1: { lid: p1.lid, numero: p1.numero, nome: p1.nome, uid: p1.uid, cooldowns: {}, essencias: essenciasIniciais, gastosStmTurno: [], equipamentosAtivos: [], suportesAtivos: [], efeitosAtivos: [] },
        p2: { lid: p2.lid, numero: p2.numero, nome: p2.nome, uid: p2.uid, cooldowns: {}, essencias: essenciasIniciais, gastosStmTurno: [], equipamentosAtivos: [], suportesAtivos: [], efeitosAtivos: [] },
        fase: 'apresentacao',
        jogadorVez: 1,
        turnoAtual: 1,
        sock
    };

    novaBatalha.timerApresentacao = setTimeout(async () => {
        if (batalhas[grupoJid] && batalhas[grupoJid].fase === 'apresentacao') {
            await comecarCombateDeFato(grupoJid, sock);
        }
    }, 5 * 60 * 1000);

    batalhas[grupoJid] = novaBatalha;
    return novaBatalha;
}

async function comecarCombateDeFato(grupoJid, sock) {
    const bat = batalhas[grupoJid];
    if (!bat) return;

    if (bat.timerApresentacao) clearTimeout(bat.timerApresentacao);
    bat.timerApresentacao = null;

    const socketParaEnviar = sock || bat.sock;

    let playersData = {};
    let bancoHabilidades = {};
    try {
        const [playersRes, habilidadesRes] = await Promise.all([
            axios.get(`${FIREBASE_URL}/players.json`),
            axios.get(`${FIREBASE_URL}/habilidades.json`)
        ]);
        playersData = playersRes.data || {};
        bancoHabilidades = habilidadesRes.data || {};
    } catch (e) {
        console.error('Erro ao buscar dados dos players/habilidades para inicio do combate:', e.message);
    }

    const uidP1 = bat.p1.uid || buscarUidPlayer(playersData, bat.p1.numero || bat.p1.lid);
    const uidP2 = bat.p2.uid || buscarUidPlayer(playersData, bat.p2.numero || bat.p2.lid);

    if (uidP1) bat.p1.uid = uidP1;
    if (uidP2) bat.p2.uid = uidP2;

    const p1Info = uidP1 ? playersData[uidP1] : null;
    const p2Info = uidP2 ? playersData[uidP2] : null;

    const essenciasTurno1 = calcularEssencias(1);
    bat.turnoAtual = 1;
    bat.p1.essencias = essenciasTurno1;
    bat.p2.essencias = essenciasTurno1;
    bat.p1.gastosStmTurno = [];
    bat.p2.gastosStmTurno = [];
    bat.p1.equipamentosAtivos = [];
    bat.p2.equipamentosAtivos = [];
    bat.p1.suportesAtivos = [];
    bat.p2.suportesAtivos = [];
    bat.p1.efeitosAtivos = [];
    bat.p2.efeitosAtivos = [];

    const cardsPassivasP1 = p1Info ? aplicarPassivasNoJogador(p1Info, bat.p1, bancoHabilidades) : [];
    const cardsPassivasP2 = p2Info ? aplicarPassivasNoJogador(p2Info, bat.p2, bancoHabilidades) : [];

    const agiDexP1 = (Number(bat.p1.agi) || 0) + (Number(bat.p1.dex) || 0);
    const agiDexP2 = (Number(bat.p2.agi) || 0) + (Number(bat.p2.dex) || 0);

    let primeiroEscolhido = 1;
    let textoDetalheIniciativa = '';

    if (agiDexP1 > agiDexP2) {
        primeiroEscolhido = 1;
        textoDetalheIniciativa = `⚡ *${bat.p1.nome}* possui a maior soma de Agi + Dex (${agiDexP1} contra ${agiDexP2}) e começa atacando!`;
    } else if (agiDexP2 > agiDexP1) {
        primeiroEscolhido = 2;
        textoDetalheIniciativa = `⚡ *${bat.p2.nome}* possui a maior soma de Agi + Dex (${agiDexP2} contra ${agiDexP1}) e começa atacando!`;
    } else {
        primeiroEscolhido = Math.random() < 0.5 ? 1 : 2;
        const nomeSorteado = primeiroEscolhido === 1 ? bat.p1.nome : bat.p2.nome;
        textoDetalheIniciativa = `⚖️ Houve um empate na soma de Agi + Dex (${agiDexP1} x ${agiDexP2}). No sorteio, *${nomeSorteado}* tirou a sorte e começa!`;
    }

    bat.fase = 'em_combate';
    bat.jogadorVez = primeiroEscolhido;
    bat.primeiroDoCombate = primeiroEscolhido;

    if (socketParaEnviar) {
        if (p1Info) {
            await enviarCardApresentacaoArena(socketParaEnviar, grupoJid, p1Info, bat.p1);
            for (const passivaItem of cardsPassivasP1) {
                await enviarCardPassivaArena(socketParaEnviar, grupoJid, passivaItem);
            }
        }
        if (p2Info) {
            await enviarCardApresentacaoArena(socketParaEnviar, grupoJid, p2Info, bat.p2);
            for (const passivaItem of cardsPassivasP2) {
                await enviarCardPassivaArena(socketParaEnviar, grupoJid, passivaItem);
            }
        }

        await socketParaEnviar.sendMessage(grupoJid, { text: textoDetalheIniciativa });
    }

    const horarioFim = obterHorarioTermino(30);
    const jogadorVezNome = bat.jogadorVez === 1 ? (bat.p1?.nome || 'Jogador 1') : (bat.p2?.nome || 'Jogador 2');
    const jogadorVezObj = bat.jogadorVez === 1 ? bat.p1 : bat.p2;

    const msg = `🔄 *— TURNO ${bat.turnoAtual} —* 🔄\n\n` +
                `VEZ DE *${jogadorVezNome.toUpperCase()}*\n\n` +
                `> Essências: ${jogadorVezObj.essencias}\n` +
                `> Término: ${horarioFim} (UTC-3)`;

    if (socketParaEnviar) {
        await socketParaEnviar.sendMessage(grupoJid, { text: msg });
    }

    iniciarTimerTurnoMaximo(grupoJid, socketParaEnviar);
    await salvarArenaAtiva(grupoJid, bat);
}

function iniciarTimerTurnoMaximo(grupoJid, sock) {
    const bat = batalhas[grupoJid];
    if (!bat) return;

    if (bat.timerTurno) clearTimeout(bat.timerTurno);

    bat.timerTurno = setTimeout(async () => {
        const b = batalhas[grupoJid];
        if (b && b.fase === 'em_combate') {
            const socketParaEnviar = sock || b.sock;
            const perdedor = b.jogadorVez === 1 ? b.p1 : b.p2;
            const vencedor = b.jogadorVez === 1 ? b.p2 : b.p1;

            if (socketParaEnviar) {
                await socketParaEnviar.sendMessage(grupoJid, {
                    text: `⏰ *TEMPO ESGOTADO!* O jogador *${perdedor?.nome}* excedeu o limite de 30 minutos do turno.\n\n🏆 Vitória concedida a *${vencedor?.nome}*!`
                });
            }

            limparTimersBatalha(b);
            await resetarArenaAguardando(grupoJid, b);
        }
    }, 30 * 60 * 1000);
}

async function obterArenaAtiva(grupoJid) {
    const chaveGrupo = grupoJid.replace('@g.us', '');
    try {
        const res = await axios.get(`${FIREBASE_URL}/arenas_ativas/${chaveGrupo}.json`);
        if (res.data) {
            const dadosFirebase = { ...res.data };
            if (!Object.prototype.hasOwnProperty.call(dadosFirebase, 'p1')) {
                dadosFirebase.p1 = batalhas[grupoJid]?.p1 || {};
            }
            if (!Object.prototype.hasOwnProperty.call(dadosFirebase, 'p2')) {
                dadosFirebase.p2 = batalhas[grupoJid]?.p2 || {};
            }
            if (dadosFirebase.p1 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p1, 'gastosStmTurno')) {
                dadosFirebase.p1.gastosStmTurno = batalhas[grupoJid]?.p1?.gastosStmTurno || [];
            }
            if (dadosFirebase.p2 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p2, 'gastosStmTurno')) {
                dadosFirebase.p2.gastosStmTurno = batalhas[grupoJid]?.p2?.gastosStmTurno || [];
            }
            if (dadosFirebase.p1 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p1, 'equipamentosAtivos')) {
                dadosFirebase.p1.equipamentosAtivos = batalhas[grupoJid]?.p1?.equipamentosAtivos || [];
            }
            if (dadosFirebase.p2 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p2, 'equipamentosAtivos')) {
                dadosFirebase.p2.equipamentosAtivos = batalhas[grupoJid]?.p2?.equipamentosAtivos || [];
            }
            if (dadosFirebase.p1 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p1, 'suportesAtivos')) {
                dadosFirebase.p1.suportesAtivos = batalhas[grupoJid]?.p1?.suportesAtivos || [];
            }
            if (dadosFirebase.p2 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p2, 'suportesAtivos')) {
                dadosFirebase.p2.suportesAtivos = batalhas[grupoJid]?.p2?.suportesAtivos || [];
            }
            if (dadosFirebase.p1 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p1, 'efeitosAtivos')) {
                dadosFirebase.p1.efeitosAtivos = batalhas[grupoJid]?.p1?.efeitosAtivos || [];
            }
            if (dadosFirebase.p2 && !Object.prototype.hasOwnProperty.call(dadosFirebase.p2, 'efeitosAtivos')) {
                dadosFirebase.p2.efeitosAtivos = batalhas[grupoJid]?.p2?.efeitosAtivos || [];
            }
            batalhas[grupoJid] = normalizarArenaDados({ ...(batalhas[grupoJid] || {}), ...dadosFirebase });
            return batalhas[grupoJid];
        }
        return batalhas[grupoJid] ? normalizarArenaDados(batalhas[grupoJid]) : null;
    } catch (e) {
        return batalhas[grupoJid] ? normalizarArenaDados(batalhas[grupoJid]) : null;
    }
}

async function salvarArenaAtiva(grupoJid, dadosBatalha) {
    const chaveGrupo = grupoJid.replace('@g.us', '');
    normalizarArenaDados(dadosBatalha);
    batalhas[grupoJid] = dadosBatalha;
    
    const dadosParaSalvar = { ...dadosBatalha };
    delete dadosParaSalvar.sock;
    delete dadosParaSalvar.timerApresentacao;
    delete dadosParaSalvar.timerTurno;

    try {
        await axios.put(`${FIREBASE_URL}/arenas_ativas/${chaveGrupo}.json`, dadosParaSalvar);
    } catch (e) {
        console.error('Erro ao salvar arena no Firebase:', e.message);
    }
}

async function resetarArenaAguardando(grupoJid, batAtual) {
    const indexArena = GRUPOS_ARENA.indexOf(grupoJid) + 1;
    const arenaReset = {
        numeroArena: batAtual?.numeroArena || (indexArena > 0 ? indexArena : 1),
        nomeArena: batAtual?.nomeArena || `Arena ${indexArena > 0 ? indexArena : 1}`,
        fase: "aguardando",
        grupoJid: grupoJid,
        jogadorVez: 1,
        tipo: "PVP",
        turnoAtual: 0
    };
    await salvarArenaAtiva(grupoJid, arenaReset);
}

function formatarListaEfeitosAtivosCard(arenaPlayer) {
    const efeitos = normalizarEfeitosJogador(arenaPlayer);
    if (!efeitos.length) return '';

    const linhas = efeitos
        .filter(ef => ef.duracao >= 1 && ef.turnoEfeito <= ef.duracao)
        .map(ef => {
            const sufixo = `(${ef.turnoEfeito}/${ef.duracao})`;
            return ef.emoji ? `> ${ef.emoji} ${ef.nome} ${sufixo}` : `> ${ef.nome} ${sufixo}`;
        });

    if (!linhas.length) return '';
    return `\n\n${linhas.join('\n')}`;
}

function formatarListaGastosStm(arenaPlayer) {
    const itens = normalizarGastosJogador(arenaPlayer);
    const linhas = itens.map(item => `-${Number(item.gasto) || 0} Stm ${String(item.skill).trim()}`);

    if (!linhas.length) return '';
    return `\n\n${linhas.join('\n')}`;
}

async function enviarCardApresentacaoArena(sock, from, playerInfo, arenaPlayer) {
    try {
        if (!playerInfo) return;

        const character = playerInfo.character || {};
        const stats = playerInfo.stats || {};

        const charName = (character.charName || playerInfo.nome || 'Lutador').toUpperCase();

        const str = arenaPlayer?.str ?? stats.str ?? 0;
        const res = arenaPlayer?.res ?? stats.res ?? 0;
        const dex = arenaPlayer?.dex ?? stats.dex ?? 0;
        const agi = arenaPlayer?.agi ?? stats.agi ?? 0;
        const sta = arenaPlayer?.sta ?? stats.sta ?? stats.stm ?? 0;
        const hp = arenaPlayer?.hp ?? stats.hp ?? 0;

        let caption = `*${charName}*\n\n` +
                      `> For: ${str} | Res: ${res}\n` +
                      `> Dex: ${dex} | Agi: ${agi}\n` +
                      `> Stm: ${sta} | HP: ${hp}`;

        caption += formatarListaEfeitosAtivosCard(arenaPlayer);
        caption += formatarListaGastosStm(arenaPlayer);

        const imagemBuffer = await obterBufferImagemPersonagem(character);

        if (imagemBuffer) {
            await sock.sendMessage(from, { image: imagemBuffer, caption: caption });
        } else {
            await sock.sendMessage(from, { text: caption });
        }
    } catch (e) {
        console.error('Erro ao enviar card de apresentação:', e.message);
    }
}

async function iniciarCombateAposAceitar(sock, from, desafio, tipo = 'PVP') {
    const arenaAtiva = await obterArenaAtiva(from);

    const essenciasIniciais = calcularEssencias(1);
    const p1 = { 
        lid: desafio.desafianteLid || desafio.p1Lid, 
        numero: desafio.desafianteNum || desafio.p1Num, 
        nome: desafio.desafianteNome || desafio.p1Nome,
        uid: desafio.desafianteUid || desafio.p1Uid,
        cooldowns: {},
        essencias: essenciasIniciais,
        gastosStmTurno: [],
        equipamentosAtivos: [],
        suportesAtivos: [],
        efeitosAtivos: []
    };
    const p2 = { 
        lid: desafio.desafiadoLid || desafio.p2Lid, 
        numero: desafio.desafiadoNum || desafio.p2Num, 
        nome: desafio.desafiadoNome || desafio.p2Nome,
        uid: desafio.desafiadoUid || desafio.p2Uid,
        cooldowns: {},
        essencias: essenciasIniciais,
        gastosStmTurno: [],
        equipamentosAtivos: [],
        suportesAtivos: [],
        efeitosAtivos: []
    };

    const indexArena = GRUPOS_ARENA.indexOf(from) + 1;
    const nomeArena = tipo === 'COLISEU' 
        ? 'COLISEU' 
        : (arenaAtiva?.nomeArena || (indexArena > 0 ? `ARENA ${indexArena}` : 'ARENA'));

    const dadosBatalha = {
        ...(arenaAtiva || {}),
        ...iniciarEstruturaBatalha(from, p1, p2, tipo, sock),
        fase: 'apresentacao',
        numeroArena: arenaAtiva?.numeroArena || indexArena,
        nomeArena: nomeArena
    };

    await salvarArenaAtiva(from, dadosBatalha);

    const msgInicio = tipo === 'COLISEU'
        ? `⚔️ COMBATE INICIADO NO COLISEU! ⚔️\n\n${p1.nome}\n———VS———\n${p2.nome}\n\nApresentem os vossos cards em 5 minutos ou digitem !iniciar.`
        : tipo === 'ATIVIDADE'
            ? `⚔️ *COMBATE DE ATIVIDADE NA ${nomeArena.toUpperCase()}!* ⚔️\n\n${p1.nome} (${p1.faccao || ''})\n———VS———\n${p2.nome} (${p2.faccao || ''})\n\nApresentem seus cards em *5 minutos* ou digitem *!iniciar*.`
            : `⚔️ *COMBATE INICIADO NA ${nomeArena.toUpperCase()}!* ⚔️\n\n${p1.nome}\n———VS———\n${p2.nome}\n\nApresentem os vossos cards em *5 minutos* ou digitem *!iniciar*.`;

    await sock.sendMessage(from, { text: msgInicio });

    return true;
}

async function handleCombatesCommands(sock, m, text, from) {
    if (text.startsWith('!amistoso')) {
        const mentionedJid = m.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        if (!mentionedJid) {
            return await sock.sendMessage(from, { text: '❌ Mencione um jogador! Ex: !amistoso @Jogador' }, { quoted: m });
        }

        const batAtual = await obterArenaAtiva(from);
        if (batAtual && batAtual.fase && batAtual.fase !== 'aguardando') {
            return await sock.sendMessage(from, { text: '⚠️ Já existe um combate em andamento neste grupo!' }, { quoted: m });
        }

        const senderId = obterJidEfetivo(m, from);
        const senderLimpo = limparId(senderId);
        const targetLimpo = limparId(mentionedJid);

        if (senderLimpo === targetLimpo) {
            return await sock.sendMessage(from, { text: '❌ Você não pode iniciar um amistoso contra si mesmo!' }, { quoted: m });
        }

        let playersData = {};
        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            playersData = playersRes.data || {};
        } catch (e) {
            console.error('Erro ao buscar players no !amistoso:', e.message);
        }

        const uid1 = buscarUidPlayer(playersData, senderId);
        const uid2 = buscarUidPlayer(playersData, mentionedJid);

        const p1Data = uid1 ? playersData[uid1] : null;
        const p2Data = uid2 ? playersData[uid2] : null;

        const desafio = {
            desafianteLid: p1Data?.number?.LID || senderId,
            desafianteNum: p1Data?.number?.n || senderLimpo,
            desafianteNome: p1Data?.character?.charName || p1Data?.nome || m.pushName || senderLimpo,
            desafianteUid: uid1 || null,
            desafiadoLid: p2Data?.number?.LID || mentionedJid,
            desafiadoNum: p2Data?.number?.n || targetLimpo,
            desafiadoNome: p2Data?.character?.charName || p2Data?.nome || targetLimpo,
            desafiadoUid: uid2 || null
        };

        await iniciarCombateAposAceitar(sock, from, desafio, 'AMISTOSO');
        return true;
    }

    if (text === '!iniciar') {
        const bat = await obterArenaAtiva(from);
        if (!bat) {
            return await sock.sendMessage(from, { text: '❌ Nenhuma arena ativa neste grupo para iniciar.' }, { quoted: m });
        }

        if (bat.fase === 'apresentacao' || bat.fase === 'aguardando' || !bat.fase) {
            await comecarCombateDeFato(from, sock);
            return true;
        } else if (bat.fase === 'em_combate') {
            return await sock.sendMessage(from, { text: '⚠️ O combate já está em andamento!' }, { quoted: m });
        }
        return true;
    }

    if (text === '!prox') {
        const bat = await obterArenaAtiva(from);
        if (!bat || bat.fase !== 'em_combate') return true;

        const vezAnterior = bat.jogadorVez;
        const jogadorQueCombouObj = bat[`p${vezAnterior}`];

        // Troca de jogador
        if (bat.jogadorVez === 1) {
            bat.jogadorVez = 2;
        } else {
            bat.jogadorVez = 1;
        }

        const completouCicloTurno = bat.jogadorVez === (bat.primeiroDoCombate || 1);

        // Decrementa cooldowns do jogador que VAI JOGAR AGORA
        const proximoJogadorObj = bat[`p${bat.jogadorVez}`];
        if (proximoJogadorObj && proximoJogadorObj.cooldowns) {
            for (const skillNomeId of Object.keys(proximoJogadorObj.cooldowns)) {
                proximoJogadorObj.cooldowns[skillNomeId] -= 1;
                if (proximoJogadorObj.cooldowns[skillNomeId] <= 0) {
                    delete proximoJogadorObj.cooldowns[skillNomeId];
                }
            }
        }

        await salvarArenaAtiva(from, bat);

        // 1. Envia as skills de suporte/suplementar ativas, depois os equipamentos ativos e por fim o Card do jogador que combou
        let houveAlteracaoSuportes = false;
        try {
            const playersRes = await axios.get(`${FIREBASE_URL}/players.json`);
            const playersData = playersRes.data || {};
            const uidCombou = jogadorQueCombouObj?.uid || buscarUidPlayer(playersData, jogadorQueCombouObj?.numero || jogadorQueCombouObj?.lid);

            houveAlteracaoSuportes = await enviarSuportesAtivosJogador(sock, from, jogadorQueCombouObj, bat.turnoAtual);
            await enviarEquipamentosAtivosJogador(sock, from, jogadorQueCombouObj, bat.turnoAtual);

            if (uidCombou && playersData[uidCombou]) {
                await enviarCardApresentacaoArena(sock, from, playersData[uidCombou], jogadorQueCombouObj);
            }
        } catch (e) {
            console.error('Erro ao buscar dados do jogador que combou no !prox:', e.message);
        }

        // Avança os turnos dos efeitos ativos do jogador que acabou de combar e remove os expirados
        const houveAlteracaoEfeitos = avancarEfeitosAtivosJogador(jogadorQueCombouObj);

        // Se a vez voltar para quem abriu o combate, avança 1 Turno completo e reseta os gastos do turno no Firebase
        if (completouCicloTurno) {
            bat.turnoAtual = (bat.turnoAtual || 1) + 1;
            const novasEssencias = calcularEssencias(bat.turnoAtual);
            if (bat.p1) {
                bat.p1.essencias = novasEssencias;
                bat.p1.gastosStmTurno = [];
            }
            if (bat.p2) {
                bat.p2.essencias = novasEssencias;
                bat.p2.gastosStmTurno = [];
            }
            await salvarArenaAtiva(from, bat);
        } else if (houveAlteracaoSuportes || houveAlteracaoEfeitos) {
            await salvarArenaAtiva(from, bat);
        }

        // 2. Envia a mensagem do novo turno com as essências individuais atualizadas
        const nomeDoVez = proximoJogadorObj?.nome || `Jogador ${bat.jogadorVez}`;
        const horarioFim = obterHorarioTermino(30);
        const essenciasAtuais = proximoJogadorObj?.essencias ?? calcularEssencias(bat.turnoAtual);

        const msgNovoTurno = `🔄 *— TURNO ${bat.turnoAtual} —* 🔄\n\nVEZ DE *${nomeDoVez.toUpperCase()}*\n\n> Essências: ${essenciasAtuais}\n> Término: ${horarioFim} (UTC-3)`;
        await sock.sendMessage(from, { text: msgNovoTurno });

        // 3. Envia a Cooldown List do jogador que VAI JOGAR AGORA por último
        let cdTexto = '⏳ *COOLDOWN LIST* ⏳\n\n';
        const cdsProximo = proximoJogadorObj?.cooldowns || {};
        const skillsComCd = Object.entries(cdsProximo);

        if (skillsComCd.length === 0) {
            cdTexto += 'Nenhuma habilidade em recarga.';
        } else {
            cdTexto += skillsComCd.map(([nome, turnos]) => `➔ *${nome}*: ${turnos} turno(s)`).join('\n');
        }
        await sock.sendMessage(from, { text: cdTexto });

        iniciarTimerTurnoMaximo(from, sock);
        return true;
    }

    if (text.startsWith('!win')) {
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
            await resetarArenaAguardando(from, bat);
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
            await resetarArenaAguardando(from, bat);
            return true;
        }

        let alterouRanking = false;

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
        } 
        else {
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
        }

        const msgSubiuRank = alterouRanking ? ' e subiu 1 posição no ranking!' : '!';
        const msgWin = `🏆 *VITÓRIA DECLARADA!* 🏆\n\n` +
                       `O jogador *${nomeVencedor}* venceu o combate após ${bat.turnoAtual || 1} rodada${(bat.turnoAtual || 1) > 1 ? 's' : ''}${msgSubiuRank}\n\n` +
                       `RECOMPENSAS DO COMBATE:\n` +
                       `💰 +฿ ${RECOMPENSA_ARENA_SALDO.toLocaleString('pt-BR')}\n` +
                       `✨ +${RECOMPENSA_ARENA_EXP} EXP`;

        await sock.sendMessage(from, { text: msgWin });

        limparTimersBatalha(bat);
        await resetarArenaAguardando(from, bat);
        return true;
    }

    if (text === '!fimcombate') {
        const bat = await obterArenaAtiva(from);
        if (!bat) return true;

        const desafioKey1 = `${bat.p1?.numero}_VS_${bat.p2?.numero}`;
        const desafioKey2 = `${bat.p1?.lid}_VS_${bat.p2?.lid}`;

        await axios.delete(`${FIREBASE_URL}/desafios/${desafioKey1}.json`).catch(() => {});
        await axios.delete(`${FIREBASE_URL}/desafios/${desafioKey2}.json`).catch(() => {});
        await axios.delete(`${FIREBASE_URL}/desafios_coliseu/${desafioKey1}.json`).catch(() => {});
        await axios.delete(`${FIREBASE_URL}/desafios_coliseu/${desafioKey2}.json`).catch(() => {});

        limparTimersBatalha(bat);
        await resetarArenaAguardando(from, bat);
        await sock.sendMessage(from, { text: '🏳️ *Combate encerrado com sucesso!* ' }, { quoted: m });
        return true;
    }

    return false;
}

module.exports = { 
    handleCombatesCommands,
    iniciarEstruturaBatalha,
    iniciarCombateAposAceitar,
    obterArenaAtiva,
    salvarArenaAtiva,
    resetarArenaAguardando,
    limparTimersBatalha,
    limparId,
    buscarUidPlayer,
    calcularEssencias
};
