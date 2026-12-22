// Painel do professor: cria a partida, monta o roteiro e a próxima rodada, cuida dos grupos e é o "banco".
(function () {
  'use strict';

  const { $, ler, gravar, el } = Comum;
  const esc = Dinheiro.escrever;

  let conexao = null, senha = null, codigo = null, sala = null, banco = null;
  let estado = null, presenca = {};
  let roteiro = [];          // rodadas planejadas: roteiro[i] é a rodada i + 1
  let grupos = {};           // id → 'comprador' | 'vendedor' | 'fora' (vale para a próxima rodada)
  let proximaDesenhada = null;
  let ligado = true;

  // ---------- guardado no navegador ----------
  const chaveRoteiro = function () { return 'mer-roteiro-' + codigo; };
  const chaveGrupos = function () { return 'mer-grupos-' + codigo; };
  function salvarRoteiro() { gravar(chaveRoteiro(), roteiro); }
  function salvarGrupos() { gravar(chaveGrupos(), grupos); }
  function config() { return estado.config; }

  function mostrar(id) {
    ['tela-abrindo', 'tela-criar', 'painel'].forEach(function (t) { $(t).hidden = t !== id; });
  }

  // ================= Início =================
  async function iniciar() {
    try {
      conexao = await Comum.rede();
    } catch (e) { $('abrindo-texto').textContent = e.message; return; }
    senha = await Comum.entrarComSenha(conexao);
    preencherCriar();
    const salvo = ler('mer-controle');
    if (salvo && salvo.senha === senha) {
      const s = await conexao.lerSala(senha, salvo.codigo).catch(function () { return null; });
      if (s) {
        $('caixa-continuar').hidden = false;
        $('btn-continuar-sala').textContent = 'Continuar a sala ' + salvo.codigo;
        $('btn-continuar-sala').onclick = function () { abrirPainel(salvo.codigo); };
      }
    }
    mostrar('tela-criar');
  }

  function preencherCriar() {
    const sel = $('criar-produto');
    Object.keys(Noticias.PRODUTOS).forEach(function (k) {
      const p = Noticias.PRODUTOS[k];
      const o = el('option', null, p.icone + ' ' + p.nome + ' (' + p.um + ')');
      o.value = k;
      sel.appendChild(o);
    });
    Comum.campoDinheiro($('criar-dinheiro'), 1000, 100);
    Comum.campoQtd($('criar-estoque'), 1, 999);
    Comum.campoQtd($('criar-minutos'), 1, 60);
    $('form-criar').addEventListener('submit', criarPartida);
  }

  async function criarPartida(ev) {
    ev.preventDefault();
    const dinheiro = Dinheiro.ler($('criar-dinheiro').value);
    const estoque = Number($('criar-estoque').value), minutos = Number($('criar-minutos').value);
    if (!dinheiro) return void ($('criar-erro').textContent = 'Escreva o dinheiro de cada comprador, como 100,00.');
    if (!Number.isInteger(estoque) || estoque < 1) return void ($('criar-erro').textContent = 'O produto de cada vendedor precisa ser um número inteiro.');
    if (!Number.isInteger(minutos) || minutos < 1 || minutos > 60) return void ($('criar-erro').textContent = 'O tempo vai de 1 a 60 minutos.');
    $('btn-criar').disabled = true;
    $('criar-erro').textContent = 'Criando…';
    const cfg = { produto: $('criar-produto').value, dolar: $('criar-dolar').checked, base: { dinheiro: dinheiro, estoque: estoque, minutos: minutos } };
    try {
      const novo = await conexao.criarSala(senha, { config: cfg, rodada: { n: 0, fase: 'espera' }, seq: 0 });
      gravar('mer-roteiro-' + novo, [Noticias.montar('normal', cfg, null)]);
      abrirPainel(novo);
    } catch (e) {
      $('criar-erro').textContent = 'Não deu para criar: ' + e.message;
      $('btn-criar').disabled = false;
    }
  }

  // ================= Painel =================
  async function abrirPainel(cod) {
    codigo = cod;
    gravar('mer-controle', { senha: senha, codigo: codigo });
    mostrar('tela-abrindo');
    $('abrindo-texto').textContent = 'Abrindo a sala ' + codigo + '…';
    sala = conexao.sala(senha, codigo);
    banco = await Banco.abrir({
      sala: sala, hora: conexao.hora, aba: 'aba' + Math.random().toString(36).slice(2),
      aoMudar: function (e, p) { estado = e; presenca = p; desenhar(); },
      aoPerderVez: function () {
        alerta('Este painel foi aberto em outra aba ou computador. Use aquele.');
        document.querySelectorAll('#painel button, #painel input, #painel select, #painel textarea').forEach(function (b) { b.disabled = true; });
      },
      aoConexao: conexao.aoConexao
    });
    estado = banco.estado();
    presenca = banco.presenca();
    roteiro = ler(chaveRoteiro()) || [Noticias.montar('normal', config(), null)];
    grupos = ler(chaveGrupos()) || {};
    conexao.aoConexao(function (v) { ligado = v; alerta(v ? '' : 'Sem internet. As vendas continuam quando a conexão voltar.'); });
    const p = Noticias.produto(config().produto);
    $('sala-codigo').textContent = codigo;
    $('sala-produto').textContent = p.icone + ' ' + p.nome;
    ligarBotoes();
    mostrar('painel');
    desenhar();
    setInterval(function () { if (estado) Comum.relogio($('agora-relogio'), estado.rodada, conexao.hora()); }, 250);
  }

  function alerta(texto) { $('alerta').textContent = texto; $('alerta').hidden = !texto; }

  function ligarBotoes() {
    $('btn-pausar').onclick = function () { banco.pausar(); };
    $('btn-continuar').onclick = function () { banco.continuar(); };
    $('btn-mais').onclick = function () { banco.maisTempo(); };
    $('btn-encerrar').onclick = function () { if (confirm('Encerrar a rodada agora?')) banco.encerrar(); };
    $('btn-ranking').onclick = function () { banco.mostrar('ranking'); };
    $('btn-geral').onclick = function () { banco.mostrar('geral'); };
    $('btn-explicacao').onclick = function () { banco.mostrar('explicacao', explicacao()); };
    $('btn-fechamento').onclick = function () { banco.fechamento(); };
    $('btn-iniciar').onclick = iniciarRodada;
    $('btn-nova-rodada').onclick = function () {
      const ult = roteiro[roteiro.length - 1] || null;
      roteiro.push(Noticias.montar('normal', config(), ult));
      salvarRoteiro();
      desenhar();
    };
    $('btn-salvar-roteiro').onclick = function () {
      const nome = (prompt('Nome do roteiro (para usar em outras turmas):') || '').trim();
      if (!nome) return;
      const salvos = ler('mer-roteiros') || {};
      salvos[nome] = roteiro;
      gravar('mer-roteiros', salvos);
      desenharRoteirosSalvos();
    };
    $('roteiros-salvos').onchange = function () {
      const salvos = ler('mer-roteiros') || {};
      const r = salvos[this.value];
      this.value = '';
      if (!r || !confirm('Trocar as próximas rodadas por este roteiro?')) return;
      roteiro = roteiro.slice(0, estado.rodada.n).concat(JSON.parse(JSON.stringify(r)));
      salvarRoteiro();
      proximaDesenhada = null;
      desenhar();
    };
    $('btn-sortear').onclick = function () {
      const ids = Object.keys(estado.alunos).filter(function (id) { return conectado(id); });
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
      ids.forEach(function (id, i) { grupos[id] = i < Math.ceil(ids.length / 2) ? 'comprador' : 'vendedor'; });
      salvarGrupos();
      desenhar();
    };
    $('btn-inverter').onclick = function () {
      Object.keys(grupos).forEach(function (id) {
        if (grupos[id] === 'comprador') grupos[id] = 'vendedor';
        else if (grupos[id] === 'vendedor') grupos[id] = 'comprador';
      });
      salvarGrupos();
      desenhar();
    };
    $('btn-projetor').onclick = function () {
      const extra = Comum.sufixoLocal();
      window.open('projetor.html?sala=' + codigo + (extra ? '&' + extra : ''), 'projetor-mercado');
    };
    $('turma').addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-lado]');
      if (!b) return;
      grupos[b.closest('.aluno').dataset.id] = b.dataset.lado;
      salvarGrupos();
      desenhar();
    });
    $('vendas').addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-desfazer]');
      if (b && confirm('Desfazer esta venda? O dinheiro e o produto voltam para os dois.')) banco.desfazer(b.dataset.desfazer);
    });
    $('roteiro').addEventListener('click', function (ev) {
      const b = ev.target.closest('button[data-acao]');
      if (!b) return;
      const i = Number(b.dataset.i);
      if (b.dataset.acao === 'tirar') roteiro.splice(i, 1);
      if (b.dataset.acao === 'subir' && i > estado.rodada.n) { const t = roteiro[i - 1]; roteiro[i - 1] = roteiro[i]; roteiro[i] = t; }
      if (b.dataset.acao === 'descer' && i < roteiro.length - 1) { const t = roteiro[i + 1]; roteiro[i + 1] = roteiro[i]; roteiro[i] = t; }
      salvarRoteiro();
      proximaDesenhada = null;
      desenhar();
    });
  }

  function conectado(id) { return !!(presenca[id] && presenca[id].conectado); }

  // ================= Desenho =================
  function desenhar() {
    if (!estado || $('painel').hidden && !$('tela-abrindo').hidden) return;
    desenharAgora();
    desenharVendas();
    desenharTurma();
    desenharRoteiro();
    desenharProxima();
    desenharCalculos();
  }

  function esperadoDaRodada() {
    const cs = estado.carteiras, r = estado.rodada;
    const conta = function (lado) { return Object.keys(cs).filter(function (id) { return cs[id].lado === lado; }).length; };
    return Noticias.precoEsperado({ dinheiro: r.dinheiro, estoque: r.estoque, exportacao: r.exportacao, compradores: conta('comprador'), vendedores: conta('vendedor') });
  }

  function desenharAgora() {
    const r = estado.rodada;
    const titulos = {
      espera: 'Esperando a turma',
      jogando: 'Rodada ' + r.n + ': ' + (r.titulo || ''),
      pausada: 'Rodada ' + r.n + ' (pausada)',
      fim: 'Rodada ' + r.n + ' terminou',
      fechamento: 'Fechamento da partida'
    };
    $('agora-titulo').textContent = titulos[r.fase] || '';
    const rodando = r.fase === 'jogando' || r.fase === 'pausada';
    $('botoes-rodada').hidden = !rodando;
    $('btn-pausar').hidden = r.fase !== 'jogando';
    $('btn-continuar').hidden = r.fase !== 'pausada';
    $('botoes-fim').hidden = r.fase !== 'fim' && r.fase !== 'fechamento';
    ['ranking', 'geral', 'explicacao'].forEach(function (q) {
      const b = $('btn-' + q);
      b.classList.toggle('ativo', r.fase === 'fim' && r.mostrar === q);
    });
    const vendas = Object.keys(estado.vendas).map(function (k) { return estado.vendas[k]; });
    $('agora-vendas').textContent = String(vendas.filter(function (v) { return v.tipo === 'interna' && !v.desfeita; }).length);
    $('agora-preco').textContent = Pontos.precoMedio(estado.vendas) === null ? '—' : esc(Pontos.precoMedio(estado.vendas)) + ' cada';
    let resto = 0;
    Object.keys(estado.carteiras).forEach(function (id) { if (estado.carteiras[id].lado === 'vendedor') resto += estado.carteiras[id].produto; });
    Object.keys(estado.anuncios).forEach(function (k) { resto += estado.anuncios[k].qtd; });
    $('agora-restante').textContent = r.n ? String(resto) : '—';
    const esperado = esperadoDaRodada();
    const suspeitas = Object.keys(estado.vendas).filter(function (k) { return Pontos.suspeita(estado, k, esperado); }).length;
    $('agora-suspeitas').textContent = String(suspeitas);
    $('agora-suspeitas').parentNode.classList.toggle('ruim', suspeitas > 0);
  }

  function nome(id) { return (estado.alunos[id] && estado.alunos[id].nome) || id; }

  function desenharVendas() {
    const lista = $('vendas');
    lista.textContent = '';
    const esperado = esperadoDaRodada();
    const chaves = Object.keys(estado.vendas).sort().reverse();
    if (!chaves.length) { lista.appendChild(el('li', 'vazio', estado.rodada.n ? 'Nenhuma venda ainda.' : 'As vendas aparecem aqui.')); return; }
    chaves.forEach(function (k) {
      const v = estado.vendas[k];
      const motivo = Pontos.suspeita(estado, k, esperado);
      const li = el('li', 'venda' + (motivo ? ' suspeita' : '') + (v.desfeita ? ' desfeita' : '') + (v.tipo === 'exportacao' ? ' exportacao' : ''));
      const quem = v.tipo === 'exportacao' ? nome(v.vendedor) + ' exportou' : nome(v.vendedor) + ' → ' + nome(v.comprador);
      li.appendChild(el('span', 'quem', quem));
      li.appendChild(el('span', 'oque', Comum.produto(config().produto, v.qtd) + ' por ' + esc(v.valor)));
      li.appendChild(el('span', 'cada', esc(v.valor / v.qtd) + ' cada'));
      if (motivo) li.appendChild(el('span', 'motivo', motivo));
      if (v.desfeita) li.appendChild(el('span', 'motivo', 'Desfeita'));
      if (v.tipo === 'interna' && !v.desfeita && ['jogando', 'pausada', 'fim'].indexOf(estado.rodada.fase) >= 0) {
        const b = el('button', 'botao mini', 'Desfazer');
        b.type = 'button';
        b.dataset.desfazer = k;
        li.appendChild(b);
      }
      lista.appendChild(li);
    });
  }

  function desenharTurma() {
    const ul = $('turma');
    ul.textContent = '';
    const ids = Object.keys(estado.alunos).sort(function (a, b) { return nome(a).localeCompare(nome(b), 'pt-BR'); });
    let sem = 0;
    ids.forEach(function (id) {
      if (!grupos[id]) sem++;
      const li = el('li', 'aluno' + (conectado(id) ? '' : ' fora-do-ar'));
      li.dataset.id = id;
      li.appendChild(el('span', 'ponto', ''));
      li.appendChild(el('span', 'nome', nome(id)));
      const lados = el('span', 'lados');
      [['comprador', 'Compra'], ['vendedor', 'Vende'], ['fora', 'Fora']].forEach(function (x) {
        const b = el('button', 'lado lado-' + x[0], x[1]);
        b.type = 'button';
        b.dataset.lado = x[0];
        b.setAttribute('aria-pressed', String(grupos[id] === x[0]));
        lados.appendChild(b);
      });
      li.appendChild(lados);
      ul.appendChild(li);
    });
    if (!ids.length) ul.appendChild(el('li', 'vazio', 'Os alunos aparecem aqui quando entrarem com o código ' + codigo + '.'));
    $('turma-aviso').hidden = !sem;
    $('turma-aviso').textContent = sem === 1 ? '1 aluno sem grupo: escolha Compra ou Vende.' : sem + ' alunos sem grupo: escolha Compra ou Vende.';
  }

  function desenharRoteiro() {
    const ol = $('roteiro');
    ol.textContent = '';
    const n = estado.rodada.n;
    roteiro.forEach(function (item, i) {
      const jogada = i < n, proxima = i === n && estado.rodada.fase !== 'fechamento';
      const li = el('li', jogada ? 'jogada' : proxima ? 'proxima' : '');
      li.appendChild(el('span', 'icone', item.icone));
      li.appendChild(el('span', 'titulo', (jogada ? '✔ ' : '') + item.titulo));
      if (!jogada && !proxima || (proxima && roteiro.length > i)) {
        if (!jogada) {
          [['subir', '↑', 'Subir'], ['descer', '↓', 'Descer'], ['tirar', '✕', 'Tirar']].forEach(function (x) {
            const b = el('button', 'botao mini', x[1]);
            b.type = 'button'; b.dataset.acao = x[0]; b.dataset.i = String(i); b.setAttribute('aria-label', x[2]);
            li.appendChild(b);
          });
        }
      }
      ol.appendChild(li);
    });
    desenharRoteirosSalvos();
  }

  function desenharRoteirosSalvos() {
    const sel = $('roteiros-salvos');
    const salvos = ler('mer-roteiros') || {};
    const nomes = Object.keys(salvos);
    if (sel.dataset.feito === nomes.join('|')) return;
    sel.dataset.feito = nomes.join('|');
    sel.textContent = '';
    const o = el('option', null, nomes.length ? 'Abrir roteiro salvo…' : 'Nenhum roteiro salvo');
    o.value = '';
    sel.appendChild(o);
    nomes.forEach(function (nm) { const x = el('option', null, nm); x.value = nm; sel.appendChild(x); });
  }

  // O formulário da próxima rodada só é refeito quando muda qual rodada é a próxima (para não apagar o que está sendo digitado).
  function desenharProxima() {
    const i = estado.rodada.n;
    const item = roteiro[i];
    const chave = i + ':' + (item ? item.chave : '-') + ':' + roteiro.length + ':' + estado.rodada.fase;
    if (proximaDesenhada === chave) return;
    proximaDesenhada = chave;
    const caixa = $('proxima');
    caixa.textContent = '';
    if (estado.rodada.fase === 'fechamento') { caixa.appendChild(el('p', 'nota', 'A partida terminou.')); return; }
    if (!item) { caixa.appendChild(el('p', 'nota', 'Não há próxima rodada no roteiro. Clique em + Nova rodada.')); return; }

    const sel = el('select');
    sel.id = 'proxima-noticia';
    Noticias.NOTICIAS.filter(function (n) { return !n.soDolar || config().dolar; }).forEach(function (n) {
      const o = el('option', null, n.icone + ' ' + n.titulo);
      o.value = n.chave;
      sel.appendChild(o);
    });
    sel.value = item.chave;
    caixa.appendChild(rotulo('Notícia', sel));
    sel.addEventListener('change', function () {
      const novo = Noticias.montar(sel.value, config(), roteiro[i - 1] || null);
      novo.minutos = item.minutos;
      roteiro[i] = novo;
      salvarRoteiro();
      proximaDesenhada = null;
      desenhar();
    });

    const titulo = campoTexto('input', item.titulo, function (v) { item.titulo = v; });
    caixa.appendChild(rotulo('Título', titulo));
    caixa.appendChild(rotulo('Texto que a turma lê', campoTexto('textarea', item.texto, function (v) { item.texto = v; })));
    caixa.appendChild(rotulo('Explicação (só aparece quando você mostrar)', campoTexto('textarea', item.explicacao, function (v) { item.explicacao = v; })));

    const linha = el('div', 'tres');
    const din = el('input'); din.id = 'proxima-dinheiro'; din.value = esc(item.dinheiro).replace('R$ ', '');
    const est = el('input'); est.id = 'proxima-estoque'; est.value = String(item.estoque);
    const min = el('input'); min.id = 'proxima-minutos'; min.value = String(item.minutos);
    linha.appendChild(rotulo('Dinheiro de cada comprador', din));
    linha.appendChild(rotulo('Produto de cada vendedor', est));
    linha.appendChild(rotulo('Minutos', min));
    caixa.appendChild(linha);
    Comum.campoDinheiro(din, 1000, 100);
    Comum.campoQtd(est, 1, 999);
    Comum.campoQtd(min, 1, 60);
    din.addEventListener('input', function () { const v = Dinheiro.ler(din.value); if (v) { item.dinheiro = v; mudou(); } });
    est.addEventListener('input', function () { const v = Number(est.value); if (Number.isInteger(v) && v >= 1) { item.estoque = v; mudou(); } });
    min.addEventListener('input', function () { const v = Number(min.value); if (Number.isInteger(v) && v >= 1 && v <= 60) { item.minutos = v; mudou(); } });

    if (config().dolar) {
      const ex = el('fieldset', 'exportacao');
      ex.appendChild(el('legend', null, 'Exportação em dólar'));
      const liga = el('input'); liga.type = 'checkbox'; liga.id = 'proxima-exporta'; liga.checked = !!item.exportacao;
      const rl = el('label', 'marcar'); rl.appendChild(liga); rl.appendChild(document.createTextNode(' Vender para fora nesta rodada'));
      ex.appendChild(rl);
      const usd = el('input'); usd.id = 'proxima-dolar'; usd.value = esc((item.exportacao || { dolar: 100 }).dolar).replace('R$ ', '');
      const cot = el('input'); cot.id = 'proxima-cotacao'; cot.value = esc((item.exportacao || { cotacao: 500 }).cotacao).replace('R$ ', '');
      const duas = el('div', 'duas');
      duas.appendChild(rotulo('Preço lá fora (US$ por unidade)', usd));
      duas.appendChild(rotulo('Cotação (R$ por US$ 1)', cot));
      ex.appendChild(duas);
      const conta = el('p', 'nota'); conta.id = 'proxima-conta';
      ex.appendChild(conta);
      caixa.appendChild(ex);
      Comum.campoDinheiro(usd, 50, 1);
      Comum.campoDinheiro(cot, 50, 1);
      const atualizar = function () {
        const d = Dinheiro.ler(usd.value), c = Dinheiro.ler(cot.value);
        item.exportacao = liga.checked && d && c ? { dolar: d, cotacao: c, preco: Math.round(d * c / 100) } : null;
        conta.textContent = item.exportacao ? 'US$ ' + esc(d).replace('R$ ', '') + ' × ' + esc(c) + ' = ' + esc(item.exportacao.preco) + ' por unidade' : '';
        mudou();
      };
      [liga, usd, cot].forEach(function (x) { x.addEventListener('input', atualizar); x.addEventListener('change', atualizar); });
      atualizar();
    }
  }

  function mudou() { salvarRoteiro(); desenharCalculos(); }

  function rotulo(texto, campo) {
    const l = el('label', 'campo');
    l.appendChild(el('span', null, texto));
    l.appendChild(campo);
    return l;
  }
  function campoTexto(tag, valor, aoMudar) {
    const c = el(tag);
    c.value = valor || '';
    if (tag === 'textarea') c.rows = 2;
    c.addEventListener('input', function () { aoMudar(c.value); salvarRoteiro(); });
    return c;
  }

  function contaGrupos() {
    const c = { compradores: 0, vendedores: 0 };
    Object.keys(estado.alunos).forEach(function (id) {
      if (!conectado(id)) return;
      if (grupos[id] === 'comprador') c.compradores++;
      if (grupos[id] === 'vendedor') c.vendedores++;
    });
    return c;
  }

  function desenharCalculos() {
    const item = roteiro[estado.rodada.n];
    const g = contaGrupos();
    $('proxima-grupos').textContent = g.compradores + (g.compradores === 1 ? ' comprador' : ' compradores') + ' e ' +
      g.vendedores + (g.vendedores === 1 ? ' vendedor' : ' vendedores') + ' conectados';
    const pode = !!item && (estado.rodada.fase === 'espera' || estado.rodada.fase === 'fim');
    $('btn-iniciar').disabled = !pode;
    $('btn-iniciar').textContent = estado.rodada.fase === 'jogando' || estado.rodada.fase === 'pausada' ? 'Iniciar quando esta rodada acabar' : 'Iniciar rodada ' + (estado.rodada.n + 1);
    if (!item) { $('proxima-esperado').textContent = '—'; $('proxima-aviso').hidden = true; return; }
    const proxima = Object.assign({}, item, g);
    $('proxima-esperado').textContent = Noticias.precoEsperado(proxima) === null ? '—' : esc(Noticias.precoEsperado(proxima)) + ' cada';
    let anterior = roteiro[estado.rodada.n - 1];
    if (anterior) {
      const cs = estado.carteiras;
      anterior = Object.assign({}, anterior, {
        compradores: Object.keys(cs).filter(function (id) { return cs[id].lado === 'comprador'; }).length,
        vendedores: Object.keys(cs).filter(function (id) { return cs[id].lado === 'vendedor'; }).length
      });
    }
    const m = Noticias.mudancas(anterior, proxima);
    $('proxima-aviso').hidden = m.length < 2;
    $('proxima-aviso').textContent = 'Esta rodada muda ' + m.slice(0, -1).join(', ') + ' e ' + m[m.length - 1] + ' ao mesmo tempo. Vai ser mais difícil ver a causa.';
  }

  async function iniciarRodada() {
    const item = roteiro[estado.rodada.n];
    if (!item) return;
    const lados = {};
    Object.keys(estado.alunos).forEach(function (id) { lados[id] = grupos[id] || 'fora'; });
    $('btn-iniciar').disabled = true;
    $('iniciar-erro').textContent = '';
    const erro = await banco.iniciar(Object.assign({}, item, { lados: lados }));
    if (erro) $('iniciar-erro').textContent = erro;
    proximaDesenhada = null;
    desenhar();
  }

  // Texto que vai para a turma: os preços médios reais + a explicação escrita no roteiro.
  function explicacao() {
    const n = estado.rodada.n;
    const atual = estado.resultados[n] ? estado.resultados[n].precoMedio : null;
    const antes = estado.resultados[n - 1] ? estado.resultados[n - 1].precoMedio : null;
    let t = '';
    if (atual !== null && antes !== null && antes !== undefined) t = 'Preço médio: ' + esc(antes) + ' → ' + esc(atual) + '. ';
    else if (atual !== null) t = 'Preço médio: ' + esc(atual) + '. ';
    const item = roteiro[n - 1];
    return (t + (item ? item.explicacao : '')).trim();
  }

  iniciar();
})();
