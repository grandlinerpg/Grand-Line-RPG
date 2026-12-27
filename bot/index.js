const {  
    default: makeWASocket,
    DisconnectReason,
    fetchLatestBaileysVersion,
    BufferJSON,
    initAuthCreds,
    proto
} = require('@whiskeysockets/baileys');
const express = require('express');
const axios = require('axios');
const cron = require('node-cron');

// CONSTANTES E CONFIGURAÇÕES
const NUMERO_BOT = "5511918448331";
const FIREBASE_URL = "https://grand-line-rpg-dcda9-default-rtdb.firebaseio.com";
const RECOMPENSA_ARENA_SALDO = 5000;
const RECOMPENSA_ARENA_EXP = 500;

const GRUPO_COLISEU = "120363411146386806@g.us";
const GRUPO_QUIZ_JID = "120363409325935641@g.us";
const GRUPOS_ARENA = [
    "120363413442959158@g.us",
    "120363432609327730@g.us",
    "120363427539819874@g.us",
    "120363430639159195@g.us",
    "120363412001808092@g.us",
    "120363429534972500@g.us"
];

const GRUPOS_PERMITIDOS = [
    '120363408918568715@g.us',
    '120363408644122202@g.us',
    '120363411388017464@g.us'
];

// OPÇÕES DE DIAGNÓSTICO E FILTROS (podem ser trocadas por variáveis de ambiente na Render)
const DEBUG_SENDERKEY = process.env.DEBUG_SENDERKEY !== '0'; // logs [SenderKey] (ligado por padrão)
const DEBUG_GRUPOS = process.env.DEBUG_GRUPOS === '1';       // log [Msg grupo] (desligado por padrão)
const IDADE_MAX_MSG_MS = 3 * 60 * 1000;                      // ignora mensagens mais velhas que 3 min (reentregas após reconexão)

// IMPORTAÇÃO DO MÓDULO DE LEVEL (Ajuste o caminho se estiver em ./level ou ./commands/level)
const { processarGanhoExp, handleLevelCommands } = require('./commands/level');

// FUNÇÕES DE SUPORTE COMPARTILHADAS
async function obterTemporadaAtual() {
    try {
        const infoRes = await axios.get(`${FIREBASE_URL}/coliseu/info.json`);
        return infoRes.data?.temporada || 1;
    } catch (e) {
        return 1;
    }
}

function obterEmojiFaccao(faccao) {
    if (!faccao) return '';
    const faccaoLimpa = String(faccao).trim().toLowerCase();
    if (faccaoLimpa.includes('exército revolucionário') || faccaoLimpa.includes('exercito revolucionario')) return '⚔️';
    if (faccaoLimpa.includes('governo mundial')) return '⚓️';
    if (faccaoLimpa.includes('piratas') || faccaoLimpa.includes('pirata')) return '🏴‍☠️';
    return '';
}

function formatarJidPv(num) {
    if (!num) return null;
    const cleanNum = String(num).split('@')[0].split(':')[0].replace(/\D/g, '').trim();
    return cleanNum ? `${cleanNum}@s.whatsapp.net` : null;
}

function obterJidEfetivo(m, from) {
    const rawSender = m.key.participant || m.key.remoteJid || from;
    return rawSender.split('@')[0].split(':')[0].trim();
}

// EXPORTAÇÕES PARA OUTROS MÓDULOS PODEREM USAR
module.exports = {
    FIREBASE_URL,
    RECOMPENSA_ARENA_SALDO,
    RECOMPENSA_ARENA_EXP,
    GRUPO_COLISEU,
    GRUPO_QUIZ_JID,
    GRUPOS_ARENA,
    GRUPOS_PERMITIDOS,
    obterTemporadaAtual,
    obterEmojiFaccao,
    formatarJidPv,
    obterJidEfetivo,
    processarGanhoExp
};

// IMPORTAÇÃO DOS MÓDULOS DE COMANDOS
const { handleDownloadCommands } = require('./commands/download');
const { handleAdmCommands } = require('./commands/adm');
const { handleInfoCommands } = require('./commands/info');
const { handleEfeitosCommands } = require('./commands/efeitos');
const { handleInventarioCommands } = require('./commands/inventario');
const { handleInfohabCommands } = require('./commands/infohab');
const { handleDesafiosCommands } = require('./commands/desafios');
const { handleQuizCommands, dispararQuizNoGrupo } = require('./commands/quiz');
const { handleCombatesCommands } = require('./commands/combates');
const { handleAtividadesCommands } = require('./commands/atividades_lista');
const { handleVincularCommands } = require('./commands/vincular');
const { handleViagemCommands } = require('./commands/viagem');
const { handleMapaCommands } = require('./commands/mapa');
const { handleLocalizacaoCommands } = require('./commands/localizacao');
const { handleAtividadesInfoCommands } = require('./commands/atividades_info');
const { handleResetCommand, executarResetAtividades } = require('./commands/reset');
const { handleComboCommands } = require('./commands/combo');
const { handleCardCommands } = require('./commands/card');
const { handleTesouroCommands, dispararTesouroNoGrupo } = require('./commands/tesouro');
const { handleRotaCommands, dispararRotaNoGrupo } = require('./commands/rotaMaritima');

// ORDEM DE ENCAMINHAMENTO DOS COMANDOS (a mesma de sempre: o primeiro que responder true encerra)
const HANDLERS = [
    handleAdmCommands,
    handleLevelCommands,
    handleQuizCommands,
    handleTesouroCommands,
    handleRotaCommands,
    handleInfoCommands,
    handleInfohabCommands,
    handleEfeitosCommands,
    handleDesafiosCommands,
    handleAtividadesCommands,
    handleViagemCommands,
    handleMapaCommands,
    handleLocalizacaoCommands,
    handleCombatesCommands,
    handleVincularCommands,
    handleResetCommand,
    handleInventarioCommands,
    handleAtividadesInfoCommands,
    handleComboCommands,
    handleCardCommands,
    handleDownloadCommands
].filter((fn) => typeof fn === 'function');

// PROTEÇÃO CONTRA QUEDAS POR ERROS NÃO TRATADOS (evita o processo morrer e derrubar a conexão)
process.on('unhandledRejection', (reason) => {
    if (reason?.message === 'bad-request') {
        console.error('[Processo] bad-request do WhatsApp (consulta interna recusada, ignorado)');
        return;
    }
    console.error('[Processo] unhandledRejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
    console.error('[Processo] uncaughtException:', err?.message || err);
});

// SERVIDOR WEB + AUTO-PING
const app = express();
const PORT = process.env.PORT || 3000;
const RENDER_URL = process.env.RENDER_EXTERNAL_URL;

app.get('/', (req, res) => res.send('⚔️ Bot Grand Line RPG Online na Render!'));
app.listen(PORT, () => {
    console.log(`[Web] Servidor ativo na porta ${PORT}`);
    if (RENDER_URL) {
        setInterval(async () => {
            try {
                await axios.get(RENDER_URL, { timeout: 15000 });
            } catch (err) {
                console.error('[Auto-Ping] Erro:', err.message);
            }
        }, 10 * 60 * 1000);
    }
});

// CONTROLE DE PAREAMENTO E RECONEXÃO
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pairingRequested = false;
let cronsAgendados = false;
let sockAtual = null;          // socket ativo (usado pelos crons, que sobrevivem às reconexões)
let reconnectTimer = null;     // garante apenas UMA reconexão agendada por vez
let tentativasReconexao = 0;   // backoff exponencial
let conflitosSeguidos = 0;     // conflitos de sessão (duas instâncias conectadas ao mesmo tempo)
let ultimoConflito = 0;

// Quando a Render troca a instância (deploy), a antiga recebe SIGTERM: encerra a conexão e sai,
// em vez de reconectar e derrubar a instância nova.
process.on('SIGTERM', () => {
    console.log('[Processo] SIGTERM recebido. Encerrando esta instância...');
    try {
        if (sockAtual) {
            sockAtual.ev.removeAllListeners();
            sockAtual.end(undefined);
        }
    } catch (_) {}
    setTimeout(() => process.exit(0), 500);
});

function proximoDelayBackoff() {
    tentativasReconexao++;
    return Math.min(5000 * Math.pow(2, Math.min(tentativasReconexao - 1, 4)), 60000); // 5s, 10s, 20s, 40s, 60s...
}

function agendarReconexao(ms) {
    if (reconnectTimer) return; // já existe uma reconexão agendada
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectToWhatsApp().catch((err) => {
            console.error('[Conexão] Falha ao iniciar conexão:', err?.message || err);
            agendarReconexao(proximoDelayBackoff());
        });
    }, ms);
}

// PERSISTÊNCIA DE SESSÃO BAILEYS NO FIREBASE RTDB (/baileys_auth)
const fbHttp = axios.create({ timeout: 15000 });

function sanitizeRtdbKey(key) {
    return String(key ?? '').replace(/[.#$[\]/%]/g, '_');
}

function buildAuthUrl(subPath) {
    const base = FIREBASE_URL.replace(/\/+$/, '');
    const cleanSub = String(subPath || '').replace(/^\/+/, '');
    return `${base}/baileys_auth/${cleanSub}.json`;
}

// Repete a operação em caso de falha de rede/timeout/5xx
async function comRetry(fn, tentativas = 4) {
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
        try {
            return await fn();
        } catch (err) {
            ultimoErro = err;
            const status = err?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 429 && status !== 408) throw err;
            await delay(500 * Math.pow(2, i));
        }
    }
    throw ultimoErro;
}

// Retorna null SOMENTE se o dado realmente não existe; erros de rede lançam exceção
async function fbGetSerialized(subPath) {
    try {
        const res = await comRetry(() => fbHttp.get(buildAuthUrl(subPath)));
        const rawData = res.data?.data;
        if (typeof rawData !== 'string' || !rawData.length) return null;
        return JSON.parse(rawData, BufferJSON.reviver);
    } catch (err) {
        if (err?.response?.status === 404) return null;
        console.error(`[Firebase Auth GET] Erro em ${subPath}:`, err.message);
        throw err;
    }
}

async function fbPutSerialized(subPath, value) {
    if (value === null || value === undefined) {
        return fbDeletePath(subPath);
    }
    try {
        const serialized = JSON.stringify(value, BufferJSON.replacer);
        if (typeof serialized !== 'string' || !serialized.length) return;
        await comRetry(() => fbHttp.put(buildAuthUrl(subPath), { data: serialized }));
    } catch (err) {
        if (err?.response?.status === 404) return;
        console.error(`[Firebase Auth PUT] Erro em ${subPath}:`, err.message);
    }
}

async function fbDeletePath(subPath) {
    try {
        await comRetry(() => fbHttp.delete(buildAuthUrl(subPath)));
    } catch (err) {
        if (err?.response?.status === 404) return;
        console.error(`[Firebase Auth DELETE] Erro em ${subPath}:`, err.message);
    }
}

function normalizeSessionValue(val) {
    if (!val || typeof val !== 'object') return val;
    if (val._sessions && typeof val._sessions === 'object') {
        for (const [k, entry] of Object.entries(val._sessions)) {
            if (!entry || typeof entry !== 'object') {
                delete val._sessions[k];
                continue;
            }
            entry.chains = entry.chains && typeof entry.chains === 'object' ? entry.chains : {};
        }
    }
    if (val.chains && typeof val.chains === 'object') {
        // já é objeto válido
    } else if ('chains' in val) {
        val.chains = {};
    }
    return val;
}

function convertAppStateSyncKey(val) {
    if (!val || typeof val !== 'object') return val;
    const KeyModel = proto?.Message?.AppStateSyncKeyData || proto?.Message?.AppSyncKeyData;
    if (KeyModel && typeof KeyModel.fromObject === 'function') {
        try {
            return KeyModel.fromObject(val);
        } catch (_) {
            return val;
        }
    }
    return val;
}

// CACHE EM MEMÓRIA DAS CHAVES (evita centenas de requisições ao Firebase e acelera a troca de mensagens)
const CACHE_MAX_CHAVES = 5000;
const AUSENTE_TTL_MS = 20 * 1000;
const keysCache = new Map();
const chavesAusentes = new Map(); // cache negativo curto: evita consultar o Firebase toda hora por chaves que não existem

function guardarNoCache(subPath, value) {
    keysCache.delete(subPath); // reinsere no fim (mais recente)
    keysCache.set(subPath, value);
    chavesAusentes.delete(subPath);
    if (keysCache.size > CACHE_MAX_CHAVES) {
        const maisAntiga = keysCache.keys().next().value;
        keysCache.delete(maisAntiga);
    }
}

function limparCacheKeys() {
    keysCache.clear();
    chavesAusentes.clear();
}

async function lerChaveComCache(subPath) {
    if (keysCache.has(subPath)) return keysCache.get(subPath);
    const ate = chavesAusentes.get(subPath);
    if (ate && ate > Date.now()) return null;
    const value = await fbGetSerialized(subPath);
    if (value !== null && value !== undefined) {
        guardarNoCache(subPath, value);
    } else {
        chavesAusentes.set(subPath, Date.now() + AUSENTE_TTL_MS);
    }
    return value;
}

// MAPEAMENTO LID <-> NÚMERO
// O WhatsApp pode entregar a chave de grupo de um participante com o número e as mensagens com o @lid
// (ou o contrário), e o Baileys passa a procurar a chave com o nome errado.
const lidParaPn = new Map();
const pnParaLid = new Map();

function baseUser(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/_\d+$/, '');
}

function aprenderMapeamentoLid(lidJid, pnJid) {
    const lid = baseUser(lidJid);
    const pn = baseUser(pnJid);
    if (!lid || !pn || lid === pn) return;
    lidParaPn.set(lid, pn);
    pnParaLid.set(pn, lid);
}

// id de sender-key: "grupo::usuario::dispositivo" (o usuário LID pode ou não ter o sufixo _1, conforme a versão)
function idsAlternativosSenderKey(id) {
    const partes = String(id).split('::');
    if (partes.length !== 3) return [];
    const [grupo, usuario, dispositivo] = partes;
    const base = usuario.replace(/_\d+$/, '');
    const candidatos = new Set();
    const pn = lidParaPn.get(base);
    if (pn) candidatos.add(`${grupo}::${pn}::${dispositivo}`);
    const lid = pnParaLid.get(base);
    if (lid) {
        candidatos.add(`${grupo}::${lid}::${dispositivo}`);
        candidatos.add(`${grupo}::${lid}_1::${dispositivo}`);
    }
    candidatos.delete(String(id));
    return [...candidatos];
}

// Junta os "estados" de duas chaves de grupo (por exemplo a antiga e a nova de quem saiu e voltou).
// Em caso de mesmo senderKeyId, vale a chave principal. Se algo não bater, devolve a principal intacta.
function mesclarSenderKeys(principal, alternativo) {
    try {
        if (!Buffer.isBuffer(principal) || !Buffer.isBuffer(alternativo)) return principal;
        const a = JSON.parse(principal.toString('utf-8'));
        const b = JSON.parse(alternativo.toString('utf-8'));
        if (!Array.isArray(a) || !Array.isArray(b)) return principal;
        const ids = new Set(a.map((s) => s?.senderKeyId));
        const novos = b.filter((s) => s && s.senderKeyId !== undefined && !ids.has(s.senderKeyId));
        if (!novos.length) return principal;
        return Buffer.from(JSON.stringify([...a, ...novos].slice(-5)));
    } catch (_) {
        return principal;
    }
}

async function clearFirebaseAuthSession() {
    limparCacheKeys();
    await fbDeletePath('creds');
    await fbDeletePath('keys');
}

async function useFirebaseAuthState() {
    // Só cria credenciais novas se o Firebase CONFIRMAR que não existem.
    // Se der erro de rede, tenta de novo (antes, um erro de rede apagava a sessão e gerava deslogue).
    let creds = null;
    let leituraOk = false;
    for (let i = 0; i < 5 && !leituraOk; i++) {
        try {
            creds = await fbGetSerialized('creds');
            leituraOk = true;
        } catch (_) {
            await delay(2000 * (i + 1));
        }
    }
    if (!leituraOk) {
        throw new Error('Não foi possível ler as credenciais do Firebase (rede indisponível).');
    }

    if (!creds || !creds.noiseKey || !creds.signedIdentityKey) {
        creds = initAuthCreds();
        await fbPutSerialized('creds', creds);
    }

    const keys = {
        get: async (type, ids) => {
            const safeType = sanitizeRtdbKey(type);
            const data = {};
            await Promise.all((ids || []).map(async (id) => {
                const subPath = `keys/${safeType}/${sanitizeRtdbKey(id)}`;
                try {
                    let value = await lerChaveComCache(subPath);

                    if (type === 'sender-key') {
                        // Procura a mesma pessoa com o outro nome (número/@lid) e junta as chaves,
                        // para não perder a chave nova de quem saiu e voltou do grupo.
                        const original = value;
                        for (const altId of idsAlternativosSenderKey(id)) {
                            const altValue = await lerChaveComCache(`keys/${safeType}/${sanitizeRtdbKey(altId)}`);
                            if (altValue === null || altValue === undefined) continue;
                            if (value === null || value === undefined) {
                                value = altValue;
                                if (DEBUG_SENDERKEY) console.log(`[SenderKey] chave reaproveitada: ${id} <- ${altId}`);
                            } else {
                                const mesclada = mesclarSenderKeys(value, altValue);
                                if (mesclada !== value) {
                                    value = mesclada;
                                    if (DEBUG_SENDERKEY) console.log(`[SenderKey] chaves mescladas: ${id} + ${altId}`);
                                }
                            }
                        }
                        if (value !== original && value !== null && value !== undefined) {
                            guardarNoCache(subPath, value);
                            fbPutSerialized(subPath, value);
                        }
                        if ((value === null || value === undefined) && DEBUG_SENDERKEY) {
                            console.log(`[SenderKey] não encontrada: ${id}`);
                        }
                    }

                    if (value !== null && value !== undefined) {
                        if (type === 'session') {
                            value = normalizeSessionValue(value);
                        } else if (type === 'app-state-sync-key') {
                            value = convertAppStateSyncKey(value);
                        }
                        data[id] = value;
                    }
                } catch (_) {
                    // erro já logado em fbGetSerialized; segue sem essa chave
                }
            }));
            return data;
        },
        set: async (data) => {
            if (!data || typeof data !== 'object') return;
            const tarefas = [];
            for (const [category, categoryMap] of Object.entries(data)) {
                if (!categoryMap || typeof categoryMap !== 'object') continue;
                const safeCategory = sanitizeRtdbKey(category);
                for (const [id, value] of Object.entries(categoryMap)) {
                    const subPath = `keys/${safeCategory}/${sanitizeRtdbKey(id)}`;
                    if (value === null || value === undefined) {
                        keysCache.delete(subPath);
                        chavesAusentes.delete(subPath);
                        tarefas.push(fbDeletePath(subPath));
                    } else {
                        guardarNoCache(subPath, value);
                        if (DEBUG_SENDERKEY && category === 'sender-key');
                        tarefas.push(fbPutSerialized(subPath, value));
                    }
                }
            }
            // grava em lotes para não sobrecarregar o Firebase
            const LOTE = 10;
            for (let i = 0; i < tarefas.length; i += LOTE) {
                await Promise.all(tarefas.slice(i, i + LOTE));
            }
        }
    };

    // Salva as credenciais sem gravações simultâneas: se chegar outra atualização durante o salvamento,
    // grava de novo no final (o objeto creds já tem sempre o estado mais recente).
    let credsSalvando = false;
    let credsPendente = false;
    const saveCreds = async () => {
        if (credsSalvando) {
            credsPendente = true;
            return;
        }
        credsSalvando = true;
        try {
            do {
                credsPendente = false;
                await fbPutSerialized('creds', creds);
            } while (credsPendente);
        } finally {
            credsSalvando = false;
        }
    };

    return {
        state: { creds, keys },
        saveCreds
    };
}

// PROCESSAMENTO DE MENSAGENS
const mensagensVistas = new Map(); // evita executar o mesmo comando duas vezes (reentregas do WhatsApp)

function jaProcessada(id) {
    if (!id) return false;
    if (mensagensVistas.has(id)) return true;
    const agora = Date.now();
    mensagensVistas.set(id, agora);
    if (mensagensVistas.size > 2000) {
        for (const [k, t] of mensagensVistas) {
            if (agora - t > 10 * 60 * 1000) mensagensVistas.delete(k);
            else break;
        }
    }
    return false;
}

function timestampMs(m) {
    const t = m.messageTimestamp;
    if (t === null || t === undefined) return 0;
    const n = typeof t === 'object'
        ? (typeof t.toNumber === 'function' ? t.toNumber() : Number(t.low))
        : Number(t);
    return n ? n * 1000 : 0;
}

async function processarMensagem(sock, m) {
    if (!m || !m.key || m.key.fromMe || !m.message) return;

    // Em grupos o WhatsApp pode enviar o participante como @lid; usa o número real quando disponível
    if (m.key.participant && String(m.key.participant).endsWith('@lid')) {
        const pn = m.key.participantPn || m.key.participantAlt;
        if (pn) m.key.participant = pn;
    }

    const rawText = m.message.conversation ||
                    m.message.extendedTextMessage?.text ||
                    m.message.imageMessage?.caption ||
                    m.message.videoMessage?.caption || '';

    const text = rawText.trim().toLowerCase();
    const from = m.key.remoteJid;

    if (!text) return;

    // ignora mensagens antigas reentregues e mensagens já processadas
    const ts = timestampMs(m);
    if (ts && Date.now() - ts > IDADE_MAX_MSG_MS) return;
    if (jaProcessada(`${from}:${m.key.id}`)) return;

    if (DEBUG_GRUPOS && String(from).endsWith('@g.us')) {
        console.log(`[Msg grupo] ${from} | participante: ${m.key.participant} | texto: ${text.slice(0, 40)}`);
    }

    // ENCAMINHAMENTO PARA MÓDULOS DE COMANDOS
    for (const handler of HANDLERS) {
        if (await handler(sock, m, text, from)) return;
    }
}

// INICIALIZAÇÃO DO BOT WHATSAPP
async function connectToWhatsApp() {
    // Encerra o socket anterior (se existir) para não ficarem duas conexões brigando entre si
    if (sockAtual) {
        try {
            sockAtual.ev.removeAllListeners();
            sockAtual.end(undefined);
        } catch (_) {}
        sockAtual = null;
    }

    const { state, saveCreds } = await useFirebaseAuthState();

    let version;
    try {
        ({ version } = await fetchLatestBaileysVersion());
    } catch (err) {
        console.error('[Conexão] Não foi possível buscar a versão do WhatsApp, usando a padrão do Baileys:', err?.message || err);
    }

    let logger;
    try {
        logger = require('pino')({ level: 'warn' });
    } catch (_) {
        logger = undefined;
    }

    const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        printQRInTerminal: false,
        browser: ['Ubuntu', 'Chrome', '22.04.4'],
        ...(logger ? { logger } : {}),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 25000,
        retryRequestDelayMs: 500,
        emitOwnEvents: false,
        getMessage: async () => undefined
    });

    sockAtual = sock;

    sock.ev.on('creds.update', saveCreds);

    // Mapeamento LID <-> número fornecido pelo próprio Baileys (só dispara em versões que têm o evento)
    sock.ev.on('lid-mapping.update', (mapping) => {
        try {
            const lista = Array.isArray(mapping) ? mapping : [mapping];
            for (const item of lista) {
                if (item?.lid && item?.pn) aprenderMapeamentoLid(item.lid, item.pn);
            }
        } catch (_) {}
    });

    sock.ev.on('connection.update', async (update) => {
        // ignora eventos de sockets antigos
        if (sock !== sockAtual) return;

        const { connection, lastDisconnect, qr } = update;

        if ((qr || connection === 'connecting') && !sock.authState.creds.registered && !pairingRequested) {
            pairingRequested = true;
            setTimeout(async () => {
                try {
                    const code = await sock.requestPairingCode(NUMERO_BOT);
                    console.log(`🔑 CÓDIGO DE PAREAMENTO: ${code}`);
                } catch (err) {
                    pairingRequested = false;
                    console.error('[Pareamento] Erro:', err.message);
                }
            }, 3000);
        }

        if (connection === 'close') {
            pairingRequested = false;
            const err = lastDisconnect?.error;
            const statusCode = err?.output?.statusCode;
            const errMsg = String(err?.message || err?.output?.payload?.message || '').toLowerCase();
            const isConflict = statusCode === DisconnectReason.connectionReplaced ||
                               errMsg.includes('conflict') ||
                               errMsg.includes('replaced');

            // descarta o socket que caiu
            try { sock.ev.removeAllListeners(); } catch (_) {}
            if (sockAtual === sock) sockAtual = null;

            if (statusCode === DisconnectReason.loggedOut) {
                console.log('[Conexão] Sessão desconectada (loggedOut). Limpando credenciais no Firebase...');
                await clearFirebaseAuthSession();
                pairingRequested = false;
                tentativasReconexao = 0;
                agendarReconexao(3000);
            } else if (statusCode === DisconnectReason.restartRequired) {
                console.log('[Conexão] Reinício solicitado pelo WhatsApp. Reconectando...');
                agendarReconexao(1000);
            } else if (isConflict) {
                const agora = Date.now();
                if (agora - ultimoConflito > 5 * 60 * 1000) conflitosSeguidos = 0;
                ultimoConflito = agora;
                conflitosSeguidos++;
                const esperaConflito = Math.min(25000 * Math.pow(2, conflitosSeguidos - 1), 120000);
                console.log(`[Conexão] Conflito de sessão detectado (outra instância conectada). Aguardando ${Math.round(esperaConflito / 1000)} segundos para reconectar...`);
                agendarReconexao(esperaConflito);
            } else {
                const espera = proximoDelayBackoff();
                console.log(`[Conexão] Conexão fechada (código ${statusCode ?? 'desconhecido'}). Reconectando em ${Math.round(espera / 1000)}s...`);
                agendarReconexao(espera);
            }
        } else if (connection === 'open') {
            pairingRequested = false;
            tentativasReconexao = 0;
            console.log('✅ [WhatsApp] Bot conectado!');

            if (!cronsAgendados) {
                cronsAgendados = true;

                // Os crons usam sockAtual para sempre pegarem a conexão vigente após reconexões
                cron.schedule('0 21 * * *', () => {
                    console.log('⏰ [CRON] Iniciando Quiz Automático das 21:00 (Horário de Brasília)...');
                    if (!sockAtual) return console.log('[CRON] Sem conexão ativa, quiz ignorado.');
                    dispararQuizNoGrupo(GRUPO_QUIZ_JID, sockAtual);
                }, {
                    scheduled: true,
                    timezone: "America/Sao_Paulo"
                });

                cron.schedule('0 2 * * 0', () => {
                    console.log('⏰ [CRON] Executando reset semanal das atividades (Segunda-feira 02:00)...');
                    if (!sockAtual) return console.log('[CRON] Sem conexão ativa, reset ignorado.');
                    executarResetAtividades(sockAtual);
                }, {
                    scheduled: true,
                    timezone: "America/Sao_Paulo"
                });
            }
        }
    });

    sock.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            const mensagens = chatUpdate.messages || [];

            // aprende LID <-> número (inclusive de mensagens que falharam ao descriptografar)
            for (const msg of mensagens) {
                const k = msg?.key;
                if (k?.participant && k.participantPn && String(k.participant).endsWith('@lid')) {
                    aprenderMapeamentoLid(k.participant, k.participantPn);
                }
            }

            for (const m of mensagens) {
                try {
                    await processarMensagem(sock, m);
                } catch (err) {
                    console.error('❌ Erro no processamento:', err);
                }
            }
        } catch (err) {
            console.error('❌ Erro no processamento:', err);
        }
    });
}

connectToWhatsApp().catch((err) => {
    console.error('[Conexão] Falha na inicialização:', err?.message || err);
    agendarReconexao(proximoDelayBackoff());
});
