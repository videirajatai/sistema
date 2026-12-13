/**
 * biblia-marcacoes.js - Destaques por cor e notas por versiculo
 *
 * - Destaques valem por referencia (livro/capitulo/versiculo) em TODAS as versoes.
 * - Notas sao privadas do usuario.
 * - Funciona offline via localStorage e sincroniza com Supabase quando disponivel.
 *
 * Integra com js/biblia.js: apos renderizar o capitulo, biblia.js chama
 * BibliaMarcacoes.aplicarCapitulo(container, ctx).
 */
const BibliaMarcacoes = (function () {
    'use strict';

    const CORES = {
        amarelo: { nome: 'Amarelo', bg: '#fff3c4', dot: '#f2cf5b', texto: '#6b5300' },
        verde:   { nome: 'Verde',   bg: '#d9f7e3', dot: '#86d9a5', texto: '#12633a' },
        azul:    { nome: 'Azul',    bg: '#dceafe', dot: '#8fbcf2', texto: '#124a86' },
        rosa:    { nome: 'Rosa',    bg: '#ffe0ef', dot: '#f2a3c8', texto: '#8a2757' },
        roxo:    { nome: 'Roxo',    bg: '#e8e1ff', dot: '#b3a0f0', texto: '#4b2f8a' },
        laranja: { nome: 'Laranja', bg: '#ffe6d1', dot: '#f3b477', texto: '#8a4a12' }
    };

    const LS_KEY = 'biblia_marcacoes_v1';
    const TABELA = 'biblia_marcacoes';

    let marcas = {};             // ref -> { livro, capitulo, versiculo, cor, nota, versao, trecho, vlabel, livroNome, _ts }
    let areaAtual = null;
    let ctxAtual = null;
    let versiculoAtual = null;
    let pronto = false;
    let userId = null;
    let remotoOk = true;
    let salvarNotaTimer = null;
    let filtroAtual = 'todas';

    // ---------- utilidades ----------
    function _temSupabase() {
        try {
            return typeof supabaseClient !== 'undefined' && supabaseClient && typeof supabaseClient.from === 'function';
        } catch (e) { return false; }
    }

    function _ref(livro, cap, v) { return livro + '.' + cap + '.' + v; }

    function _lerLocal() {
        try { marcas = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; }
        catch (e) { marcas = {}; }
    }

    function _salvarLocal() {
        try { localStorage.setItem(LS_KEY, JSON.stringify(marcas)); } catch (e) {}
    }

    async function _obterUserId() {
        if (userId) return userId;
        if (!_temSupabase()) return null;
        try {
            const { data } = await supabaseClient.auth.getUser();
            userId = (data && data.user && data.user.id) || null;
        } catch (e) { userId = null; }
        return userId;
    }

    // ---------- sincronizacao ----------
    async function sincronizar() {
        if (!_temSupabase() || !remotoOk) return;
        const uid = await _obterUserId();
        if (!uid) return;
        try {
            const { data, error } = await supabaseClient
                .from(TABELA)
                .select('livro,capitulo,versiculo,cor,nota,versao,atualizado_em')
                .eq('user_id', uid);
            if (error) throw error;
            (data || []).forEach(function (r) {
                const ref = _ref(r.livro, r.capitulo, r.versiculo);
                const local = marcas[ref];
                const tsRemoto = r.atualizado_em ? Date.parse(r.atualizado_em) : 0;
                const tsLocal = (local && local._ts) || 0;
                if (!local || tsRemoto >= tsLocal) {
                    marcas[ref] = Object.assign({}, local || {}, {
                        livro: r.livro, capitulo: r.capitulo, versiculo: r.versiculo,
                        cor: r.cor || null, nota: r.nota || null, versao: r.versao || null,
                        _ts: tsRemoto || Date.now()
                    });
                }
            });
            _salvarLocal();
            _reaplicar();
        } catch (e) {
            remotoOk = false;
            console.warn('Bíblia: sincronização remota indisponível (usando local).', e && e.message);
        }
    }

    async function _enviarRemoto(m) {
        if (!_temSupabase() || !remotoOk) return;
        const uid = await _obterUserId();
        if (!uid) return;
        try {
            const { error } = await supabaseClient.from(TABELA).upsert({
                user_id: uid,
                versao: m.versao || null,
                livro: m.livro,
                capitulo: m.capitulo,
                versiculo: m.versiculo,
                cor: m.cor || null,
                nota: m.nota || null,
                atualizado_em: new Date(m._ts || Date.now()).toISOString()
            }, { onConflict: 'user_id,livro,capitulo,versiculo' });
            if (error) console.warn('Bíblia: falha ao salvar na nuvem.', error.message);
        } catch (e) { /* silencioso */ }
    }

    async function _apagarRemoto(m) {
        if (!_temSupabase() || !remotoOk || !m) return;
        const uid = await _obterUserId();
        if (!uid) return;
        try {
            const { error } = await supabaseClient.from(TABELA).delete()
                .eq('user_id', uid)
                .eq('livro', m.livro)
                .eq('capitulo', m.capitulo)
                .eq('versiculo', m.versiculo);
            if (error) console.warn('Bíblia: falha ao remover na nuvem.', error.message);
        } catch (e) { /* silencioso */ }
    }

    // ---------- regras de marcacao ----------
    function _definir(ref, patch) {
        const atual = marcas[ref] || {};
        const novo = Object.assign({}, atual, patch, { _ts: Date.now() });
        const vazia = !novo.cor && !novo.nota;
        if (vazia) {
            delete marcas[ref];
            _salvarLocal();
            _apagarRemoto(atual.livro ? atual : { livro: novo.livro, capitulo: novo.capitulo, versiculo: novo.versiculo });
        } else {
            marcas[ref] = novo;
            _salvarLocal();
            _enviarRemoto(novo);
        }
        _reaplicar();
        if (_listaAberta()) _renderLista();
    }

    function aplicarCapitulo(container, ctx) {
        if (container) areaAtual = container;
        if (ctx) ctxAtual = ctx;
        _reaplicar();
    }

    function _reaplicar() {
        if (!areaAtual) return;
        const versos = areaAtual.querySelectorAll('.verse');
        versos.forEach(function (el) {
            const ref = el.getAttribute('data-ref');
            el.querySelectorAll('.note-chip').forEach(function (n) { n.remove(); });
            el.classList.remove('has-mark');
            el.removeAttribute('data-cor');
            const m = marcas[ref];
            if (!m) return;
            if (m.cor && CORES[m.cor]) {
                el.setAttribute('data-cor', m.cor);
                el.classList.add('has-mark');
            }
            if (m.nota) {
                const chip = document.createElement('span');
                chip.className = 'note-chip';
                const icon = document.createElement('i');
                icon.className = 'fas fa-pen';
                chip.appendChild(icon);
                chip.appendChild(document.createTextNode(m.nota));
                el.appendChild(chip);
            }
        });
    }

    // ---------- UI: montagem ----------
    function _montarUI() {
        if (document.getElementById('bmOverlay')) return;

        const swatches = Object.keys(CORES).map(function (id) {
            const c = CORES[id];
            return '<button type="button" class="swatch" data-cor="' + id + '" title="' + c.nome + '" ' +
                'style="background:' + c.bg + '"><i class="fas fa-check" style="color:' + c.texto + '"></i></button>';
        }).join('');

        const overlay = document.createElement('div');
        overlay.id = 'bmOverlay';
        overlay.className = 'bsheet-overlay';
        overlay.innerHTML =
            '<div class="bsheet" id="bmSheet" role="dialog" aria-modal="true">' +
                '<div class="bsheet-grip"></div>' +
                '<div class="bsheet-head">' +
                    '<div class="bsheet-head-txt">' +
                        '<div class="bsheet-ref" id="bmRef">Versículo</div>' +
                        '<div class="bsheet-snippet" id="bmSnippet"></div>' +
                    '</div>' +
                    '<button type="button" class="bsheet-x" id="bmFechar" aria-label="Fechar"><i class="fas fa-times"></i></button>' +
                '</div>' +
                '<div id="bmCoresArea">' +
                    '<div class="bm-label">Marcar com cor</div>' +
                    '<div class="bm-cores" id="bmCores">' + swatches + '</div>' +
                    '<div class="bm-acoes">' +
                        '<button type="button" class="bsheet-btn" id="bmNotaBtn"><i class="fas fa-pen"></i> Nota</button>' +
                        '<button type="button" class="bsheet-btn" id="bmCopiarBtn"><i class="fas fa-copy"></i> Copiar</button>' +
                        '<button type="button" class="bsheet-btn danger" id="bmRemoverBtn"><i class="fas fa-eraser"></i> Limpar</button>' +
                    '</div>' +
                '</div>' +
                '<div id="bmNotaArea" style="display:none">' +
                    '<div class="bm-label"><i class="fas fa-pen"></i> Sua nota</div>' +
                    '<textarea id="bmNota" placeholder="Escreva o que este versículo falou com você..."></textarea>' +
                    '<div class="bm-note-acoes">' +
                        '<button type="button" class="bsheet-btn" id="bmVoltar">Voltar</button>' +
                        '<button type="button" class="bsheet-btn primary" id="bmSalvarNota">Salvar nota</button>' +
                    '</div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(overlay);

        const lista = document.createElement('div');
        lista.id = 'bmListaOverlay';
        lista.className = 'bsheet-overlay';
        lista.innerHTML =
            '<div class="bsheet tall" role="dialog" aria-modal="true">' +
                '<div class="bsheet-grip"></div>' +
                '<div class="bsheet-head">' +
                    '<div class="bsheet-head-txt">' +
                        '<div class="bsheet-ref">Minhas marcas</div>' +
                        '<div class="bsheet-sub">Destaques e notas da sua Bíblia</div>' +
                    '</div>' +
                    '<button type="button" class="bsheet-x" id="bmListaFechar" aria-label="Fechar"><i class="fas fa-times"></i></button>' +
                '</div>' +
                '<div class="mfiltros">' +
                    '<button type="button" class="mfiltro ativo" data-filtro="todas">Todas</button>' +
                    '<button type="button" class="mfiltro" data-filtro="destaques">Destaques</button>' +
                    '<button type="button" class="mfiltro" data-filtro="notas">Notas</button>' +
                '</div>' +
                '<div class="marcas-list" id="bmLista"></div>' +
            '</div>';
        document.body.appendChild(lista);

        _bindUI();
    }

    function _bindUI() {
        const overlay = document.getElementById('bmOverlay');
        const listaOverlay = document.getElementById('bmListaOverlay');

        document.getElementById('bmFechar').addEventListener('click', fecharSheet);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) fecharSheet(); });

        document.getElementById('bmCores').addEventListener('click', function (e) {
            const sw = e.target.closest('.swatch');
            if (!sw || !versiculoAtual) return;
            const cor = sw.getAttribute('data-cor');
            const atual = (marcas[versiculoAtual.ref] || {}).cor;
            const nova = (atual === cor) ? null : cor;
            _definir(versiculoAtual.ref, { cor: nova });
            fecharSheet();
        });

        document.getElementById('bmNotaBtn').addEventListener('click', function () {
            _modoNota(true);
            const ta = document.getElementById('bmNota');
            if (ta) { ta.focus(); }
        });

        document.getElementById('bmVoltar').addEventListener('click', function () {
            _modoNota(false);
        });

        document.getElementById('bmSalvarNota').addEventListener('click', function () {
            _salvarNotaAtual();
            fecharSheet();
        });

        document.getElementById('bmNota').addEventListener('input', function () {
            if (salvarNotaTimer) clearTimeout(salvarNotaTimer);
            salvarNotaTimer = setTimeout(_salvarNotaAtual, 700);
        });

        document.getElementById('bmCopiarBtn').addEventListener('click', function () {
            if (!versiculoAtual) return;
            const txt = versiculoAtual.refDisplay + ' — ' + versiculoAtual.texto;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(txt).then(function () {
                    _toast('Versículo copiado.');
                }).catch(function () { _toast('Não foi possível copiar.', 'erro'); });
            } else {
                _toast('Copiar não suportado neste navegador.', 'aviso');
            }
        });

        document.getElementById('bmRemoverBtn').addEventListener('click', function () {
            if (!versiculoAtual) return;
            _definir(versiculoAtual.ref, { cor: null, nota: null });
            fecharSheet();
        });

        // Lista de marcas
        document.getElementById('bmListaFechar').addEventListener('click', fecharLista);
        listaOverlay.addEventListener('click', function (e) { if (e.target === listaOverlay) fecharLista(); });
        document.querySelector('.mfiltros').addEventListener('click', function (e) {
            const b = e.target.closest('.mfiltro');
            if (!b) return;
            filtroAtual = b.getAttribute('data-filtro');
            document.querySelectorAll('.mfiltro').forEach(function (x) { x.classList.toggle('ativo', x === b); });
            _renderLista();
        });

        // Clique em um versiculo do texto
        document.addEventListener('click', function (e) {
            const el = e.target.closest('.verse');
            if (!el || !areaAtual || !areaAtual.contains(el)) return;
            e.preventDefault();
            _abrirParaVerso(el);
        });
    }

    function _modoNota(ativo) {
        const cores = document.getElementById('bmCoresArea');
        const nota = document.getElementById('bmNotaArea');
        if (!cores || !nota) return;
        cores.style.display = ativo ? 'none' : '';
        nota.style.display = ativo ? '' : 'none';
    }

    function _abrirParaVerso(el) {
        const livro = el.getAttribute('data-livro');
        const livroNome = el.getAttribute('data-livro-nome') || (ctxAtual && ctxAtual.livroNome) || '';
        const cap = el.getAttribute('data-cap');
        const v = el.getAttribute('data-v');
        const vlabel = el.getAttribute('data-vlabel') || v;
        const ref = el.getAttribute('data-ref') || _ref(livro, cap, v);
        const textoEl = el.querySelector('.vtext');
        const texto = textoEl ? textoEl.textContent : '';

        versiculoAtual = {
            ref: ref,
            livro: livro, livroNome: livroNome,
            cap: Number(cap), v: Number(v), vlabel: vlabel,
            refDisplay: livroNome + ' ' + cap + ':' + vlabel,
            texto: texto
        };

        const m = marcas[ref] || {};
        document.getElementById('bmRef').textContent = versiculoAtual.refDisplay;
        document.getElementById('bmSnippet').textContent = texto;
        document.getElementById('bmNota').value = m.nota || '';
        document.querySelectorAll('#bmCores .swatch').forEach(function (s) {
            s.classList.toggle('sel', s.getAttribute('data-cor') === m.cor);
        });
        _modoNota(false);
        document.getElementById('bmOverlay').classList.add('open');
    }

    function _salvarNotaAtual() {
        if (!versiculoAtual) return;
        const ta = document.getElementById('bmNota');
        const nota = ta ? ta.value.trim() : '';
        const atual = marcas[versiculoAtual.ref] || {};
        _definir(versiculoAtual.ref, {
            nota: nota || null,
            livro: versiculoAtual.livro,
            capitulo: versiculoAtual.cap,
            versiculo: versiculoAtual.v,
            versao: (ctxAtual && ctxAtual.versao) || null,
            trecho: (versiculoAtual.texto || '').slice(0, 160),
            vlabel: versiculoAtual.vlabel,
            livroNome: versiculoAtual.livroNome,
            cor: atual.cor || null
        });
    }

    function fecharSheet() {
        if (salvarNotaTimer) { clearTimeout(salvarNotaTimer); salvarNotaTimer = null; }
        const ov = document.getElementById('bmOverlay');
        if (ov) ov.classList.remove('open');
    }

    // ---------- lista de marcas ----------
    function _listaAberta() {
        const l = document.getElementById('bmListaOverlay');
        return l && l.classList.contains('open');
    }

    function abrirLista() {
        _montarUI();
        filtroAtual = 'todas';
        document.querySelectorAll('.mfiltro').forEach(function (x) {
            x.classList.toggle('ativo', x.getAttribute('data-filtro') === 'todas');
        });
        _renderLista();
        document.getElementById('bmListaOverlay').classList.add('open');
    }

    function fecharLista() {
        const l = document.getElementById('bmListaOverlay');
        if (l) l.classList.remove('open');
    }

    function _renderLista() {
        const box = document.getElementById('bmLista');
        if (!box) return;
        const itens = Object.keys(marcas).map(function (ref) { return marcas[ref]; })
            .filter(function (m) {
                if (filtroAtual === 'destaques') return !!m.cor;
                if (filtroAtual === 'notas') return !!m.nota;
                return !!m.cor || !!m.nota;
            })
            .sort(function (a, b) { return (b._ts || 0) - (a._ts || 0); });

        box.innerHTML = '';
        if (!itens.length) {
            const vazio = document.createElement('div');
            vazio.className = 'marcas-vazio';
            vazio.textContent = filtroAtual === 'notas'
                ? 'Nenhuma nota ainda. Toque em um versículo e escolha "Nota".'
                : 'Nenhuma marca ainda. Toque em um versículo para marcar com cor ou escrever uma nota.';
            box.appendChild(vazio);
            return;
        }

        itens.forEach(function (m) {
            const item = document.createElement('div');
            item.className = 'marca-item';
            item.setAttribute('role', 'button');

            const dot = document.createElement('span');
            dot.className = 'marca-dot';
            dot.style.background = m.cor && CORES[m.cor] ? CORES[m.cor].dot : '#cdd9e5';

            const info = document.createElement('div');
            info.className = 'marca-info';

            const refEl = document.createElement('div');
            refEl.className = 'marca-ref';
            const nome = m.livroNome || m.livro || '';
            refEl.textContent = nome + ' ' + m.capitulo + ':' + (m.vlabel || m.versiculo);

            const txt = document.createElement('div');
            txt.className = m.nota ? 'marca-nota' : 'marca-txt';
            if (m.nota) {
                txt.textContent = m.nota;
            } else if (m.trecho) {
                txt.textContent = m.trecho;
            } else {
                txt.textContent = 'Destaque salvo';
            }

            info.appendChild(refEl);
            info.appendChild(txt);
            item.appendChild(dot);
            item.appendChild(info);
            item.addEventListener('click', function () { _irParaMarca(m); });
            box.appendChild(item);
        });
    }

    function _irParaMarca(m) {
        fecharLista();
        const ref = _ref(m.livro, m.capitulo, m.versiculo);
        function ir() {
            const el = areaAtual && areaAtual.querySelector('[data-ref="' + ref + '"]');
            if (el) {
                el.classList.add('selected');
                try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* sem suporte */ }
                setTimeout(function () { el.classList.remove('selected'); }, 1800);
                _abrirParaVerso(el);
            }
        }
        if (typeof Biblia !== 'undefined' && Biblia.irPara) {
            Promise.resolve(Biblia.irPara(m.livro, m.capitulo)).then(function () {
                setTimeout(ir, 250);
            }).catch(function () { ir(); });
        } else {
            ir();
        }
    }

    // ---------- util ----------
    function _toast(msg, tipo) {
        if (typeof UI !== 'undefined' && UI.toast) { UI.toast(msg, { tipo: tipo || 'sucesso' }); }
        else { console.log(msg); }
    }

    // ---------- init ----------
    function init() {
        if (pronto) return;
        pronto = true;
        _lerLocal();
        _montarUI();
    }

    return {
        init: init,
        sincronizar: sincronizar,
        aplicarCapitulo: aplicarCapitulo,
        abrirLista: abrirLista,
        fecharLista: fecharLista,
        CORES: CORES
    };
})();
