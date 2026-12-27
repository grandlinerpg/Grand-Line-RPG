const MSG_ANDROID = `📥 *DOWNLOAD — ANDROID* 📥

Baixe o aplicativo oficial do RPG para jogar em tela cheia, sem barra do navegador e com acesso mais rápido!

https://github.com/grandlinerpg/Grand-Line-RPG/releases/latest/download/GL.RPG.apk

1. Clique no link acima para baixar o arquivo *GL.RPG.apk* (~3,5 MB).
2. Abra o arquivo baixado no celular.
3. Se o Android pedir permissão de *"Fontes desconhecidas"*, basta ativar.
4. Se aparecer um aviso do Play Protect, toque em *Mais detalhes* > *Instalar assim mesmo*.`;

const MSG_IOS = `📥 *DOWNLOAD — IPHONE* 📥

Instale o Grand Line RPG direto na tela inicial do seu iPhone para jogar em tela cheia, sem barra do navegador e com acesso rápido!

https://grandlinerpg.github.io/Grand-Line-RPG/index.html

1. Abra o link acima no *Safari* (ou no *Chrome*).
2. Toque no botão de *Compartilhar* (o quadradinho com uma seta pra cima).
3. Role para baixo e toque em *"Adicionar à Tela de Início"*.
4. Toque em *Adicionar* no canto superior direito e pronto!`;

async function handleDownloadCommands(sock, m, text, from) {
    if (text === '!download') {
        await sock.sendMessage(from, { text: MSG_ANDROID }, { quoted: m });
        return true;
    }
    if (text === '!download ios' || text === '!download iphone') {
        await sock.sendMessage(from, { text: MSG_IOS }, { quoted: m });
        return true;
    }
    return false;
}

module.exports = { handleDownloadCommands };
