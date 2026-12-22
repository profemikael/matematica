// Projetor: só lê a sala e mostra para a turma. Nunca grava nada.
(function () {
  'use strict';

  const { $, el } = Comum;
  const esc = Dinheiro.escrever;
  const TELAS = ['tela-abrindo', 'tela-espera', 'tela-noticia', 'tela-rodada', 'tela-fim', 'tela-fechamento'];
  let conexao = null, estado = null, presenca = {}, codigo = null;
  let graficoFeito = '';

  async function iniciar() {
    const m = /[?&]sala=(\d{4})/.exec(location.search);
    if (!m) { $('abrindo-texto').textContent = 'Abra o projetor pelo painel do professor.'; return; }
    codigo = m[1];
    try { conexao = await Comum.rede(); } catch (e) { $('abrindo-texto').textContent = e.message; return; }
    const senha = await Comum.entrarComSenha(conexao);
    const sala = conexao.sala(senha, codigo);
    sala.ouvir('', function (s) {
      if (!s) { $('abrindo-texto').textContent = 'Sala não encontrada.'; return; }
      estado = Regras.normalizar(s);
      presenca = s.presenca || {};
      desenhar();
    });
    setInterval(tique, 250);
  }

  function mostrar(id) { TELAS.forEach(function (t) { $(t).hidden = t !== id; }); }
  function nome(id) { return (estado.alunos[id] && estado.alunos[id].nome) || (presenca[id] && presenca[id].nome) || '?'; }
  function produto(qtd) { return Comum.produto(estado.config.produto, qtd); }

  function telaAtual() {
    const r = estado.rodada;
    if (r.n === 0) return 'tela-espera';
    if (r.fase === 'fechamento') return 'tela-fechamento';
    if (r.fase === 'fim') return 'tela-fim';
    if (r.fase === 'jogando' && conexao.hora() < r.comecaEm) return 'tela-noticia';
    return 'tela-rodada';
  }

  function tique() {
    if (!estado) return;
    const tela = telaAtual();
    if ($(tela).hidden) desenhar();
    const r = estado.rodada;
    if (tela === 'tela-noticia') $('noticia-contagem').textContent = 'Começa em ' + Math.ceil((r.comecaEm - conexao.hora()) / 1000) + '…';
    if (tela === 'tela-rodada') Comum.relogio($('rodada-relogio'), r, conexao.hora());
  }

  function desenhar() {
    if (!estado) return;
    const tela = telaAtual();
    mostrar(tela);
    if (tela === 'tela-espera') desenharEspera();
    if (tela === 'tela-noticia') desenharNoticia();
    if (tela === 'tela-rodada') desenharRodada();
    if (tela === 'tela-fim') desenharFim();
    if (tela === 'tela-fechamento') desenharFechamento();
  }

  function desenharEspera() {
    $('espera-codigo').textContent = codigo;
    const p = Noticias.produto(estado.config.produto);
    $('espera-produto').textContent = 'Hoje na feira: ' + p.icone + ' ' + p.nome;
    const ul = $('espera-nomes');
    ul.textContent = '';
    Object.keys(presenca).filter(function (id) { return presenca[id] && presenca[id].conectado; })
      .map(function (id) { return presenca[id].nome; }).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); })
      .forEach(function (n) { ul.appendChild(el('li', null, n)); });
  }

  function desenharNoticia() {
    const r = estado.rodada;
    $('noticia-icone').textContent = r.icone;
    $('noticia-titulo').textContent = r.titulo;
    $('noticia-texto').textContent = r.texto;
    const ul = $('noticia-mudou');
    ul.textContent = '';
    const linha = function (t) { ul.appendChild(el('li', null, t)); };
    linha('Dinheiro de cada comprador: ' + (r.dinheiroAntes !== null && r.dinheiroAntes !== r.dinheiro ? esc(r.dinheiroAntes) + ' → ' : '') + esc(r.dinheiro));
    linha('Produto de cada vendedor: ' + (r.estoqueAntes !== null && r.estoqueAntes !== r.estoque ? r.estoqueAntes + ' → ' : '') + produto(r.estoque));
    if (r.exportacao) linha('Lá fora pagam US$ ' + esc(r.exportacao.dolar).replace('R$ ', '') + ' × ' + esc(r.exportacao.cotacao) + ' = ' + esc(r.exportacao.preco) + ' por ' + Noticias.produto(estado.config.produto).um);
  }

  function desenharRodada() {
    const r = estado.rodada;
    const p = Noticias.produto(estado.config.produto);
    $('rodada-titulo').textContent = 'Rodada ' + r.n + ' · preço médio de ' + p.um;
    const media = Pontos.precoMedio(estado.vendas);
    $('rodada-preco').textContent = esc(media);
    const antes = estado.resultados[r.n - 1] ? estado.resultados[r.n - 1].precoMedio : null;
    $('rodada-seta').textContent = media !== null && antes !== null && antes !== undefined
      ? (media > antes ? '▲ subiu' : media < antes ? '▼ caiu' : '= igual') + ' (rodada ' + (r.n - 1) + ': ' + esc(antes) + ')' : '';
    let resto = 0, exportados = 0;
    Object.keys(estado.carteiras).forEach(function (id) { if (estado.carteiras[id].lado === 'vendedor') resto += estado.carteiras[id].produto; });
    Object.keys(estado.anuncios).forEach(function (k) { resto += estado.anuncios[k].qtd; });
    Object.keys(estado.vendas).forEach(function (k) { if (estado.vendas[k].tipo === 'exportacao') exportados += estado.vendas[k].qtd; });
    $('rodada-restante').textContent = 'Ainda com os vendedores: ' + produto(resto);
    $('rodada-exporta').textContent = r.exportacao ? 'Exportados: ' + exportados + ' · lá fora pagam ' + esc(r.exportacao.preco) : '';
    $('rodada-pausa').hidden = r.fase !== 'pausada';
    const chave = JSON.stringify(estado.vendas) + r.fimEm;
    if (chave !== graficoFeito) {
      graficoFeito = chave;
      $('rodada-grafico').innerHTML = Grafico.vendas(estado.vendas, r, { nome: nome });
      const ol = $('rodada-ultimas');
      ol.textContent = '';
      Object.keys(estado.vendas).sort().reverse().filter(function (k) { return estado.vendas[k].tipo === 'interna' && !estado.vendas[k].desfeita; }).slice(0, 5).forEach(function (k) {
        const v = estado.vendas[k];
        const li = el('li', null, nome(v.vendedor) + ' vendeu ' + produto(v.qtd) + ' por ');
        li.appendChild(el('span', 'valor-junto', esc(v.valor)));
        ol.appendChild(li);
      });
    }
  }

  function pts(n) { return n + (n === 1 ? ' pt' : ' pts'); }

  function lista(ol, itens, texto) {
    ol.textContent = '';
    itens.forEach(function (x) {
      const li = el('li');
      li.appendChild(el('span', 'lugar', x.lugar + 'º'));
      li.appendChild(el('span', 'quem', nome(x.id)));
      li.appendChild(el('span', 'quanto', texto(x)));
      ol.appendChild(li);
    });
    if (!itens.length) ol.appendChild(el('li', 'vazio', 'Ninguém pontuou.'));
  }

  function desenharFim() {
    const r = estado.rodada, res = estado.resultados[r.n];
    if (!res) return;
    $('fim-titulo').textContent = 'Rodada ' + r.n + ' terminou';
    $('fim-preco').textContent = 'Preço médio: ' + esc(res.precoMedio) + (res.exportados ? ' · exportados: ' + res.exportados : '');
    const top = function (l) { return l.filter(function (x) { return x.lugar && x.lugar <= 5; }).slice(0, 5); };
    lista($('fim-vendedores'), top(res.vendedores), function (x) { return esc(x.dinheiro) + ' · ' + pts(x.pontos); });
    lista($('fim-compradores'), top(res.compradores), function (x) { return produto(x.produto) + ' · ' + pts(x.pontos); });
    $('fim-ranking').hidden = r.mostrar !== 'ranking';
    $('fim-geral').hidden = r.mostrar !== 'geral';
    if (r.mostrar === 'geral') lista($('fim-geral-lista'), Pontos.geral(estado.resultados).slice(0, 10), function (x) { return pts(x.pontos); });
    const expl = r.mostrar === 'explicacao' && r.explicacao;
    $('fim-explicacao').hidden = !expl;
    $('fim-explicacao').textContent = expl ? r.explicacao : '';
  }

  function desenharFechamento() {
    $('fechamento-grafico').innerHTML = Grafico.rodadas(estado.resultados);
    const tb = $('fechamento-linhas');
    tb.textContent = '';
    Object.keys(estado.resultados).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
      const r = estado.resultados[n];
      const tr = el('tr');
      [String(n), r.icone + ' ' + r.titulo, esc(r.dinheiroTotal), produto(r.produtoTotal), esc(r.precoMedio)].forEach(function (t) { tr.appendChild(el('td', null, t)); });
      tb.appendChild(tr);
    });
    lista($('fechamento-geral'), Pontos.geral(estado.resultados).slice(0, 10), function (x) { return pts(x.pontos); });
  }

  iniciar();
})();
