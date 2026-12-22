// A rede do jogo: o único arquivo que conhece o Firebase. Mesma forma de testes/rede-local.js.
// Dados em mercado/<senha>/salas/<código>. Usa o SDK "compat" carregado no HTML.
(function (raiz) {
  'use strict';

  const AGORA = { '.sv': 'timestamp' };   // o Firebase troca pela hora do servidor
  const MS_24H = 24 * 60 * 60 * 1000;

  function negado(e) { return /permission/i.test(String((e && (e.code || e.message)) || e)); }

  async function criar(config) {
    const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
    const db = app.database();
    let desvio = 0;
    db.ref('.info/serverTimeOffset').on('value', function (s) { desvio = s.val() || 0; });
    const base = function (senha, codigo) { return 'mercado/' + senha + '/salas/' + codigo; };
    function hora() { return Date.now() + desvio; }

    async function verificarSenha(senha) {
      try { await db.ref(base(senha, '0000') + '/criadaEm').once('value'); return true; } catch (e) { if (negado(e)) return false; throw e; }
    }

    return {
      AGORA: AGORA,
      hora: hora,
      verificarSenha: verificarSenha,
      lerNomes: async function (senha) {
        try { return (await db.ref('nomes/' + senha).once('value')).val(); } catch (e) { if (negado(e)) return null; throw e; }
      },
      // Código de 4 números livre (ou de sala com mais de 24 h). As regras recusam sobrescrever sala nova.
      criarSala: async function (senha, dados) {
        for (let i = 0; i < 25; i++) {
          const codigo = String(1000 + Math.floor(Math.random() * 9000));
          try {
            await db.ref(base(senha, codigo)).set(Object.assign({}, dados, { criadaEm: AGORA }));
            return codigo;
          } catch (e) { if (!negado(e)) throw e; }
        }
        throw new Error('Não foi possível criar a sala. Tente de novo.');
      },
      lerSala: async function (senha, codigo) {
        const s = (await db.ref(base(senha, codigo)).once('value')).val();
        return s && s.criadaEm && s.criadaEm >= hora() - MS_24H ? s : null;
      },
      aoConexao: function (f) { db.ref('.info/connected').on('value', function (s) { f(s.val() === true); }); },
      sala: function (senha, codigo) {
        const ref = db.ref(base(senha, codigo));
        const filho = function (c) { return c ? ref.child(c) : ref; };
        return {
          ler: async function (c) { return (await filho(c).once('value')).val(); },
          ouvir: function (c, fn) {
            const r = filho(c);
            const cb = function (s) { fn(s.val()); };
            r.on('value', cb);
            return function () { r.off('value', cb); };
          },
          ouvirPedidos: function (fn) {
            const r = ref.child('pedidos').orderByKey();
            const cb = function (s) { fn(s.key, s.val()); };
            r.on('child_added', cb);
            return function () { r.off('child_added', cb); };
          },
          gravar: function (mapa) { return ref.update(mapa); },
          pedir: function (pedido) {
            const r = ref.child('pedidos').push();
            r.set(Object.assign({}, pedido, { em: AGORA })).catch(function (e) { console.warn('pedido não enviado', e); });
            return r.key;
          },
          aoCair: function (mapa) { return ref.onDisconnect().update(mapa); },
          cancelarAoCair: function () { return ref.onDisconnect().cancel(); }
        };
      },
      fechar: function () { db.goOffline(); }
    };
  }

  const Rede = { criar: criar, AGORA: AGORA };
  raiz.Rede = Rede;
  if (typeof module !== 'undefined' && module.exports) module.exports = Rede;
})(typeof window !== 'undefined' ? window : globalThis);
