// js/palavra-pdf.js - Gera o PDF da Palavra (compartilhado por lider,
// discipulador e pastor). Visual moderno com as cores da marca:
// azul (#0a3d66) + verde (#3fae9f). Preserva a formatacao do texto
// (quebras de linha e paragrafos) e repete cabecalho/rodape em todas
// as paginas, com numeracao "Pagina X de Y".
(function () {
    var COR = {
        azul: [10, 61, 102],
        azul2: [14, 82, 133],
        azulEscuro: [6, 42, 71],
        verde: [63, 174, 159],
        verdeClaro: [143, 224, 210],
        texto: [36, 56, 76],
        cinza: [102, 121, 140],
        linha: [209, 221, 234],
        cardBg: [242, 247, 252],
        branco: [255, 255, 255]
    };

    var CDN_JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

    function obterJsPDF() {
        if (typeof window !== 'undefined' && window.jspdf && window.jspdf.jsPDF) {
            return Promise.resolve(window.jspdf.jsPDF);
        }
        return new Promise(function (resolve, reject) {
            if (typeof document === 'undefined') { reject(new Error('Sem DOM')); return; }
            var s = document.createElement('script');
            s.src = CDN_JSPDF;
            s.onload = function () {
                if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
                else reject(new Error('jsPDF indisponivel'));
            };
            s.onerror = function () { reject(new Error('Falha ao carregar jsPDF')); };
            document.head.appendChild(s);
        });
    }

    async function carregarLogo() {
        try {
            var resp = await fetch('logo.png', { cache: 'force-cache' });
            var blob = await resp.blob();
            return await new Promise(function (res, rej) {
                var fr = new FileReader();
                fr.onload = function () { res(fr.result); };
                fr.onerror = function () { rej(new Error('logo')); };
                fr.readAsDataURL(blob);
            });
        } catch (e) { return null; }
    }

    function dataBR(data) {
        if (!data) return '';
        var s = String(data).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
            var p = s.slice(0, 10).split('-');
            return p[2] + '/' + p[1] + '/' + p[0];
        }
        return s;
    }

    function agoraBR() {
        var d = new Date();
        function pad(n) { return String(n).padStart(2, '0'); }
        return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() +
            ' as ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function faixaGradiente(doc, x, y, w, h, c1, c2) {
        var passos = 48;
        var lw = w / passos;
        for (var i = 0; i < passos; i++) {
            var t = i / (passos - 1);
            doc.setFillColor(
                Math.round(c1[0] + (c2[0] - c1[0]) * t),
                Math.round(c1[1] + (c2[1] - c1[1]) * t),
                Math.round(c1[2] + (c2[2] - c1[2]) * t)
            );
            doc.rect(x + i * lw, y, lw + 0.5, h, 'F');
        }
    }

    function desenharCabecalho(doc, logo, tema, continuacao) {
        var W = doc.internal.pageSize.getWidth();
        var H = 26;

        faixaGradiente(doc, 0, 0, W, H, COR.azul2, COR.azulEscuro);
        doc.setFillColor(COR.verde[0], COR.verde[1], COR.verde[2]);
        doc.rect(0, H, W, 1.4, 'F');

        var lx = 16, ly = 6, ls = 15;
        doc.setFillColor(COR.branco[0], COR.branco[1], COR.branco[2]);
        doc.roundedRect(lx, ly, ls, ls, 3, 3, 'F');
        if (logo) {
            try { doc.addImage(logo, 'PNG', lx + 1.4, ly + 1.4, ls - 2.8, ls - 2.8); } catch (e) { }
        }

        doc.setTextColor(COR.branco[0], COR.branco[1], COR.branco[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12.5);
        doc.text('Igreja Videira Jatai', lx + ls + 6, ly + 6);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(169, 198, 224);
        doc.text(continuacao ? 'Palavra (continuacao)' : 'Sistema de Celulas', lx + ls + 6, ly + 11.5);

        if (!continuacao && tema) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            var label = 'PALAVRA';
            var tw = doc.getTextWidth(label);
            var pw = tw + 10, ph = 7;
            var px = W - 16 - pw, py = 9.5;
            doc.setFillColor(COR.verde[0], COR.verde[1], COR.verde[2]);
            doc.roundedRect(px, py, pw, ph, 3.5, 3.5, 'F');
            doc.setTextColor(COR.branco[0], COR.branco[1], COR.branco[2]);
            doc.text(label, px + pw / 2, py + ph / 2 + 1.2, { align: 'center' });
        } else if (continuacao && tema) {
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(8);
            doc.setTextColor(COR.branco[0], COR.branco[1], COR.branco[2]);
            var t = tema;
            var maxW = W - 100;
            if (doc.getTextWidth(t) > maxW) {
                while (t.length > 4 && doc.getTextWidth(t + '...') > maxW) t = t.slice(0, -1);
                t = t.replace(/\s+\S*$/, '') + '...';
            }
            doc.text(t, W - 16, ly + 9, { align: 'right' });
        }

        return H + 1.4;
    }

    async function construir(p) {
        if (!p) throw new Error('Sem palavra');
        var JsPDF = await obterJsPDF();
        var doc = new JsPDF('p', 'mm', 'a4');

        var W = doc.internal.pageSize.getWidth();
        var H = doc.internal.pageSize.getHeight();
        var ml = 18, mr = 18;
        var cw = W - ml - mr;
        var bottom = H - 20;

        var tema = String(p.tema || 'Palavra').trim();
        var dataPalavra = dataBR(p.data) || 'Nao informada';
        var dataDownload = agoraBR();
        var texto = String(p.texto || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        var logo = await carregarLogo();

        // ----- Pagina 1: cabecalho + titulo + cartoes de dados -----
        var y = desenharCabecalho(doc, logo, tema, false);
        y += 12;

        doc.setTextColor(COR.azul[0], COR.azul[1], COR.azul[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(19);
        var tituloLinhas = doc.splitTextToSize(tema, cw);
        for (var i = 0; i < tituloLinhas.length; i++) {
            doc.text(tituloLinhas[i], ml, y);
            y += 8.6;
        }
        y += 1.5;

        var gap = 6;
        var cardW = (cw - gap) / 2;
        var cardH = 17;
        var cards = [
            { rotulo: 'DATA DA PALAVRA', valor: dataPalavra },
            { rotulo: 'BAIXADO EM', valor: dataDownload }
        ];
        for (var c = 0; c < cards.length; c++) {
            var x = ml + c * (cardW + gap);
            doc.setFillColor(COR.cardBg[0], COR.cardBg[1], COR.cardBg[2]);
            doc.setDrawColor(COR.linha[0], COR.linha[1], COR.linha[2]);
            doc.setLineWidth(0.4);
            doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');
            doc.setFillColor(COR.verde[0], COR.verde[1], COR.verde[2]);
            doc.roundedRect(x, y, 2.2, cardH, 1.1, 1.1, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(COR.cinza[0], COR.cinza[1], COR.cinza[2]);
            doc.text(cards[c].rotulo, x + 5, y + 6);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(COR.azul[0], COR.azul[1], COR.azul[2]);
            var val = doc.splitTextToSize(cards[c].valor, cardW - 9);
            doc.text(val[0], x + 5, y + 12.5);
        }
        y += cardH + 8;

        doc.setDrawColor(COR.linha[0], COR.linha[1], COR.linha[2]);
        doc.setLineWidth(0.5);
        doc.line(ml, y, ml + cw, y);
        y += 8;

        // ----- Corpo: preserva quebras e paragrafos, com quebra de pagina -----
        var fs = 11, lh = 6.2;
        var linhas = texto.length ? texto.split('\n') : [''];

        function novaPagina() {
            doc.addPage();
            y = desenharCabecalho(doc, logo, tema, true) + 12;
        }

        function estiloCorpo() {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(fs);
            doc.setTextColor(COR.texto[0], COR.texto[1], COR.texto[2]);
        }

        function escreverLinha(txt) {
            // O splitTextToSize mede a largura com a fonte atual; aplica o mesmo
            // estilo que sera usado no desenho (inclusive apos a quebra de pagina).
            estiloCorpo();
            var wraps = doc.splitTextToSize(txt, cw);
            for (var k = 0; k < wraps.length; k++) {
                if (y + lh > bottom) {
                    novaPagina();
                    // O cabecalho de continuacao deixa o estado do texto em branco
                    // (fonte italica 8pt). Sem reaplicar o estilo a linha seguinte
                    // sairia invisivel (branco sobre branco).
                    estiloCorpo();
                }
                doc.text(wraps[k], ml, y);
                y += lh;
            }
        }

        for (var l = 0; l < linhas.length; l++) {
            var ln = linhas[l];
            if (ln.trim() === '') {
                if (y + lh > bottom) novaPagina();
                y += lh * 0.6;
            } else {
                escreverLinha(ln);
            }
        }

        // ----- Rodape em todas as paginas + numeracao -----
        var total = doc.getNumberOfPages();
        for (var pg = 1; pg <= total; pg++) {
            doc.setPage(pg);
            doc.setDrawColor(COR.linha[0], COR.linha[1], COR.linha[2]);
            doc.setLineWidth(0.4);
            doc.line(16, H - 14, W - 16, H - 14);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(COR.cinza[0], COR.cinza[1], COR.cinza[2]);
            doc.text('Igreja Videira Jatai - Sistema de Celulas', 16, H - 9);
            doc.text('Pagina ' + pg + ' de ' + total, W - 16, H - 9, { align: 'right' });
        }

        var nome = tema.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'palavra';
        return { doc: doc, nome: nome };
    }

    async function gerar(p) {
        var r = await construir(p);
        r.doc.save('Palavra_' + r.nome + '.pdf');
        return r.doc;
    }

    window.PalavraPDF = { gerar: gerar, _construir: construir };
})();
