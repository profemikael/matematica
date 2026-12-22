// O banco: roda no navegador do professor. Lê os pedidos dos alunos, aplica as regras um de cada vez e
// grava só o que mudou, junto com a remoção do pedido e a resposta ao aluno (uma única gravação).
// Banco.abrir({ sala, hora, aba, aoMudar(estado, presenca), aoPerderVez(), aoConexao, esperaTroca, relogio }) → Promise<banco>
(function (raiz) {
  'use strict';

  const Regras = raiz.Regras || require('./regras.js');
  const CHAVES = ['config', 'alunos', 'rodada', 'carteiras', 'anuncios', 'vendas', 'resultados', 'seq'];
  const MS_BATIDA = 5000;
  const MS_FORA = 15000;
  const MS_TOLERANCIA = 1500;     // cliques do último segundo ainda chegando

  function soEstado(bruto) {
    const e = {};
    CHAVES.forEach(function (k) { if (bruto && bruto[k] !== undefined) e[k] = bruto[k]; });
    return Regras.normalizar(e);
  }

  // Relógio que o navegador não atrasa em janela escondida: um Web Worker criado na hora.
  function criarRelogio(fn) {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return null;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},500)'], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = fn;
      return w;
    } catch (e) {
      const id = setInterval(fn, 500);
      return { terminate: function () { clearInterval(id); } };
    }
  }

  async function abrir(op) {
    const sala = op.sala, hora = op.hora;
    const fila = [];
    const paradas = [];
    let estado, presenca = {}, ocupado = false, parado = false, ultimaBatida = 0, relogio = null;

    function avisar() { if (op.aoMudar && !parado) op.aoMudar(estado, presenca); }
    function conectados() {
      return new Set(Object.keys(presenca).filter(function (id) { return presenca[id] && presenca[id].conectado; }));
    }

    // Tudo que muda o estado passa por esta fila, na ordem em que chegou.
    function enfileirar(trabalho) {
      return new Promise(function (resolve) { fila.push({ trabalho: trabalho, resolve: resolve }); processar(); });
    }
    // Junta numa gravação só tudo o que já está na fila: com a internet lenta, uma gravação por pedido
    // faria a fila crescer sem parar. Cada trabalho vê o estado deixado pelo anterior, na ordem de chegada.
    async function processar() {
      if (ocupado) return;
      ocupado = true;
      while (fila.length && !parado) {
        const lote = fila.splice(0, fila.length);
        let novo = estado;
        const extra = {}, resultados = [];
        lote.forEach(function (item) {
          try {
            const r = item.trabalho(novo);
            novo = r.estado;
            Object.assign(extra, r.extra || {});
            resultados.push(r.erro || null);
          } catch (e) {
            console.warn('banco: falhou', e);
            resultados.push(String(e && e.message || e));
          }
        });
        try {
          const mapa = Object.assign(Regras.diferencas(estado, novo), extra);
          if (Object.keys(mapa).length) await sala.gravar(mapa);
          estado = novo;
          avisar();
        } catch (e) {
          console.warn('banco: não gravou', e);
          const erro = String(e && e.message || e);
          resultados.forEach(function (_, i) { resultados[i] = erro; });
        }
        lote.forEach(function (item, i) { item.resolve(resultados[i]); });
      }
      ocupado = false;
    }

    function aoPedido(id, p) {
      enfileirar(function (e) {
        const extra = { ['pedidos/' + id]: null };
        if (!p || typeof p.aluno !== 'string') return { estado: e, extra: extra };
        const r = Regras.aplicar(e, p, { conectados: conectados() });
        extra['respostas/' + p.aluno] = { pedido: id, erro: r.erro || '' };
        return { estado: r.estado, extra: extra };
      });
    }

    // Quem entrou na sala vira aluno da partida (ou só atualiza o nome).
    function aoPresenca(v) {
      presenca = v || {};
      Object.keys(presenca).forEach(function (id) {
        const p = presenca[id];
        if (!p || typeof p.nome !== 'string') return;
        const a = estado.alunos[id];
        if (!a || a.nome !== p.nome) enfileirar(function (e) { return { estado: Regras.registrar(e, id, p.nome) }; });
      });
      avisar();
    }

    // Ficou fora (página fechada, internet caiu): a rodada pausa no momento da última batida.
    function retomar(batida) {
      return enfileirar(function (e) {
        if (e.rodada.fase !== 'jogando' || !batida) return { estado: e };
        if (batida >= e.rodada.fimEm) return { estado: Regras.encerrar(e) };
        return { estado: Regras.pausar(e, batida) };
      });
    }

    function bater() {
      const agora = hora();
      ultimaBatida = agora;
      sala.gravar({ 'banco/batida': agora, 'banco/conectado': true }).catch(function () { /* sem internet: tenta na próxima */ });
    }

    // Chamado a cada 500 ms pelo relógio (ou pelos testes).
    function tique() {
      if (parado) return;
      const agora = hora();
      if (agora - ultimaBatida >= MS_BATIDA) bater();
      const r = estado.rodada;
      if (r.fase === 'jogando' && agora >= r.fimEm + MS_TOLERANCIA) {
        enfileirar(function (e) { return { estado: e.rodada.fase === 'jogando' && hora() >= e.rodada.fimEm + MS_TOLERANCIA ? Regras.encerrar(e) : e }; });
      }
    }

    // ---- abrir ----
    const bancoAntes = (await sala.ler('banco')) || {};
    const aba = op.aba;
    await sala.gravar({ 'banco/aba': aba, 'banco/conectado': true, 'banco/batida': hora() });
    await sala.aoCair({ 'banco/conectado': false });
    await new Promise(function (r) { setTimeout(r, op.esperaTroca === undefined ? 1500 : op.esperaTroca); });
    const bruto = (await sala.ler('')) || {};
    estado = soEstado(bruto);
    presenca = bruto.presenca || {};
    ultimaBatida = hora();
    await retomar(bancoAntes.batida);

    paradas.push(sala.ouvir('banco/aba', function (v) {
      if (v && v !== aba && !parado) { parar(); if (op.aoPerderVez) op.aoPerderVez(); }
    }));
    paradas.push(sala.ouvir('presenca', aoPresenca));
    paradas.push(sala.ouvirPedidos(aoPedido));
    if (op.aoConexao) {
      let foraDesde = null;
      op.aoConexao(function (ligado) {
        if (parado) return;
        if (!ligado) { if (foraDesde === null) foraDesde = ultimaBatida; return; }
        sala.aoCair({ 'banco/conectado': false });
        const batida = foraDesde;
        foraDesde = null;
        if (batida !== null && hora() - batida > MS_FORA) retomar(batida);
        bater();
      });
    }
    if (op.relogio !== false) relogio = criarRelogio(tique);
    avisar();

    function parar() {
      parado = true;
      paradas.forEach(function (p) { p(); });
      if (relogio) relogio.terminate();
    }

    const acao = function (fn) { return enfileirar(function (e) { return { estado: fn(e) }; }); };
    return {
      estado: function () { return estado; },
      presenca: function () { return presenca; },
      parado: function () { return parado; },
      // r = rodada de Noticias.montar + { lados }. Devolve o motivo se não deu para começar, ou null.
      iniciar: function (r) {
        return enfileirar(function (e) { return Regras.iniciarRodada(e, r, conectados(), hora()); });
      },
      pausar: function () { return acao(function (e) { return Regras.pausar(e, hora()); }); },
      continuar: function () { return acao(function (e) { return Regras.continuar(e, hora()); }); },
      maisTempo: function () { return acao(function (e) { return Regras.maisTempo(e, 60000); }); },
      encerrar: function () { return acao(Regras.encerrar); },
      desfazer: function (idV) { return acao(function (e) { return Regras.desfazer(e, idV); }); },
      mostrar: function (qual, explicacao) {
        return acao(function (e) {
          if (e.rodada.fase !== 'fim') return e;
          const n = JSON.parse(JSON.stringify(e));
          n.rodada.mostrar = qual;
          if (qual === 'explicacao') n.rodada.explicacao = String(explicacao || '');
          return n;
        });
      },
      fechamento: function () {
        return acao(function (e) {
          if (e.rodada.fase !== 'fim') return e;
          const n = JSON.parse(JSON.stringify(e));
          n.rodada.fase = 'fechamento';
          return n;
        });
      },
      tique: tique,
      fechar: function () {
        if (parado) return;
        parar();
        sala.gravar({ 'banco/conectado': false }).catch(function () {});
      }
    };
  }

  const Banco = { abrir: abrir, MS_TOLERANCIA: MS_TOLERANCIA, MS_FORA: MS_FORA };
  raiz.Banco = Banco;
  if (typeof module !== 'undefined' && module.exports) module.exports = Banco;
})(typeof window !== 'undefined' ? window : globalThis);
