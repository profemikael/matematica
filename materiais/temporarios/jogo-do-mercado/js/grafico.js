// Gráficos do projetor em SVG (texto). Uma série só: pontos de giz amarelo no quadro-negro.
// Grafico.vendas(vendas, { comecaEm, fimEm }, { nome(id) }) — cada venda: tempo × preço por unidade.
// Grafico.rodadas(resultados) — preço médio de cada rodada, lado a lado.
(function (raiz) {
  'use strict';

  const Dinheiro = raiz.Dinheiro || require('./dinheiro.js');
  const esc = Dinheiro.escrever;
  const L = 1000, A = 430, ESQ = 96, DIR = 20, TOPO = 24, BASE = 380;
  const xml = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const f = function (n) { return String(Math.round(n * 10) / 10); };

  // Topo "redondo" para o eixo (em centavos) e os passos das linhas de grade.
  function escala(max) {
    if (!(max > 0)) max = 100;
    const bruto = max / 4, p = Math.pow(10, Math.floor(Math.log10(bruto)));
    const passo = [1, 2, 2.5, 5, 10].map(function (k) { return k * p; }).find(function (k) { return k >= bruto; }) || 10 * p;
    const n = Math.ceil(max / passo);
    const passos = [];
    for (let i = 0; i <= n; i++) passos.push(i * passo);
    return { topo: n * passo, passos: passos };
  }
  function grade(e, Y) {
    return e.passos.map(function (v) {
      return '<line class="grade" x1="' + ESQ + '" x2="' + (L - DIR) + '" y1="' + f(Y(v)) + '" y2="' + f(Y(v)) + '"/>' +
        '<text class="eixo" x="' + (ESQ - 10) + '" y="' + f(Y(v) + 6) + '" text-anchor="end">' + xml(esc(v)) + '</text>';
    }).join('');
  }
  function svg(titulo, dentro) {
    return '<svg viewBox="0 0 ' + L + ' ' + A + '" role="img" aria-label="' + xml(titulo) + '" xmlns="http://www.w3.org/2000/svg">' + dentro + '</svg>';
  }

  function vendas(lista, rodada, opcoes) {
    const nome = (opcoes && opcoes.nome) || function (id) { return id; };
    const vs = Object.keys(lista || {}).sort().map(function (k) { return lista[k]; })
      .filter(function (v) { return v && v.tipo === 'interna' && !v.desfeita && v.qtd > 0; });
    if (!vs.length) return svg('Vendas da rodada', '<text class="vazio" x="' + L / 2 + '" y="' + A / 2 + '" text-anchor="middle">Nenhuma venda ainda</text>');
    const unidades = vs.map(function (v) { return v.valor / v.qtd; });
    const ordenadas = unidades.slice().sort(function (a, b) { return a - b; });
    // O que passa de 3× a mediana fica fora da escala (vai para o topo com ▲) e não achata os outros pontos.
    const mediana = ordenadas[Math.floor((ordenadas.length - 1) / 2)];
    const normais = ordenadas.filter(function (u) { return u <= mediana * 3; });
    let valor = 0, qtd = 0;
    vs.forEach(function (v) { valor += v.valor; qtd += v.qtd; });
    const media = valor / qtd;
    const e = escala(normais[normais.length - 1] * 1.2);
    const Y = function (v) { return BASE - Math.min(v, e.topo) / e.topo * (BASE - TOPO); };
    const ini = rodada.comecaEm, dur = Math.max(1, rodada.fimEm - rodada.comecaEm);
    const X = function (t) { return ESQ + Math.max(0, Math.min(1, (t - ini) / dur)) * (L - ESQ - DIR); };
    let s = grade(e, Y);
    if (media <= e.topo) {
      s += '<line class="media" x1="' + ESQ + '" x2="' + (L - DIR) + '" y1="' + f(Y(media)) + '" y2="' + f(Y(media)) + '"/>' +
        '<text class="media-rotulo" x="' + (L - DIR) + '" y="' + f(Y(media) - 10) + '" text-anchor="end">média ' + xml(esc(media)) + '</text>';
    } else {
      // A média foi puxada para fora da escala por vendas absurdas: só o rótulo, no topo.
      s += '<text class="media-rotulo" x="' + (L - DIR) + '" y="' + f(TOPO - 10) + '" text-anchor="end">▲ média ' + xml(esc(media)) + '</text>';
    }
    vs.forEach(function (v, i) {
      const u = unidades[i], cx = X(v.em), cy = Y(u);
      const dica = nome(v.vendedor) + ' → ' + nome(v.comprador) + ': ' + v.qtd + ' por ' + esc(v.valor) + ' (' + esc(u) + ' cada)';
      s += '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="9" class="ponto"><title>' + xml(dica) + '</title></circle>';
      if (u > e.topo) s += '<text class="acima" x="' + f(cx) + '" y="' + f(cy - 14) + '" text-anchor="middle">▲ ' + xml(esc(u)) + '</text>';
    });
    s += '<text class="eixo" x="' + ESQ + '" y="' + (A - 12) + '">início</text><text class="eixo" x="' + (L - DIR) + '" y="' + (A - 12) + '" text-anchor="end">fim</text>' +
      '<text class="eixo" x="' + ((ESQ + L - DIR) / 2) + '" y="' + (A - 12) + '" text-anchor="middle">cada ponto é uma venda: preço de cada unidade</text>';
    return svg('Preço de cada venda ao longo da rodada', s);
  }

  function rodadas(resultados) {
    const ns = Object.keys(resultados || {}).map(Number).sort(function (a, b) { return a - b; });
    if (!ns.length) return svg('Preço médio por rodada', '<text class="vazio" x="' + L / 2 + '" y="' + A / 2 + '" text-anchor="middle">Nenhuma rodada jogada</text>');
    const max = Math.max.apply(null, [0].concat(ns.map(function (n) { return resultados[n].precoMedio || 0; })));
    const e = escala(max * 1.15);
    const Y = function (v) { return BASE - v / e.topo * (BASE - TOPO); };
    const passo = (L - ESQ - DIR) / ns.length, larg = Math.min(110, passo * 0.55);
    let s = grade(e, Y);
    ns.forEach(function (n, i) {
      const r = resultados[n], cx = ESQ + passo * i + passo / 2;
      if (r.precoMedio !== null && r.precoMedio !== undefined) {
        const y = Y(r.precoMedio), h = BASE - y;
        s += '<rect class="barra" x="' + f(cx - larg / 2) + '" y="' + f(y) + '" width="' + f(larg) + '" height="' + f(Math.max(0, h)) + '" rx="4"><title>' + xml('Rodada ' + n + ': ' + esc(r.precoMedio)) + '</title></rect>' +
          '<text class="valor" x="' + f(cx) + '" y="' + f(y - 10) + '" text-anchor="middle">' + xml(esc(r.precoMedio)) + '</text>';
      } else {
        s += '<text class="valor" x="' + f(cx) + '" y="' + f(BASE - 10) + '" text-anchor="middle">—</text>';
      }
      s += '<text class="eixo" x="' + f(cx) + '" y="' + (BASE + 28) + '" text-anchor="middle">' + xml((r.icone ? r.icone + ' ' : '') + 'Rodada ' + n) + '</text>';
    });
    return svg('Preço médio de cada rodada', s);
  }

  const Grafico = { vendas: vendas, rodadas: rodadas };
  raiz.Grafico = Grafico;
  if (typeof module !== 'undefined' && module.exports) module.exports = Grafico;
})(typeof window !== 'undefined' ? window : globalThis);
