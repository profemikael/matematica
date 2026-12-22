// Regras do mercado, sem tela nem internet: (estado, pedido) → estado novo ou recusa com motivo.
// Nenhuma função altera o estado recebido. Dinheiro em centavos; quantidades inteiras.
(function (raiz) {
  'use strict';

  const Pontos = raiz.Pontos || require('./pontos.js');
  const MS_NOTICIA = 10000;
  const MAX_ANUNCIOS = 3;
  const copiar = function (o) { return JSON.parse(JSON.stringify(o)); };
  const inteiro = function (n, min) { return Number.isInteger(n) && n >= min; };

  function novoEstado(config) {
    return { config: copiar(config), alunos: {}, rodada: { n: 0, fase: 'espera' }, carteiras: {}, anuncios: {}, vendas: {}, resultados: {}, seq: 0 };
  }

  // Põe na lista de alunos (sem lado ainda). O mesmo id só atualiza o nome.
  function registrar(estado, id, nome) {
    const e = copiar(estado);
    e.alunos[id] = { nome: nome, lado: e.alunos[id] ? e.alunos[id].lado : 'fora' };
    return e;
  }

  // O Firebase apaga objetos vazios e null: repõe o que as regras esperam encontrar.
  function normalizar(bruto) {
    const e = copiar(bruto || {});
    ['alunos', 'carteiras', 'anuncios', 'vendas', 'resultados'].forEach(function (k) { if (!e[k] || typeof e[k] !== 'object') e[k] = {}; });
    if (!e.rodada) e.rodada = { n: 0, fase: 'espera' };
    if (e.rodada.n > 0) {
      ['dinheiroAntes', 'estoqueAntes', 'exportacao'].forEach(function (k) { if (e.rodada[k] === undefined) e.rodada[k] = null; });
    }
    // O Firebase devolve { 1: …, 2: … } como array [null, …, …]: volta a ser objeto, sem os buracos.
    ['alunos', 'carteiras', 'anuncios', 'vendas', 'resultados'].forEach(function (k) {
      if (!Array.isArray(e[k])) return;
      const o = {};
      e[k].forEach(function (v, i) { if (v !== null && v !== undefined) o[i] = v; });
      e[k] = o;
    });
    Object.keys(e.anuncios).forEach(function (k) { if (!e.anuncios[k].propostas) e.anuncios[k].propostas = {}; });
    Object.keys(e.resultados).forEach(function (n) {
      const r = e.resultados[n];
      ['vendedores', 'compradores'].forEach(function (k) {
        r[k] = Array.isArray(r[k]) ? r[k] : Object.values(r[k] || {});
        r[k].forEach(function (x) { if (x.lugar === undefined) x.lugar = null; });
      });
      if (r.precoMedio === undefined) r.precoMedio = null;
    });
    if (!e.seq) e.seq = 0;
    return e;
  }

  function novoId(e, letra) {
    e.seq += 1;
    return letra + ('0000' + e.seq).slice(-5);
  }

  // r = { icone, titulo, texto, dinheiro, estoque, exportacao, minutos, lados: { id: lado } }
  function iniciarRodada(estado, r, conectados, agora) {
    const e = copiar(estado);
    Object.keys(r.lados || {}).forEach(function (id) { if (e.alunos[id]) e.alunos[id].lado = r.lados[id]; });
    const jogam = Object.keys(e.alunos).filter(function (id) { return conectados.has(id) && (e.alunos[id].lado === 'comprador' || e.alunos[id].lado === 'vendedor'); });
    if (!jogam.some(function (id) { return e.alunos[id].lado === 'comprador'; })) return { estado: estado, erro: 'Falta pelo menos um comprador conectado.' };
    if (!jogam.some(function (id) { return e.alunos[id].lado === 'vendedor'; })) return { estado: estado, erro: 'Falta pelo menos um vendedor conectado.' };
    const anterior = e.rodada.n > 0 ? e.rodada : null;
    const duracao = Math.round(r.minutos * 60000);
    e.rodada = {
      n: e.rodada.n + 1, fase: 'jogando', icone: r.icone || '', titulo: r.titulo || '', texto: r.texto || '',
      dinheiro: r.dinheiro, estoque: r.estoque,
      dinheiroAntes: anterior ? anterior.dinheiro : null, estoqueAntes: anterior ? anterior.estoque : null,
      exportacao: r.exportacao ? copiar(r.exportacao) : null,
      comecaEm: agora + MS_NOTICIA, fimEm: agora + MS_NOTICIA + duracao, duracao: duracao
    };
    e.carteiras = {};
    jogam.forEach(function (id) {
      const vende = e.alunos[id].lado === 'vendedor';
      e.carteiras[id] = { lado: e.alunos[id].lado, dinheiro: vende ? 0 : r.dinheiro, produto: vende ? r.estoque : 0 };
    });
    e.anuncios = {};
    e.vendas = {};
    return { estado: e, erro: null };
  }

  function propostasEmOrdem(anuncio) {
    const ps = (anuncio && anuncio.propostas) || {};
    return Object.keys(ps).map(function (id) { return { id: id, valor: ps[id].valor, em: ps[id].em }; })
      .sort(function (a, b) { return b.valor - a.valor || a.em - b.em; });
  }

  // Depois de uma compra: propostas que o comprador já não consegue pagar somem.
  function limparPropostas(e, comprador) {
    const saldo = e.carteiras[comprador].dinheiro;
    Object.keys(e.anuncios).forEach(function (k) {
      const p = e.anuncios[k].propostas[comprador];
      if (p && p.valor > saldo) delete e.anuncios[k].propostas[comprador];
    });
  }

  const ACOES = {
    anunciar: function (e, p, c) {
      if (c.lado !== 'vendedor') return 'Só vendedor anuncia.';
      if (!inteiro(p.qtd, 1)) return 'Escolha a quantidade.';
      if (!inteiro(p.preco, 1)) return 'Escolha o preço.';
      if (p.qtd > c.produto) return 'Você não tem tudo isso no estoque.';
      const meus = Object.keys(e.anuncios).filter(function (k) { return e.anuncios[k].vendedor === p.aluno; });
      if (meus.length >= MAX_ANUNCIOS) return 'Você já tem ' + MAX_ANUNCIOS + ' anúncios. Cancele um antes.';
      c.produto -= p.qtd;
      e.anuncios[novoId(e, 'a')] = { vendedor: p.aluno, qtd: p.qtd, preco: p.preco, em: p.em, propostas: {} };
    },
    mudarPreco: function (e, p, c, a) {
      if (!a || a.vendedor !== p.aluno) return 'Esse anúncio já foi encerrado.';
      if (!inteiro(p.preco, 1)) return 'Escolha o preço.';
      if (Object.keys(a.propostas).length) return 'Já tem proposta: cancele o anúncio e faça outro.';
      a.preco = p.preco;
    },
    cancelar: function (e, p, c, a) {
      if (!a || a.vendedor !== p.aluno) return 'Esse anúncio já foi encerrado.';
      c.produto += a.qtd;
      delete e.anuncios[p.anuncio];
    },
    propor: function (e, p, c, a, ctx) {
      if (c.lado !== 'comprador') return 'Só comprador faz proposta.';
      if (!a) return 'Esse anúncio já foi encerrado.';
      if (!ctx.conectados.has(a.vendedor)) return 'Esse vendedor saiu. Espere ele voltar.';
      if (p.precoVisto !== a.preco) return 'O preço mudou. Confira e tente de novo.';
      if (!inteiro(p.valor, 1)) return 'A oferta precisa ser de pelo menos R$ 0,01.';   // abaixo do preço vale: é contraoferta
      if (p.valor > c.dinheiro) return 'Você não tem todo esse dinheiro.';
      const minha = a.propostas[p.aluno];
      if (minha && p.valor <= minha.valor) return 'Sua proposta já é essa. Para mudar, ofereça mais.';
      a.propostas[p.aluno] = { valor: p.valor, em: p.em };
    },
    retirar: function (e, p, c, a) {
      if (!a || !a.propostas[p.aluno]) return 'Essa proposta já não existe.';
      delete a.propostas[p.aluno];
    },
    aceitar: function (e, p, c, a) {
      if (!a || a.vendedor !== p.aluno) return 'Esse anúncio já foi encerrado.';
      const prop = a.propostas[p.comprador];
      if (!prop) return 'Essa proposta foi retirada.';
      const comprador = e.carteiras[p.comprador];
      if (!comprador || comprador.dinheiro < prop.valor) return 'Esse comprador não tem mais esse dinheiro.';
      const maior = propostasEmOrdem(a)[0].valor;
      comprador.dinheiro -= prop.valor;
      comprador.produto += a.qtd;
      c.dinheiro += prop.valor;
      e.vendas[novoId(e, 'v')] = { tipo: 'interna', anuncio: p.anuncio, vendedor: p.aluno, comprador: p.comprador, qtd: a.qtd, valor: prop.valor, maior: maior, em: p.em, desfeita: false };
      delete e.anuncios[p.anuncio];
      limparPropostas(e, p.comprador);
    },
    exportar: function (e, p, c) {
      const ex = e.rodada.exportacao;
      if (!ex) return 'Nesta rodada não tem exportação.';
      if (c.lado !== 'vendedor') return 'Só vendedor exporta.';
      if (!inteiro(p.qtd, 1)) return 'Escolha a quantidade.';
      if (p.qtd > c.produto) return 'Você não tem tudo isso fora dos anúncios.';
      c.produto -= p.qtd;
      c.dinheiro += p.qtd * ex.preco;
      e.vendas[novoId(e, 'v')] = { tipo: 'exportacao', vendedor: p.aluno, qtd: p.qtd, valor: p.qtd * ex.preco, em: p.em, desfeita: false };
    }
  };

  // ctx = { conectados: Set }. Devolve { estado, erro }; com erro, o estado é o mesmo objeto recebido.
  function aplicar(estado, pedido, ctx) {
    const r = estado.rodada;
    const recusa = function (msg) { return { estado: estado, erro: msg }; };
    if (!pedido || !ACOES[pedido.tipo]) return recusa('Pedido desconhecido.');
    if (pedido.rodada !== r.n) return recusa('Essa rodada já acabou.');
    if (r.fase === 'pausada') return recusa('O jogo está pausado.');
    if (r.fase !== 'jogando') return recusa('A rodada não está aberta.');
    if (!(pedido.em >= r.comecaEm)) return recusa('A rodada ainda não começou.');
    if (pedido.em > r.fimEm) return recusa('O tempo acabou.');
    if (!estado.carteiras[pedido.aluno]) return recusa('Você não está jogando nesta rodada.');
    const e = copiar(estado);
    const erro = ACOES[pedido.tipo](e, pedido, e.carteiras[pedido.aluno], e.anuncios[pedido.anuncio], ctx || { conectados: new Set() });
    return erro ? recusa(erro) : { estado: e, erro: null };
  }

  function pausar(estado, agora) {
    if (estado.rodada.fase !== 'jogando') return estado;
    const e = copiar(estado);
    e.rodada.fase = 'pausada';
    e.rodada.restante = Math.max(0, Math.min(e.rodada.duracao, e.rodada.fimEm - agora));
    return e;
  }

  function continuar(estado, agora) {
    if (estado.rodada.fase !== 'pausada') return estado;
    const e = copiar(estado);
    e.rodada.fase = 'jogando';
    e.rodada.comecaEm = Math.min(e.rodada.comecaEm, agora);
    e.rodada.fimEm = agora + e.rodada.restante;
    delete e.rodada.restante;
    return e;
  }

  function maisTempo(estado, ms) {
    const e = copiar(estado);
    if (e.rodada.fase === 'jogando') e.rodada.fimEm += ms;
    else if (e.rodada.fase === 'pausada') e.rodada.restante += ms;
    else return estado;
    e.rodada.duracao += ms;
    return e;
  }

  function encerrar(estado) {
    if (estado.rodada.fase !== 'jogando' && estado.rodada.fase !== 'pausada') return estado;
    const e = copiar(estado);
    Object.keys(e.anuncios).forEach(function (k) {
      const a = e.anuncios[k];
      if (e.carteiras[a.vendedor]) e.carteiras[a.vendedor].produto += a.qtd;
    });
    e.anuncios = {};
    e.rodada.fase = 'fim';
    e.rodada.mostrar = 'ranking';
    delete e.rodada.restante;
    e.resultados[e.rodada.n] = Pontos.resultado(e);
    return e;
  }

  function desfazer(estado, idV) {
    const v = estado.vendas[idV];
    if (!v || v.tipo !== 'interna' || v.desfeita || ['jogando', 'pausada', 'fim'].indexOf(estado.rodada.fase) < 0) return estado;
    const e = copiar(estado);
    const ven = e.carteiras[v.vendedor], com = e.carteiras[v.comprador];
    if (!ven || !com || ven.dinheiro < v.valor || com.produto < v.qtd) return estado;
    ven.dinheiro -= v.valor; ven.produto += v.qtd;
    com.dinheiro += v.valor; com.produto -= v.qtd;
    e.vendas[idV].desfeita = true;
    if (e.rodada.fase === 'fim') e.resultados[e.rodada.n] = Pontos.resultado(e);
    return e;
  }

  // Mapa { 'a/b/c': valor | null } que leva "antes" a "depois" num update() do Firebase.
  function diferencas(antes, depois) {
    const mapa = {};
    const ehObjeto = function (x) { return x !== null && typeof x === 'object' && !Array.isArray(x); };
    (function comparar(a, d, caminho) {
      if (ehObjeto(a) && ehObjeto(d)) {
        const chaves = new Set(Object.keys(a).concat(Object.keys(d)));
        chaves.forEach(function (k) { comparar(a[k], d[k], caminho ? caminho + '/' + k : k); });
        return;
      }
      if (JSON.stringify(a) === JSON.stringify(d)) return;
      mapa[caminho] = d === undefined ? null : copiar(d);
    })(antes, depois, '');
    return mapa;
  }

  const Regras = { novoEstado, registrar, normalizar, iniciarRodada, aplicar, pausar, continuar, maisTempo, encerrar, desfazer, propostasEmOrdem, diferencas, MS_NOTICIA, MAX_ANUNCIOS };
  raiz.Regras = Regras;
  if (typeof module !== 'undefined' && module.exports) module.exports = Regras;
})(typeof window !== 'undefined' ? window : globalThis);
