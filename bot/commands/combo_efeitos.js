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

function obterDadosMaestriaEfeito(dadosEfeito, levelSkill = 1) {
    const maestriaNode = dadosEfeito?.maestria;
    if (!maestriaNode || typeof maestriaNode !== 'object') return null;

    const nivel = Math.min(3, Math.max(1, Math.floor(Number(levelSkill) || 1)));
    const entrada = maestriaNode[nivel] ?? maestriaNode[String(nivel)];
    return (entrada && typeof entrada === 'object') ? entrada : null;
}

function efeitoExigePassarRes(dadosEfeito, dadosMaestria = null) {
    const raw = (dadosMaestria && dadosMaestria.passarRes !== undefined && dadosMaestria.passarRes !== null)
        ? dadosMaestria.passarRes
        : dadosEfeito?.passarRes;
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') return raw === 1;
    if (typeof raw === 'string') return ['true', '1', 'sim'].includes(normalizar(raw));
    return false;
}

function obterDuracaoSkillMaestria(skill, levelSkill = 1) {
    const maestriaNode = skill?.maestria;
    if (maestriaNode && typeof maestriaNode === 'object') {
        const nivel = Math.min(3, Math.max(1, Math.floor(Number(levelSkill) || 1)));
        const entrada = maestriaNode[nivel] ?? maestriaNode[String(nivel)];
        if (entrada && typeof entrada === 'object' && entrada.duration !== undefined && entrada.duration !== null && entrada.duration !== '') {
            return Math.floor(Number(entrada.duration) || 0);
        }
    }

    const duracaoRaw = skill?.duration;
    if (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '') return 0;
    return Math.floor(Number(duracaoRaw) || 0);
}

function obterMaiorDuracaoEfeitosSkill(skill, bancoEfeitos, levelSkill = 1, duracaoOverride = 0) {
    const listaEfeitos = obterEfeitosSkill(skill);
    if (!listaEfeitos.length) return 0;

    const overrideNum = Math.floor(Number(duracaoOverride) || 0);
    if (overrideNum > 0) return overrideNum;

    let maior = 0;
    for (const item of listaEfeitos) {
        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const dadosMaestria = obterDadosMaestriaEfeito(dadosEfeito, levelSkill);
        const duracaoRaw = (dadosMaestria && dadosMaestria.duration !== undefined && dadosMaestria.duration !== null && dadosMaestria.duration !== '')
            ? dadosMaestria.duration
            : dadosEfeito?.duration;
        const dur = (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '')
            ? 0
            : Math.floor(Number(duracaoRaw) || 0);
        if (dur > maior) maior = dur;
    }

    return maior;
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

function aplicarEFormatarEfeitosSkill(skill, bancoEfeitos, alvoArena, turnoAtual = 1, ehDebuff = false, ataqueBaseDegradacao = 0, registroDegradacoes = null, levelSkill = 1, duracaoOverride = 0, passouRes = true, registroEfeitosAplicados = null) {
    const listaEfeitos = obterEfeitosSkill(skill);
    if (!listaEfeitos.length) return '';

    const blocos = [];
    const vistos = new Set();
    let skillAtributosUsados = false;
    let algumComAtributos = false;

    const modsSkill = extrairModsAtributos(skill?.atributos);
    const duracaoOverrideNum = Math.floor(Number(duracaoOverride) || 0);

    for (const item of listaEfeitos) {
        const norm = normalizar(item);
        if (!norm || vistos.has(norm)) continue;
        vistos.add(norm);

        const dadosEfeito = buscarEfeitoNoBanco(bancoEfeitos, item);
        const dadosMaestria = obterDadosMaestriaEfeito(dadosEfeito, levelSkill);
        const exigePassarRes = efeitoExigePassarRes(dadosEfeito, dadosMaestria);

        if (ehDebuff && exigePassarRes && !passouRes) {
            continue;
        }

        const emoji = String(dadosEfeito?.emoji || '').trim();
        const nome = String(dadosEfeito?.nome || item).trim();
        const nomeNorm = normalizar(nome);

        const duracaoRaw = duracaoOverrideNum > 0
            ? duracaoOverrideNum
            : ((dadosMaestria && dadosMaestria.duration !== undefined && dadosMaestria.duration !== null && dadosMaestria.duration !== '')
                ? dadosMaestria.duration
                : dadosEfeito?.duration);
        const duracao = (duracaoRaw === undefined || duracaoRaw === null || duracaoRaw === '')
            ? 0
            : Math.floor(Number(duracaoRaw) || 0);

        const degradacaoRaw = (dadosMaestria && dadosMaestria.degradation !== undefined && dadosMaestria.degradation !== null && dadosMaestria.degradation !== '')
            ? dadosMaestria.degradation
            : dadosEfeito?.degradation;
        const degradacaoPercRaw = parseValorAtributo(degradacaoRaw);
        const degradacaoPerc = (Number.isFinite(degradacaoPercRaw) && degradacaoPercRaw > 0) ? degradacaoPercRaw : 0;
        const temDegradacao = degradacaoPerc > 0 && Number(ataqueBaseDegradacao) > 0;
        const valorDegradacao = temDegradacao
            ? Math.floor(Number(ataqueBaseDegradacao) * (degradacaoPerc / 100))
            : 0;

        const sufixoDuracao = duracao > 0 ? ` (1/${duracao})` : '';
        const linhaTitulo = emoji ? `> ${emoji} ${nome}${sufixoDuracao}` : `> ${nome}${sufixoDuracao}`;
        const linhasBloco = [linhaTitulo];

        let mods = extrairModsAtributos(dadosMaestria?.atributos ?? dadosEfeito?.atributos);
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
            const degAnterior = Number(efeitoExistente.degradacaoResPorTurno) || 0;
            const percAnterior = Number(efeitoExistente.degradacaoPerc) || 0;
            const estadoAnterior = {
                duracao: efeitoExistente.duracao,
                turnoAtivado: efeitoExistente.turnoAtivado,
                turnoEfeito: efeitoExistente.turnoEfeito,
                origemSkill: efeitoExistente.origemSkill,
                emoji: efeitoExistente.emoji,
                degradacaoResPorTurno: degAnterior,
                degradacaoPerc: percAnterior
            };

            efeitoExistente.duracao = duracao;
            efeitoExistente.turnoAtivado = Number(turnoAtual) || 1;
            efeitoExistente.turnoEfeito = 1;
            efeitoExistente.origemSkill = String(skill?.nome || '').trim();
            if (emoji) efeitoExistente.emoji = emoji;

            if (temDegradacao) {
                const degFinal = Math.max(degAnterior, valorDegradacao);

                efeitoExistente.degradacaoResPorTurno = degFinal;
                if (valorDegradacao >= degAnterior) {
                    efeitoExistente.degradacaoPerc = degradacaoPerc;
                }

                if (alvoArena) {
                    const resAntes = Number(alvoArena.res) || 0;
                    const diferenca = Math.max(0, degFinal - degAnterior);
                    const resDepois = Math.max(0, resAntes - diferenca);
                    const resDescontada = resAntes - resDepois;
                    alvoArena.res = resDepois;

                    const percExibir = efeitoExistente.degradacaoPerc || degradacaoPerc;
                    const resVisualAntes = resDepois + degFinal;
                    linhasBloco.push(
                        degFinal === 0
                            ? `> Res: Intacto`
                            : `> Res: ${resVisualAntes} - ${degFinal} (${percExibir}%) = ${resDepois}`
                    );
                    algumComAtributos = true;

                    if (Array.isArray(registroDegradacoes)) {
                        registroDegradacoes.push({
                            chave: norm,
                            nome,
                            emoji,
                            duracao,
                            degradacaoPerc,
                            eraExistente: true,
                            degAnterior,
                            percAnterior,
                            resDescontada
                        });
                    }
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
                        if (valorDepois === valorAntes) {
                            linhasBloco.push(`> ${rotulo}: Intacto`);
                        } else if (chaveNorm === 'hp') {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`);
                        } else {
                            linhasBloco.push(`> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`);
                        }
                    }

                    algumComAtributos = true;
                }
            }

            if (Array.isArray(registroEfeitosAplicados)) {
                registroEfeitosAplicados.push({
                    chave: norm,
                    nome,
                    exigePassarRes,
                    eraExistente: true,
                    estadoAnterior,
                    deltasAplicados: null
                });
            }

            blocos.push(linhasBloco.join('\n'));
            continue;
        }

        const deltasAplicados = {};

        if (alvoArena && temDegradacao) {
            const resAntes = Number(alvoArena.res) || 0;
            const resDepois = Math.max(0, resAntes - valorDegradacao);
            const resDescontada = resAntes - resDepois;
            alvoArena.res = resDepois;
            linhasBloco.push(
                valorDegradacao === 0
                    ? `> Res: Intacto`
                    : `> Res: ${resAntes} - ${valorDegradacao} (${degradacaoPerc}%) = ${resDepois}`
            );
            algumComAtributos = true;

            if (Array.isArray(registroDegradacoes)) {
                registroDegradacoes.push({
                    chave: norm,
                    nome,
                    emoji,
                    duracao,
                    degradacaoPerc,
                    eraExistente: false,
                    degAnterior: 0,
                    percAnterior: 0,
                    resDescontada
                });
            }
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
                        linhasBloco.push(
                            absMod === 0 || valorDepois === valorAntes
                                ? `> ${rotulo}: Intacto`
                                : `> ${rotulo}: ${valorAntes} - ${absMod} = ${valorDepois}`
                        );
                    } else {
                        const reducao = Math.floor(valorAntes * (absMod / 100));
                        valorDepois = Math.max(0, valorAntes - reducao);
                        alvoArena[chaveNorm] = valorDepois;
                        linhasBloco.push(
                            reducao === 0
                                ? `> ${rotulo}: Intacto`
                                : `> ${rotulo}: ${valorAntes} - ${absMod}% = ${valorDepois}`
                        );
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

        if (Array.isArray(registroEfeitosAplicados)) {
            registroEfeitosAplicados.push({
                chave: norm,
                nome,
                exigePassarRes,
                eraExistente: false,
                estadoAnterior: null,
                deltasAplicados: Object.keys(deltasAplicados).length ? { ...deltasAplicados } : null
            });
        }

        blocos.push(linhasBloco.join('\n'));
    }

    return blocos.join(algumComAtributos ? '\n\n' : '\n');
}

function reverterDegradacoesAtaque(alvoArena, listaDegradacoes) {
    if (!alvoArena || !Array.isArray(listaDegradacoes) || !listaDegradacoes.length) return;
    const listaAtivos = garantirListaEfeitosAtivos(alvoArena);

    for (const deg of listaDegradacoes) {
        const resDescontada = Number(deg.resDescontada) || 0;
        if (resDescontada > 0) {
            alvoArena.res = (Number(alvoArena.res) || 0) + resDescontada;
        }

        const chaveNorm = normalizar(deg.chave);
        const nomeNorm = normalizar(deg.nome);
        const ef = listaAtivos.find(e => e && (normalizar(e.chave) === chaveNorm || normalizar(e.nome) === nomeNorm));
        if (ef) {
            if (deg.eraExistente) {
                ef.degradacaoResPorTurno = Number(deg.degAnterior) || 0;
                ef.degradacaoPerc = Number(deg.percAnterior) || 0;
            } else {
                ef.degradacaoResPorTurno = 0;
            }
        }
    }
}

function reverterEfeitosAtaque(alvoArena, listaEfeitosAplicados) {
    if (!alvoArena || !Array.isArray(listaEfeitosAplicados) || !listaEfeitosAplicados.length) return;
    const listaAtivos = garantirListaEfeitosAtivos(alvoArena);

    for (const reg of listaEfeitosAplicados) {
        if (!reg) continue;
        const chaveNorm = normalizar(reg.chave);
        const nomeNorm = normalizar(reg.nome);

        if (reg.eraExistente) {
            const ef = listaAtivos.find(e => e && (normalizar(e.chave) === chaveNorm || normalizar(e.nome) === nomeNorm));
            if (ef && reg.estadoAnterior) {
                ef.duracao = reg.estadoAnterior.duracao;
                ef.turnoAtivado = reg.estadoAnterior.turnoAtivado;
                ef.turnoEfeito = reg.estadoAnterior.turnoEfeito;
                ef.origemSkill = reg.estadoAnterior.origemSkill;
                ef.emoji = reg.estadoAnterior.emoji;
                ef.degradacaoResPorTurno = reg.estadoAnterior.degradacaoResPorTurno;
                ef.degradacaoPerc = reg.estadoAnterior.degradacaoPerc;
            }
            continue;
        }

        if (reg.deltasAplicados && typeof reg.deltasAplicados === 'object') {
            for (const chaveAttr of ORDEM_ATRIBUTOS_EFEITO) {
                const delta = Number(reg.deltasAplicados[chaveAttr]);
                if (!Number.isFinite(delta) || delta === 0) continue;
                const valorAtual = Number(alvoArena[chaveAttr]) || 0;
                alvoArena[chaveAttr] = Math.max(0, valorAtual - delta);
            }
        }

        const idxEf = listaAtivos.findIndex(e => e && (normalizar(e.chave) === chaveNorm || normalizar(e.nome) === nomeNorm));
        if (idxEf !== -1) {
            listaAtivos.splice(idxEf, 1);
        }
    }
}

function recalcularDegradacoesNaDefesa(alvoArena, listaDegradacoes, danoRestante) {
    if (!alvoArena || !Array.isArray(listaDegradacoes) || !listaDegradacoes.length) return '';
    const listaAtivos = garantirListaEfeitosAtivos(alvoArena);
    const blocos = [];

    for (const deg of listaDegradacoes) {
        const degradacaoPerc = Number(deg.degradacaoPerc) || 0;
        const novoValorDeg = danoRestante > 0
            ? Math.floor(Number(danoRestante) * (degradacaoPerc / 100))
            : 0;

        const duracao = Math.floor(Number(deg.duracao) || 0);
        const sufixoDuracao = duracao > 0 ? ` (1/${duracao})` : '';
        const linhaTitulo = deg.emoji
            ? `> ${deg.emoji} ${deg.nome}${sufixoDuracao}`
            : `> ${deg.nome}${sufixoDuracao}`;

        const chaveNorm = normalizar(deg.chave);
        const nomeNorm = normalizar(deg.nome);
        const idxEf = listaAtivos.findIndex(e => e && (normalizar(e.chave) === chaveNorm || normalizar(e.nome) === nomeNorm));
        const ef = idxEf !== -1 ? listaAtivos[idxEf] : null;

        if (deg.eraExistente) {
            const degAnterior = Number(deg.degAnterior) || 0;
            const degFinal = Math.max(degAnterior, novoValorDeg);
            const percExibir = novoValorDeg >= degAnterior ? degradacaoPerc : (Number(deg.percAnterior) || degradacaoPerc);

            if (ef) {
                ef.degradacaoResPorTurno = degFinal;
                ef.degradacaoPerc = percExibir;
            }

            const resAntes = Number(alvoArena.res) || 0;
            const diferenca = Math.max(0, degFinal - degAnterior);
            const resDepois = Math.max(0, resAntes - diferenca);
            alvoArena.res = resDepois;

            const resVisualAntes = resDepois + degFinal;
            const linhaRes = degFinal === 0
                ? `> Res: Intacto`
                : `> Res: ${resVisualAntes} - ${degFinal} (${percExibir}%) = ${resDepois}`;
            blocos.push(`${linhaTitulo}\n${linhaRes}`);
        } else {
            const resAntes = Number(alvoArena.res) || 0;
            const resDepois = Math.max(0, resAntes - novoValorDeg);
            alvoArena.res = resDepois;

            if (ef) {
                if (danoRestante <= 0 && !ef.atributos) {
                    listaAtivos.splice(idxEf, 1);
                } else {
                    ef.degradacaoResPorTurno = novoValorDeg;
                    ef.degradacaoPerc = degradacaoPerc;
                }
            }

            const linhaRes = novoValorDeg === 0
                ? `> Res: Intacto`
                : `> Res: ${resAntes} - ${novoValorDeg} (${degradacaoPerc}%) = ${resDepois}`;
            blocos.push(`${linhaTitulo}\n${linhaRes}`);
        }
    }

    return blocos.join('\n\n');
}

module.exports = {
    ORDEM_ATRIBUTOS_EFEITO,
    normalizarChaveAtributo,
    obterRotuloAtributo,
    parseValorAtributo,
    extrairModsAtributos,
    obterEfeitosSkill,
    buscarEfeitoNoBanco,
    obterDadosMaestriaEfeito,
    efeitoExigePassarRes,
    obterDuracaoSkillMaestria,
    obterMaiorDuracaoEfeitosSkill,
    garantirListaEfeitosAtivos,
    aplicarEFormatarEfeitosSkill,
    reverterDegradacoesAtaque,
    reverterEfeitosAtaque,
    recalcularDegradacoesNaDefesa
};
