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
let NUMERO_BOT = "";
const BOT_ADMIN_PASS = process.env.BOT_ADMIN_PASS || "grandline123";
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

const DEBUG_GRUPOS = process.env.DEBUG_GRUPOS === '1';
const IDADE_MAX_MSG_MS = 3 * 60 * 1000;
const MAX_TENTATIVAS_RECONEXAO = 5;

// ESTADO DO PAINEL WEB
const painelBot = { status: 'close', pairingCode: null, logs: [] };
function logPainel(msg) {
    const hora = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    painelBot.logs.unshift(`[${hora}] ${msg}`);
    if (painelBot.logs.length > 25) painelBot.logs.pop();
    console.log(msg);
}

// IMPORTAÇÃO DO MÓDULO DE LEVEL
const { processarGanhoExp, handleLevelCommands } = require('./commands/level');

// FUNÇÕES DE SUPORTE COMPARTILHADAS
async function obterTemporadaAtual() {
    try {
        const infoRes = await axios.get(`${FIREBASE_URL}/coliseu/info.json`);
        return infoRes.data?.temporada || 1;
    } catch (e) { return 1; }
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

module.exports = {
    FIREBASE_URL, RECOMPENSA_ARENA_SALDO, RECOMPENSA_ARENA_EXP,
    GRUPO_COLISEU, GRUPO_QUIZ_JID, GRUPOS_ARENA, GRUPOS_PERMITIDOS,
    obterTemporadaAtual, obterEmojiFaccao, formatarJidPv, obterJidEfetivo, processarGanhoExp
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

const HANDLERS = [
    handleAdmCommands, handleLevelCommands, handleQuizCommands, handleTesouroCommands,
    handleRotaCommands, handleInfoCommands, handleInfohabCommands, handleEfeitosCommands,
    handleDesafiosCommands, handleAtividadesCommands, handleViagemCommands, handleMapaCommands,
    handleLocalizacaoCommands, handleCombatesCommands, handleVincularCommands, handleResetCommand,
    handleInventarioCommands, handleAtividadesInfoCommands, handleComboCommands, handleCardCommands,
    handleDownloadCommands
].filter((fn) => typeof fn === 'function');

process.on('unhandledRejection', (reason) => {
    if (reason?.message === 'bad-request') return;
    console.error('[Processo] unhandledRejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
    console.error('[Processo] uncaughtException:', err?.message || err);
});

// CONTROLE DE PAREAMENTO E RECONEXÃO
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pairingRequested = false;
let permitirPareamento = false;
let cronsAgendados = false;
let sockAtual = null;
let reconnectTimer = null;
let tentativasReconexao = 0;
let conflitosSeguidos = 0;
let ultimoConflito = 0;

function cancelarReconexao() {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
}

function proximoDelayBackoff() {
    tentativasReconexao++;
    return Math.min(5000 * Math.pow(2, Math.min(tentativasReconexao - 1, 4)), 60000);
}

function agendarReconexao(ms) {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectToWhatsApp(false).catch((err) => {
            logPainel('[Conexão] Falha ao reconectar: ' + (err?.message || err));
            if (tentativasReconexao < MAX_TENTATIVAS_RECONEXAO) {
                agendarReconexao(proximoDelayBackoff());
            } else {
                painelBot.status = 'close';
                logPainel('[Conexão] Limite de tentativas atingido. Reconexão automática pausada.');
            }
        });
    }, ms);
}

process.on('SIGTERM', () => {
    console.log('[Processo] SIGTERM recebido. Encerrando...');
    cancelarReconexao();
    try {
        if (sockAtual) { sockAtual.ev.removeAllListeners(); sockAtual.end(undefined); }
    } catch (_) {}
    setTimeout(() => process.exit(0), 500);
});

// PERSISTÊNCIA NO FIREBASE RTDB (/baileys_auth e /bot_config)
const fbHttp = axios.create({ timeout: 15000 });
function sanitizeRtdbKey(key) { return String(key ?? '').replace(/[.#$[\]/%]/g, '_'); }
function buildAuthUrl(subPath) {
    return `${FIREBASE_URL.replace(/\/+$/, '')}/baileys_auth/${String(subPath || '').replace(/^\/+/, '')}.json`;
}

async function carregarNumeroFirebase() {
    try {
        const res = await fbHttp.get(`${FIREBASE_URL}/bot_config/numero.json`);
        if (res.data) NUMERO_BOT = String(res.data).replace(/\D/g, '');
    } catch (_) {}
    return NUMERO_BOT;
}

async function comRetry(fn, tentativas = 4) {
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
        try { return await fn(); } catch (err) {
            ultimoErro = err;
            const status = err?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 429 && status !== 408) throw err;
            await delay(500 * Math.pow(2, i));
        }
    }
    throw ultimoErro;
}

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
    if (value === null || value === undefined) return fbDeletePath(subPath);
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
    try { await comRetry(() => fbHttp.delete(buildAuthUrl(subPath))); } catch (err) {
        if (err?.response?.status === 404) return;
        console.error(`[Firebase Auth DELETE] Erro em ${subPath}:`, err.message);
    }
}

function normalizeSessionValue(val) {
    if (!val || typeof val !== 'object') return val;
    if (val._sessions && typeof val._sessions === 'object') {
        for (const [k, entry] of Object.entries(val._sessions)) {
            if (!entry || typeof entry !== 'object') { delete val._sessions[k]; continue; }
            entry.chains = entry.chains && typeof entry.chains === 'object' ? entry.chains : {};
        }
    }
    if ('chains' in val && (!val.chains || typeof val.chains !== 'object')) val.chains = {};
    return val;
}

function convertAppStateSyncKey(val) {
    if (!val || typeof val !== 'object') return val;
    const KeyModel = proto?.Message?.AppStateSyncKeyData || proto?.Message?.AppSyncKeyData;
    if (KeyModel && typeof KeyModel.fromObject === 'function') {
        try { return KeyModel.fromObject(val); } catch (_) { return val; }
    }
    return val;
}

const CACHE_MAX_CHAVES = 5000;
const AUSENTE_TTL_MS = 20 * 1000;
const keysCache = new Map();
const chavesAusentes = new Map();

function guardarNoCache(subPath, value) {
    keysCache.delete(subPath);
    keysCache.set(subPath, value);
    chavesAusentes.delete(subPath);
    if (keysCache.size > CACHE_MAX_CHAVES) keysCache.delete(keysCache.keys().next().value);
}
function limparCacheKeys() { keysCache.clear(); chavesAusentes.clear(); }

async function lerChaveComCache(subPath) {
    if (keysCache.has(subPath)) return keysCache.get(subPath);
    const ate = chavesAusentes.get(subPath);
    if (ate && ate > Date.now()) return null;
    const value = await fbGetSerialized(subPath);
    if (value !== null && value !== undefined) guardarNoCache(subPath, value);
    else chavesAusentes.set(subPath, Date.now() + AUSENTE_TTL_MS);
    return value;
}

async function clearFirebaseAuthSession() {
    limparCacheKeys();
    await fbDeletePath('creds');
    await fbDeletePath('keys');
}

async function useFirebaseAuthState() {
    let creds = null, leituraOk = false;
    for (let i = 0; i < 5 && !leituraOk; i++) {
        try { creds = await fbGetSerialized('creds'); leituraOk = true; }
        catch (_) { await delay(2000 * (i + 1)); }
    }
    if (!leituraOk) throw new Error('Não foi possível ler as credenciais do Firebase.');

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
                    if (value !== null && value !== undefined) {
                        if (type === 'session') value = normalizeSessionValue(value);
                        else if (type === 'app-state-sync-key') value = convertAppStateSyncKey(value);
                        data[id] = value;
                    }
                } catch (_) {}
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
                        keysCache.delete(subPath); chavesAusentes.delete(subPath);
                        tarefas.push(fbDeletePath(subPath));
                    } else {
                        guardarNoCache(subPath, value);
                        tarefas.push(fbPutSerialized(subPath, value));
                    }
                }
            }
            for (let i = 0; i < tarefas.length; i += 10) await Promise.all(tarefas.slice(i, i + 10));
        }
    };

    let credsSalvando = false, credsPendente = false;
    const saveCreds = async () => {
        if (credsSalvando) { credsPendente = true; return; }
        credsSalvando = true;
        try {
            do { credsPendente = false; await fbPutSerialized('creds', creds); } while (credsPendente);
        } finally { credsSalvando = false; }
    };

    return { state: { creds, keys }, saveCreds };
}

// PROCESSAMENTO DE MENSAGENS
const mensagensVistas = new Map();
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
    const n = typeof t === 'object' ? (typeof t.toNumber === 'function' ? t.toNumber() : Number(t.low)) : Number(t);
    return n ? n * 1000 : 0;
}

async function processarMensagem(sock, m) {
    if (!m || !m.key || m.key.fromMe || !m.message) return;
    if (m.key.participant && String(m.key.participant).endsWith('@lid')) {
        const pn = m.key.participantPn || m.key.participantAlt;
        if (pn) m.key.participant = pn;
    }

    const rawText = m.message.conversation || m.message.extendedTextMessage?.text ||
                    m.message.imageMessage?.caption || m.message.videoMessage?.caption || '';
    const text = rawText.trim().toLowerCase();
    const from = m.key.remoteJid;
    if (!text) return;

    const ts = timestampMs(m);
    if (ts && Date.now() - ts > IDADE_MAX_MSG_MS) return;
    if (jaProcessada(`${from}:${m.key.id}`)) return;

    if (DEBUG_GRUPOS && String(from).endsWith('@g.us')) {
        console.log(`[Msg grupo] ${from} | participante: ${m.key.participant} | texto: ${text.slice(0, 40)}`);
    }

    for (const handler of HANDLERS) {
        if (await handler(sock, m, text, from)) return;
    }
}

// INICIALIZAÇÃO DO BOT WHATSAPP
async function connectToWhatsApp(comPareamento = false) {
    cancelarReconexao();
    if (sockAtual) {
        try { sockAtual.ev.removeAllListeners(); sockAtual.end(undefined); } catch (_) {}
        sockAtual = null;
    }

    await carregarNumeroFirebase();
    permitirPareamento = comPareamento;
    painelBot.status = comPareamento ? 'pairing' : 'connecting';

    const { state, saveCreds } = await useFirebaseAuthState();

    // Se não há sessão registrada e o usuário não pediu nova conexão pela página, não conecta
    if (!state.creds?.registered && !permitirPareamento) {
        painelBot.status = 'close';
        logPainel('[Conexão] Nenhuma sessão ativa. Aguardando Nova Conexão pelo painel.');
        return;
    }

    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch (_) {}
    let logger;
    try { logger = require('pino')({ level: 'warn' }); } catch (_) { logger = undefined; }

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

    sock.ev.on('connection.update', async (update) => {
        if (sock !== sockAtual) return;
        const { connection, lastDisconnect, qr } = update;

        if ((qr || connection === 'connecting') && !sock.authState.creds.registered && permitirPareamento && !pairingRequested) {
            if (!NUMERO_BOT || NUMERO_BOT.length < 10) {
                logPainel('[Pareamento] Número do bot não configurado no painel.');
                return;
            }
            pairingRequested = true;
            setTimeout(async () => {
                try {
                    const code = await sock.requestPairingCode(NUMERO_BOT);
                    painelBot.pairingCode = code;
                    painelBot.status = 'pairing';
                    logPainel(`🔑 CÓDIGO DE PAREAMENTO: ${code}`);
                } catch (err) {
                    pairingRequested = false;
                    logPainel('[Pareamento] Erro: ' + err.message);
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

            try { sock.ev.removeAllListeners(); } catch (_) {}
            if (sockAtual === sock) sockAtual = null;

            // 1. Reinício normal logo após parear
            if (statusCode === DisconnectReason.restartRequired) {
                logPainel('[Conexão] Reinício solicitado pelo WhatsApp (restartRequired)...');
                agendarReconexao(1500);
                return;
            }

            painelBot.pairingCode = null;
            permitirPareamento = false;

            // 2. Sessão perdida/invalidada: limpa e PARA (não spamma o WhatsApp)
            const sessaoPerdida = statusCode === DisconnectReason.loggedOut ||
                                  statusCode === DisconnectReason.badSession ||
                                  statusCode === DisconnectReason.multideviceMismatch ||
                                  statusCode === 403;

            if (sessaoPerdida || !sock.authState.creds?.registered) {
                painelBot.status = 'close';
                cancelarReconexao();
                logPainel(`[Conexão] Sessão encerrada (código ${statusCode ?? 'desconhecido'}). Limpando sessão e pausando reconexão.`);
                await clearFirebaseAuthSession();
                return;
            }

            // 3. Limite de tentativas atingido: para para evitar bloqueio temporário
            if (tentativasReconexao >= MAX_TENTATIVAS_RECONEXAO) {
                painelBot.status = 'close';
                cancelarReconexao();
                logPainel(`[Conexão] ${MAX_TENTATIVAS_RECONEXAO} falhas seguidas. Reconexão automática pausada. Use o painel para reconectar.`);
                return;
            }

            // 4. Conflito de sessão (outra instância conectada): espera mais tempo
            if (isConflict) {
                const agora = Date.now();
                if (agora - ultimoConflito > 5 * 60 * 1000) conflitosSeguidos = 0;
                ultimoConflito = agora;
                conflitosSeguidos++;
                tentativasReconexao++;
                const esperaConflito = Math.min(25000 * Math.pow(2, conflitosSeguidos - 1), 120000);
                painelBot.status = 'connecting';
                logPainel(`[Conexão] Conflito de sessão. Tentativa ${tentativasReconexao}/${MAX_TENTATIVAS_RECONEXAO} em ${Math.round(esperaConflito / 1000)}s...`);
                agendarReconexao(esperaConflito);
                return;
            }

            // 5. Queda temporária de rede/servidor: reconecta com backoff
            const espera = proximoDelayBackoff();
            painelBot.status = 'connecting';
            logPainel(`[Conexão] Queda (código ${statusCode ?? 'desconhecido'}). Tentativa ${tentativasReconexao}/${MAX_TENTATIVAS_RECONEXAO} em ${Math.round(espera / 1000)}s...`);
            agendarReconexao(espera);

        } else if (connection === 'open') {
            pairingRequested = false;
            permitirPareamento = false;
            tentativasReconexao = 0;
            conflitosSeguidos = 0;
            painelBot.status = 'open';
            painelBot.pairingCode = null;
            logPainel('✅ [WhatsApp] Bot conectado!');

            if (!cronsAgendados) {
                cronsAgendados = true;
                cron.schedule('0 21 * * *', () => {
                    if (!sockAtual) return;
                    dispararQuizNoGrupo(GRUPO_QUIZ_JID, sockAtual);
                }, { scheduled: true, timezone: "America/Sao_Paulo" });

                cron.schedule('0 2 * * 0', () => {
                    if (!sockAtual) return;
                    executarResetAtividades(sockAtual);
                }, { scheduled: true, timezone: "America/Sao_Paulo" });
            }
        }
    });

    sock.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            for (const m of (chatUpdate.messages || [])) {
                try { await processarMensagem(sock, m); }
                catch (err) { console.error('❌ Erro no processamento:', err); }
            }
        } catch (err) { console.error('❌ Erro no processamento:', err); }
    });
}

// SERVIDOR WEB + API DO PAINEL + AUTO-PING
const app = express();
const PORT = process.env.PORT || 3000;
const RENDER_URL = process.env.RENDER_EXTERNAL_URL;

app.use(express.json());
app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-admin-key');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

function authPainel(req, res, next) {
    if (req.headers['x-admin-key'] !== BOT_ADMIN_PASS) {
        return res.status(401).json({ erro: 'Senha admin incorreta.' });
    }
    next();
}

app.get('/', (req, res) => res.send('⚔️ Bot Grand Line RPG Online na Render!'));

app.get('/api/bot/status', authPainel, (req, res) => {
    res.json({
        status: painelBot.status,
        numero: NUMERO_BOT,
        pairingCode: painelBot.pairingCode,
        logs: painelBot.logs
    });
});

app.post('/api/bot/numero', authPainel, async (req, res) => {
    const limpo = String(req.body?.numero || '').replace(/\D/g, '');
    if (limpo.length < 10) return res.status(400).json({ erro: 'Número inválido.' });
    NUMERO_BOT = limpo;
    try { await fbHttp.put(`${FIREBASE_URL}/bot_config/numero.json`, JSON.stringify(NUMERO_BOT)); } catch (_) {}
    logPainel(`[Painel] Número salvo no Firebase: ${NUMERO_BOT}`);
    res.json({ ok: true, mensagem: `Número ${NUMERO_BOT} salvo!` });
});

app.post('/api/bot/parear', authPainel, async (req, res) => {
    await carregarNumeroFirebase();
    if (!NUMERO_BOT || NUMERO_BOT.length < 10) {
        return res.status(400).json({ erro: 'Salve o número do bot antes de gerar o código.' });
    }
    logPainel(`[Painel] Nova conexão solicitada para ${NUMERO_BOT}...`);
    cancelarReconexao();
    await clearFirebaseAuthSession();
    pairingRequested = false;
    tentativasReconexao = 0;
    painelBot.pairingCode = null;
    connectToWhatsApp(true).catch((e) => logPainel('[Erro] ' + e.message));
    res.json({ ok: true, mensagem: 'Gerando código! Aguarde alguns segundos...' });
});

app.post('/api/bot/reconectar', authPainel, (req, res) => {
    logPainel('[Painel] Reconexão manual solicitada...');
    cancelarReconexao();
    pairingRequested = false;
    tentativasReconexao = 0;
    connectToWhatsApp(false).catch((e) => logPainel('[Erro] ' + e.message));
    res.json({ ok: true, mensagem: 'Tentando reconectar com a sessão salva...' });
});

app.post('/api/bot/limpar', authPainel, async (req, res) => {
    logPainel('[Painel] Limpando sessão no Firebase...');
    cancelarReconexao();
    try { if (sockAtual) { sockAtual.ev.removeAllListeners(); sockAtual.end(undefined); sockAtual = null; } } catch (_) {}
    await clearFirebaseAuthSession();
    pairingRequested = false;
    permitirPareamento = false;
    tentativasReconexao = 0;
    painelBot.pairingCode = null;
    painelBot.status = 'close';
    res.json({ ok: true, mensagem: 'Sessão limpa! Clique em Nova Conexão quando quiser parear.' });
});

app.listen(PORT, () => {
    console.log(`[Web] Servidor ativo na porta ${PORT}`);
    if (RENDER_URL) {
        setInterval(async () => {
            try { await axios.get(RENDER_URL, { timeout: 15000 }); }
            catch (err) { console.error('[Auto-Ping] Erro:', err.message); }
        }, 10 * 60 * 1000);
    }
});

// Ao iniciar, só conecta se já existir sessão registrada no Firebase
connectToWhatsApp(false).catch((err) => {
    logPainel('[Conexão] Falha na inicialização: ' + (err?.message || err));
});
