// Pontos, ranking, preço médio e o alerta de venda suspeita. Sem tela nem internet.
(function (raiz) {
  'use strict';

  const PONTOS = [5, 4, 3, 2, 1];

  // Lugares em "competição": empate fica no mesmo lugar e o seguinte é pulado (1, 1, 3).
  function colocar(lista, chave) {
    let lugar = 0;
    lista.forEach(function (x, i) {
      if (i === 0 || chave(x) !== chave(lista[i - 1])) lugar = i + 1;
      x.lugar = lugar;
      x.pontos = PONTOS[lugar - 1] || 0;
    });
  }

  // Vendedor: mais dinheiro (desempate: mais produto). Comprador: mais produto (desempate: mais dinheiro).
  // Quem não vendeu ou não comprou nada fica no fim, sem lugar e sem pontos.
  function classificar(carteiras) {
    function lado(qual, principal, segundo) {
      const todos = Object.keys(carteiras || {}).filter(function (id) { return carteiras[id].lado === qual; })
        .map(function (id) { return { id: id, lugar: null, pontos: 0, dinheiro: carteiras[id].dinheiro, produto: carteiras[id].produto }; });
      const jogou = todos.filter(function (x) { return x[principal] > 0; })
        .sort(function (a, b) { return b[principal] - a[principal] || b[segundo] - a[segundo] || (a.id < b.id ? -1 : 1); });
      colocar(jogou, function (x) { return x[principal] + '|' + x[segundo]; });
      return jogou.concat(todos.filter(function (x) { return !(x[principal] > 0); }));
    }
    return { vendedores: lado('vendedor', 'dinheiro', 'produto'), compradores: lado('comprador', 'produto', 'dinheiro') };
  }

  function geral(resultados) {
    const soma = {};
    Object.keys(resultados || {}).forEach(function (n) {
      const r = resultados[n];
      (r.vendedores || []).concat(r.compradores || []).forEach(function (x) { soma[x.id] = (soma[x.id] || 0) + (x.pontos || 0); });
    });
    const lista = Object.keys(soma).map(function (id) { return { id: id, pontos: soma[id] }; })
      .sort(function (a, b) { return b.pontos - a.pontos || (a.id < b.id ? -1 : 1); });
    let lugar = 0;
    lista.forEach(function (x, i) { if (i === 0 || x.pontos !== lista[i - 1].pontos) lugar = i + 1; x.lugar = lugar; });
    return lista;
  }

  function valeu(v) { return v && v.tipo === 'interna' && !v.desfeita; }

  // Centavos por unidade (pode ter fração) das vendas internas que valeram; null sem vendas.
  function precoMedio(vendas) {
    let valor = 0, qtd = 0;
    Object.keys(vendas || {}).forEach(function (k) { const v = vendas[k]; if (valeu(v)) { valor += v.valor; qtd += v.qtd; } });
    return qtd ? valor / qtd : null;
  }

  function resultado(estado) {
    const r = estado.rodada, cs = estado.carteiras;
    const conta = function (lado) { return Object.keys(cs).filter(function (id) { return cs[id].lado === lado; }).length; };
    const c = classificar(cs);
    let exportados = 0;
    Object.keys(estado.vendas).forEach(function (k) { const v = estado.vendas[k]; if (v.tipo === 'exportacao') exportados += v.qtd; });
    return {
      icone: r.icone || '', titulo: r.titulo || '', dinheiroTotal: r.dinheiro * conta('comprador'), produtoTotal: r.estoque * conta('vendedor'),
      precoMedio: precoMedio(estado.vendas), exportados: exportados, vendedores: c.vendedores, compradores: c.compradores
    };
  }

  // Motivo do alerta (só para o professor), ou null. esperado = preço esperado da rodada (centavos/unidade) ou null.
  function suspeita(estado, idV, esperado) {
    const v = estado.vendas[idV];
    if (!valeu(v)) return null;
    const anteriores = Object.keys(estado.vendas).filter(function (k) { return k < idV && valeu(estado.vendas[k]); }).sort();
    let ref = esperado;
    if (anteriores.length >= 5) {
      const ultimas = {};
      anteriores.slice(-10).forEach(function (k) { ultimas[k] = estado.vendas[k]; });
      ref = precoMedio(ultimas);
    }
    const unidade = v.valor / v.qtd;
    if (ref) {
      if (unidade < ref / 2) return 'Muito barato';
      if (unidade > ref * 2) return 'Muito caro';
    }
    if (v.valor < v.maior) return 'Não era a maior proposta';
    return null;
  }

  const Pontos = { classificar, geral, precoMedio, resultado, suspeita, PONTOS };
  raiz.Pontos = Pontos;
  if (typeof module !== 'undefined' && module.exports) module.exports = Pontos;
})(typeof window !== 'undefined' ? window : globalThis);
