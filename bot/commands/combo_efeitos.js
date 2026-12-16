const ORDEM_ATRIBUTOS_EFEITO = ['str', 'res', 'dex', 'agi', 'sta', 'hp'];

function normalizar(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function entradasObjeto(obj) {
    if (!obj || typeof obj !== 'object') return [];
    return Object.entries(obj).filter(([, v]) => v && typeof v === 'object');
}

function normalizarChaveAtributo(chave) {
    const k = normalizar(chave);
    if (['for', 'str', 'forca'].includes(k)) return 'str';
    if (['res', 'resistencia'].includes(k)) return 'res';
    if (['dex', 'destreza'].includes(k)) return 'dex';
    if (['agi', 'agilidade'].includes(k)) return 'agi';
    if (['stm', 'sta', 'stamina'].includes(k)) return 'sta';
    if (['hp', 'vida'].includes(k)) return 'hp';
    return null;
}

function obterRotuloAtributo(chaveNorm) {
    const mapa = {
        str: 'For',
        res: 'Res',
        dex: 'Dex',
        agi: 'Agi',
        sta: 'Stm',
        hp: 'HP'
    };
    return mapa[chaveNorm] || chaveNorm;
}

function parseValorAtributo(valorRaw) {
    if (valorRaw === undefined || valorRaw === null || valorRaw === '') return NaN;
    if (typeof valorRaw === 'number') return valorRaw;
    const limpo = String(valorRaw).trim().replace('%', '').replace(',', '.');
    return Number(limpo);
}

function extrairModsAtributos(attrsObj) {
    const mods = {};
    if (!attrsObj || typeof attrsObj !== 'object') return mods;

    for (const [chaveRaw, valorRaw] of Object.entries(attrsObj)) {
        const chaveNorm = normalizarChaveAtributo(chaveRaw);
        if (!chaveNorm) continue;

        const mod = parseValorAtributo(valorRaw);
        if (!Number.isFinite(mod) || mod === 0) continue;

        mods[chaveNorm] = (mods[chaveNorm] || 0) + mod;
    }

    return mods;
}

function obterEfeitosSkill(skill) {
    const efeitoNode = skill?.efeito ?? skill?.efeitos;
    if (!efeitoNode) return [];

    let valores = [];
    if (Array.isArray(efeitoNode)) {
        valores = efeitoNode;
    } else if (typeof efeitoNode === 'object') {
        valores = Object.values(efeitoNode);
    } else if (typeof efeitoNode === 'string') {
        valores = [efeitoNode];
    }

    return valores
        .map(v => (typeof v === 'object' && v !== null ? (v.nome || v.tipo || '') : v))
        .map(v => String(v || '').trim())
        .filter(Boolean);
}

function buscarEfeitoNoBanco(bancoEfeitos, nomeOuChave) {
    if (!bancoEfeitos || typeof bancoEfeitos !== 'object') return null;
    const termo = normalizar(nomeOuChave);
    if (!termo) return null;

    for (const [chave, efeito] of entradasObjeto(bancoEfeitos)) {
        if (normalizar(chave) === termo || (efeito.nome && normalizar(efeito.nome) === termo)) {
            return efeito;
        }
    }
    return null;
}

function garantirListaEfeitosAtivos(jogadorArena) {
    if (!jogadorArena) return [];
    if (!Array.isArray(jogadorArena.efeitosAtivos)) {
        jogadorArena.efeitosAtivos = jogadorArena.efeitosAtivos && typeof jogadorArena.efeitosAtivos === 'object'
            ? Object.values(jogadorArena.efeitosAtivos)
            : [];
    }
    return jogadorArena.efeitosAtivos;
}

function aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, alvoArena, turnoAtual = 1, ehDebuff = false, ataqueBaseDegradacao = 0) {
    const listaEfeitos = obterEfeitosSkill(skill);
    if (!listaEfeitos.length) return '';

    const blocos = [];
    const vistos = new Set();
    let skillAtributosUsados = false;
    let algumComAtributos = false;

    const modsSkill = extrairModsAtributos(skill?.atributos);

    for (const item of listaEfeitos) {
        const norm = normalizar(item);
        if (!norm || vistos.has(norm)) continue;
        vistos.add(norm);

        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const emoji = String(dadosEfeito?.emoji || '').trim();
        const nome = String(dadosEfeito?.nome || item).trim();
        const nomeNorm = normalizar(nome);

        const duracaoRaw = dadosEfeito?.duration;
        const duracao = (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '')
            ? 0
            : Math.floor(Number(duracaoRaw) || 0);

        const degradacaoPercRaw = parseValorAtributo(dadosEfeito?.degradation);
        const degradacaoPerc = (Number.isFinite(degradacaoPercRaw) && degradacaoPercRaw > 0) ? degradacaoPercRaw : 0;
        const temDegradacao = degradacaoPerc > 0 && Number(ataqueBaseDegradacao) > 0;
        const valorDegradacao = temDegradacao
            ? Math.floor(Number(ataqueBaseDegradacao) * (degradacaoPerc / 100))
            : 0;

        const sufixoDuracao = duracao > 0 ? ` (1/${duracao})` : '';
        const linhaTitulo = emoji ? `> ${emoji} ${nome}${sufixoDuracao}` : `> ${nome}${sufixoDuracao}`;
        const linhasBloco = [linhaTitulo];

        let mods = extrairModsAtributos(dadosEfeito?.atributos);
        if (!Object.keys(mods).length && !skillAtributosUsados && Object.keys(modsSkill).length) {
            mods = modsSkill;
            skillAtributosUsados = true;
        }

        const listaAtivos = (alvoArena && duracao > 0) ? garantirListaEfeitosAtivos(alvoArena) : null;
        const efeitoExistente = (ehDebuff && listaAtivos)
            ? listaAtivos.find(ef => {
                if (!ef) return false;
                const durEf = Math.floor(Number(ef.duracao) || 0);
                const turnoEf = Number(ef.turnoEfeito) >= 1 ? Math.floor(Number(ef.turnoEfeito)) : 1;
                if (durEf < 1 || turnoEf > durEf) return false;
                const chaveEf = normalizar(ef.chave);
                const nomeEf = normalizar(ef.nome);
                return chaveEf === norm || nomeEf === nomeNorm || chaveEf === nomeNorm || nomeEf === norm;
            })
            : null;

        if (efeitoExistente) {
            efeitoExistente.duracao = duracao;
            efeitoExistente.turnoAtivado = Number(turnoAtual) || 1;
            efeitoExistente.turnoEfeito = 1;
            efeitoExistente.origemSkill = String(skill?.nome || '').trim();
            if (emoji) efeitoExistente.emoji = emoji;

            if (temDegradacao) {
                const degAnterior = Number(efeitoExistente.degradacaoResPorTurno) || 0;
                const degFinal = Math.max(degAnterior, valorDegradacao);

                efeitoExistente.degradacaoResPorTurno = degFinal;
                if (valorDegradacao >= degAnterior) {
                    efeitoExistente.degradacaoPerc = degradacaoPerc;
                }

                if (alvoArena) {
                    const resAntes = Number(alvoArena.res) || 0;
                    const diferenca = Math.max(0, degFinal - degAnterior);
                    const resDepois = Math.max(0, resAntes - diferenca);
                    alvoArena.res = resDepois;

                    const percExibir = efeitoExistente.degradacaoPerc || degradacaoPerc;
                    const resVisualAntes = resDepois + degFinal;
                    linhasBloco.push(`> Res: ${resVisualAntes} - ${degFinal} (${percExibir}%) = ${resDepois}`);
                    algumComAtributos = true;
                }
            }

            const modsExibir = Object.keys(mods).length ? mods : (efeitoExistente.atributos || {});
            if (alvoArena && Object.keys(modsExibir).length) {
                for (const chaveNorm of ORDEM_ATRIBUTOS_EFEITO) {
                    const mod = modsExibir[chaveNorm];
                    if (!mod) continue;

                    const valorAtual = Number(alvoArena[chaveNorm]) || 0;
                    const deltaAnterior = Number(efeitoExistente.deltasAplicados?.[chaveNorm]) || 0;
                    const valorAntes = Math.max(0, valorAtual - deltaAnterior);
                    const valorDepois = valorAtual;
                    const rotulo = obterRotuloAtributo(chaveNorm);

                    if (mod > 0) {
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} + ${mod} = ${valorDepois}`);
                    } else {
                        const absMod = Math.abs(mod);
                        if (chaveNorm === 'hp') {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`);
                        } else {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`);
                        }
                    }

                    algumComAtributos = true;
                }
            }

            blocos.push(linhasBloco.join('\n'));
            continue;
        }

        const deltasAplicados = {};

        if (alvoArena && temDegradacao) {
            const resAntes = Number(alvoArena.res) || 0;
            const resDepois = Math.max(0, resAntes - valorDegradacao);
            alvoArena.res = resDepois;
            linhasBloco.push(`> Res: ${resAntes} - ${valorDegradacao} (${degradacaoPerc}%) = ${resDepois}`);
            algumComAtributos = true;
        }

        if (alvoArena && Object.keys(mods).length) {
            for (const chaveNorm of ORDEM_ATRIBUTOS_EFEITO) {
                const mod = mods[chaveNorm];
                if (!mod) continue;

                const valorAntes = Number(alvoArena[chaveNorm]) || 0;
                const rotulo = obterRotuloAtributo(chaveNorm);
                let valorDepois = valorAntes;

                if (mod > 0) {
                    valorDepois = valorAntes + mod;
                    alvoArena[chaveNorm] = valorDepois;
                    linhasBloco.push(`> ${rotulo}: ${valorAntes} + ${mod} = ${valorDepois}`);
                } else {
                    const absMod = Math.abs(mod);
                    if (chaveNorm === 'hp') {
                        valorDepois = Math.max(0, valorAntes - absMod);
                        alvoArena[chaveNorm] = valorDepois;
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`);
                    } else {
                        const reducao = Math.floor(valorAntes * (absMod / 100));
                        valorDepois = Math.max(0, valorAntes - reducao);
                        alvoArena[chaveNorm] = valorDepois;
                        linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`);
                    }
                }

                deltasAplicados[chaveNorm] = valorDepois - valorAntes;
                algumComAtributos = true;
            }
        }

        if (listaAtivos) {
            listaAtivos.push({
                chave: norm,
                nome,
                emoji,
                duracao,
                turnoAtivado: Number(turnoAtual) || 1,
                turnoEfeito: 1,
                origemSkill: String(skill?.nome || '').trim(),
                atributos: Object.keys(mods).length ? mods : null,
                deltasAplicados: Object.keys(deltasAplicados).length ? deltasAplicados : null,
                degradacaoResPorTurno: temDegradacao ? valorDegradacao : 0,
                degradacaoPerc: temDegradacao ? degradacaoPerc : 0
            });
        }

        blocos.push(linhasBloco.join('\n'));
    }

    return blocos.join(algumComAtributos ? '\n\n' : '\n');
}

module.exports = {
    ORDEM_ATRIBUTOS_EFEITO,
    normalizarChaveAtributo,
    obterRotuloAtributo,
    parseValorAtributo,
    extrairModsAtributos,
    obterEfeitosSkill,
    buscarEfeitoNoBanco,
    garantirListaEfeitosAtivos,
    aplicarEFormatarEfeitosSkill
};
