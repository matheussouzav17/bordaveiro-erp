require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { criarToken, autenticar, apenasAdmin, apenasEquipa, apenasCliente } = require('./auth');
const {
  validarConvidado, validarPedidoPortal, contaProvisoriaAtiva, podeCancelar, hojeEmLisboa, dataEntregaAprovada,
  montarOrcamento, pagamentoOficializacao, PRAZOS_ORCAMENTO, CONDICOES_PAGAMENTO, ESTADO_ORCAMENTO_ENVIADO,
  ESTADO_AGUARDA_PAGAMENTO, ESTADO_RASCUNHO, filtroEstadosInternos
} = require('./regras-portal');
const { rotaAvaliacoes } = require('./avaliacoes-google');
const { dominiosDoSite, ehDominioDoSite } = require('./dominios');

const app = express();
// Atrás de um proxy (Render, Railway, nginx...) defina TRUST_PROXY=1 no .env, para o limite de
// tentativas de login contar por visitante e não todos juntos como o IP do proxy
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Só os ficheiros do site são públicos (nunca o código do servidor, package.json, node_modules...)
const FICHEIROS_PUBLICOS = new Set([
  '/', '/index.html', '/script.js', '/style.css', '/sw.js', '/manifest.json',
  '/logo.png', '/logo-192.png', '/logo-512.png', '/fundo.jpg',
  '/portal.html', '/portal.js', '/chat.js', '/excel.js', '/calculos.js', '/etiqueta.js', '/regras-portal.js',
  '/ficha.js', '/digitalizar.js', '/site.html'
]);
// Em bordaveiro.pt a raiz abre o site; no endereço do Render (e em localhost) continua o painel da equipa
const DOMINIOS_SITE = dominiosDoSite(process.env.SITE_DOMINIOS);
app.get('/', (req, res, next) => (ehDominioDoSite(req.hostname, DOMINIOS_SITE) ? res.sendFile(path.join(__dirname, 'site.html')) : next()));
// Painel da equipa num endereço próprio, para também se abrir em bordaveiro.pt/painel
app.get('/painel', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
// Endereço curto do portal para os clientes
app.get('/portal', (req, res) => res.sendFile(path.join(__dirname, 'portal.html')));
// Site institucional (história, trabalhos, avaliações do Google); os botões de orçamento abrem /portal
app.get('/site', (req, res) => res.sendFile(path.join(__dirname, 'site.html')));
// Fotos dos trabalhos mostradas no site (só esta pasta fica pública)
app.use('/fotos-site', express.static(path.join(__dirname, 'fotos-site')));
// Avaliações do Google para o site (chave e Place ID no .env; ver avaliacoes-google.js)
app.get('/api/avaliacoes-google', rotaAvaliacoes({ chave: process.env.GOOGLE_PLACES_KEY, lugar: process.env.GOOGLE_PLACE_ID }));
app.use((req, res, next) => (FICHEIROS_PUBLICOS.has(req.path) ? express.static(__dirname)(req, res, next) : next()));

// Ligação ao Supabase (credenciais no ficheiro .env)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// Multer guarda temporariamente os ficheiros em memória; só aceita PNG e DST até 15 MB
// Equipa: PNG e DST em campos separados. Portal: um único campo com imagens, PDF e matrizes de bordado
const EXTENSOES = { imagem: /\.png$/i, dst: /\.dst$/i, ficheiro: /\.(png|jpe?g|pdf|dst|emb|pes|jef|xxx)$/i, pdf: /\.pdf$/i };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, ficheiro, cb) => {
    if (EXTENSOES[ficheiro.fieldname]?.test(ficheiro.originalname)) return cb(null, true);
    cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', ficheiro.fieldname));
  }
});
const MAX_FICHEIROS = 6; // por tipo (PNG e DST), por pedido
const camposFicheiros = upload.fields([{ name: 'dst', maxCount: MAX_FICHEIROS }, { name: 'imagem', maxCount: MAX_FICHEIROS }]);

// Envia um ficheiro para o Storage e devolve o link público.
// O nome é limpo porque espaços e acentos fazem o upload falhar.
async function enviarFicheiro(ficheiro, bucket, prefixo, indice = 0) {
  if (!ficheiro) return null;
  const nomeSeguro = ficheiro.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const nomeUnico = `${prefixo}_${Date.now()}_${indice}_${nomeSeguro}`;

  const { error } = await supabase.storage
    .from(bucket)
    .upload(nomeUnico, ficheiro.buffer, { contentType: ficheiro.mimetype, upsert: false });
  if (error) throw error;

  return supabase.storage.from(bucket).getPublicUrl(nomeUnico).data.publicUrl;
}

function enviarFicheiros(ficheiros = [], bucket, prefixo) {
  return Promise.all(ficheiros.map((f, i) => enviarFicheiro(f, bucket, prefixo, i)));
}

// arquivo_imagem / arquivo_dst guardam uma lista JSON de links;
// pedidos antigos têm um único link em texto simples
function lerUrls(valor) {
  if (!valor) return [];
  if (Array.isArray(valor)) return valor;
  if (valor.startsWith('[')) {
    try { return JSON.parse(valor); } catch { return []; }
  }
  return [valor];
}

// Na base de dados fica sempre o link "public" do Storage; a API entrega links assinados
// temporários, para que os buckets possam ser privados
const VALIDADE_LINKS = 12 * 60 * 60; // segundos
const linksAssinados = new Map(); // "bucket/caminho" -> { url, expira }

// Apaga do Storage os ficheiros que deixaram de pertencer a um pedido
async function apagarFicheiros(urls) {
  const porBucket = {};
  for (const url of urls) {
    const local = localDoFicheiro(url);
    if (local) (porBucket[local.bucket] ??= []).push(local.caminho);
  }
  for (const [bucket, caminhos] of Object.entries(porBucket)) {
    const { error } = await supabase.storage.from(bucket).remove(caminhos);
    if (error) console.error('Erro ao apagar ficheiros:', error.message);
    caminhos.forEach(c => linksAssinados.delete(`${bucket}/${c}`));
  }
}

function localDoFicheiro(url) {
  const m = /\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/.exec(url || '');
  return m ? { bucket: m[1], caminho: decodeURIComponent(m[2]) } : null;
}

// Converte um link assinado (vindo do browser na edição) de volta ao link guardado
function paraUrlGuardado(url) {
  const local = localDoFicheiro(url);
  return local ? supabase.storage.from(local.bucket).getPublicUrl(local.caminho).data.publicUrl : url;
}

async function assinarFicheiros(pedidos) {
  const porBucket = {};
  for (const p of pedidos) {
    for (const campo of ['arquivo_imagem', 'arquivo_dst', 'arquivo_pdf']) {
      for (const url of lerUrls(p[campo])) {
        const local = localDoFicheiro(url);
        if (local) (porBucket[local.bucket] ??= new Set()).add(local.caminho);
      }
    }
  }

  // A lista de pedidos é pedida a cada minuto por cada painel aberto: os links já assinados
  // são reaproveitados enquanto lhes restar pelo menos metade da validade
  const agora = Date.now();
  const assinados = {};
  for (const [bucket, caminhos] of Object.entries(porBucket)) {
    const porAssinar = [];
    for (const caminho of caminhos) {
      const chave = `${bucket}/${caminho}`;
      const guardado = linksAssinados.get(chave);
      if (guardado && guardado.expira - agora > VALIDADE_LINKS * 500) assinados[chave] = guardado.url;
      else porAssinar.push(caminho);
    }
    if (!porAssinar.length) continue;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(porAssinar, VALIDADE_LINKS);
    if (error) { console.error('Erro ao assinar ficheiros:', error.message); continue; }
    data.forEach(d => {
      if (!d.signedUrl) return;
      assinados[`${bucket}/${d.path}`] = d.signedUrl;
      linksAssinados.set(`${bucket}/${d.path}`, { url: d.signedUrl, expira: agora + VALIDADE_LINKS * 1000 });
    });
  }

  for (const p of pedidos) {
    for (const campo of ['arquivo_imagem', 'arquivo_dst', 'arquivo_pdf']) {
      const urls = lerUrls(p[campo]).map(url => {
        const local = localDoFicheiro(url);
        return (local && assinados[`${local.bucket}/${local.caminho}`]) || url;
      });
      p[campo] = urls.length ? JSON.stringify(urls) : null;
    }
  }
  return pedidos;
}

function guardarUrls(urls) {
  const lista = urls.filter(Boolean).slice(0, MAX_FICHEIROS);
  return lista.length ? JSON.stringify(lista) : null;
}

// Linhas de produtos (JSON enviado pelo formulário); undefined mantém o valor atual na edição
function lerItens(texto) {
  if (texto === undefined) return undefined;
  try {
    const itens = JSON.parse(texto);
    return Array.isArray(itens) && itens.length ? itens : null;
  } catch {
    return null;
  }
}

// Campos do pedido partilhados entre criação e edição
function camposPedido(dados) {
  const itens = lerItens(dados.itens);
  return {
    ...(itens !== undefined && { itens }),
    descricao: dados.descricao,
    ...(dados.subtitulo !== undefined && { subtitulo: String(dados.subtitulo).trim().slice(0, 120) || null }),
    origem_artigo: dados.origem_artigo,
    codigos_linhas: dados.codigos_linhas,
    valor: dados.valor || 0,
    data_producao: dados.data_producao || null,
    data_entrega: dados.data_entrega || null,
    tipo_pagamento: dados.tipo_pagamento,
    metodo_pagamento: dados.metodo_pagamento,
    valor_pago: dados.valor_pago || null,
    tipo_artigo: dados.tipo_artigo || null,
    quantidade_artigo: dados.quantidade_artigo || null,
    tamanhos_artigo: dados.tamanhos_artigo || null,
    marca_artigo: dados.marca_artigo || null,
    detalhe_bebe: dados.detalhe_bebe || null
  };
}

// ==========================================
// 1. AUTENTICAÇÃO E LOGIN
// ==========================================
// Trava tentativas repetidas de adivinhar palavras-passe
const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { erro: 'Demasiadas tentativas. Aguarde 15 minutos e tente novamente.' }
});

const ehHash = senha => /^\$2[aby]\$/.test(senha || '');

// Procura a conta pelo email sem distinguir maiúsculas de minúsculas (a palavra-passe continua a distinguir).
// No ilike, % _ e \ são escapados para contarem como texto; o * não pode ser escapado, por isso
// um email com * é comparado de forma exata
function comEmail(consulta, email) {
  const limpo = String(email || '').trim();
  return limpo.includes('*')
    ? consulta.eq('email', limpo)
    : consulta.ilike('email', limpo.replace(/[\\%_]/g, '\\$&'));
}

// Devolve a conta com este email e palavra-passe (ou null).
// Pode haver contas antigas com o mesmo email em maiúsculas/minúsculas diferentes:
// tenta primeiro a que coincide exatamente e fica com a primeira cuja palavra-passe bate certo
async function contaComSenha(email, senha) {
  const { data: contas, error } = await comEmail(supabase.from('utilizadores').select('*'), email)
    .order('id');
  if (error) return { error };

  const exato = String(email).trim();
  contas.sort((a, b) => (b.email === exato) - (a.email === exato));

  for (const conta of contas) {
    const certa = ehHash(conta.senha)
      ? await bcrypt.compare(String(senha), conta.senha)
      : conta.senha === senha;
    if (certa) return { conta };
  }
  return { conta: null };
}

app.post('/auth/login', limiteLogin, async (req, res) => {
  const { email, senha } = req.body;
  if (!email || !senha) return res.status(400).json({ erro: 'Introduza o email e a palavra-passe.' });

  const { conta: data, error } = await contaComSenha(email, senha);

  if (error) {
    console.error('Erro Supabase no login:', error.code, error.message);
    return res.status(500).json({ erro: 'Erro ao consultar a base de dados.' });
  }

  // Contas antigas ainda têm a palavra-passe em texto: aceita-a uma vez e converte-a para hash
  if (!data) {
    return res.status(401).json({ erro: 'Email ou palavra-passe incorretos.' });
  }

  // Conta provisória (pedido de orçamento sem conta): só entra enquanto o pedido não estiver faturado nem cancelado
  if (data.provisoria) {
    const { data: pedidos, error: erroPedidos } = await pedidosDoCliente(data.cliente_id);
    if (erroPedidos) {
      console.error('Erro Supabase no login:', erroPedidos.code, erroPedidos.message);
      return res.status(500).json({ erro: 'Erro ao consultar a base de dados.' });
    }
    if (!contaProvisoriaAtiva(pedidos)) {
      return res.status(403).json({ erro: 'Esta encomenda foi concluída. Para novos pedidos contacte a Bordaveiro.' });
    }
  }

  if (!ehHash(data.senha)) {
    const { error: erroHash } = await supabase
      .from('utilizadores')
      .update({ senha: await bcrypt.hash(String(senha), 10) })
      .eq('id', data.id);
    if (erroHash) console.error('Não foi possível converter a palavra-passe para hash:', erroHash.message);
  }

  res.json({ token: criarToken(data), perfil: data.perfil, nome: data.nome });
});

// Alterar a palavra-passe no ecrã de login (sem sessão): pede o email e a palavra-passe atual
app.post('/auth/senha', limiteLogin, async (req, res) => {
  const { email, atual, nova } = req.body;
  if (!email || !atual || !nova) return res.status(400).json({ erro: 'Preencha o email, a palavra-passe atual e a nova.' });
  if (String(nova).length < 8) return res.status(400).json({ erro: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' });
  if (nova === atual) return res.status(400).json({ erro: 'A nova palavra-passe tem de ser diferente da atual.' });

  const { conta, error } = await contaComSenha(email, atual);
  if (error) {
    console.error('Erro Supabase ao alterar a palavra-passe:', error.code, error.message);
    return res.status(500).json({ erro: 'Erro ao consultar a base de dados.' });
  }
  if (!conta) return res.status(401).json({ erro: 'Email ou palavra-passe atual incorretos.' });

  const { error: erroUpdate } = await supabase
    .from('utilizadores')
    .update({ senha: await bcrypt.hash(String(nova), 10) })
    .eq('id', conta.id);
  if (erroUpdate) {
    console.error(erroUpdate);
    return res.status(500).json({ erro: 'Não foi possível alterar a palavra-passe.' });
  }
  res.json({ sucesso: true });
});

// ==========================================
// RECUPERAÇÃO DE PALAVRA-PASSE (PORTAL DO CLIENTE)
// 1. O cliente pede no login e recebe um código que só ele vê (na base de dados fica só o hash).
// 2. O admin autoriza o pedido (não vê o código nem a nova palavra-passe).
// 3. O cliente usa o email + código para definir a nova palavra-passe.
// ==========================================
const VALIDADE_PEDIDO_DIAS = 7;
const VALIDADE_AUTORIZACAO_HORAS = 48;

const limiteRecuperacao = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { erro: 'Demasiadas tentativas. Aguarde 15 minutos e tente novamente.' }
});

const hashCodigo = codigo => crypto.createHash('sha256').update(String(codigo).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

// Código legível (sem 0/O, 1/I) no formato XXXX-XXXX
function gerarCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const c = [...bytes].map(b => letras[b % letras.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

// Devolve o pedido mais recente do cliente se o email e o código baterem certo
async function pedidoRecuperacao(email, codigo) {
  const { data: conta } = await comEmail(supabase.from('utilizadores').select('id'), email)
    .eq('perfil', 'cliente').maybeSingle();
  if (!conta || !codigo) return null;

  const { data: pedido } = await supabase
    .from('recuperacoes_senha').select('*').eq('utilizador_id', conta.id)
    .order('id', { ascending: false }).limit(1).maybeSingle();
  if (!pedido) return null;

  const a = Buffer.from(pedido.codigo_hash), b = Buffer.from(hashCodigo(codigo));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const expirado = Date.now() - new Date(pedido.criado_em) > VALIDADE_PEDIDO_DIAS * 864e5 ||
    (pedido.autorizado_em && Date.now() - new Date(pedido.autorizado_em) > VALIDADE_AUTORIZACAO_HORAS * 36e5);
  return { ...pedido, estado: expirado && pedido.estado !== 'Usado' ? 'Expirado' : pedido.estado };
}

app.post('/portal/recuperar', limiteLogin, async (req, res) => {
  const email = String(req.body.email || '').trim();
  if (!email) return res.status(400).json({ erro: 'Indique o seu email.' });

  // A resposta é igual quer a conta exista quer não, para não revelar que emails estão registados
  const codigo = gerarCodigo();
  const { data: conta } = await comEmail(supabase.from('utilizadores').select('id'), email)
    .eq('perfil', 'cliente').maybeSingle();

  if (conta) {
    // Um pedido novo substitui os anteriores ainda por usar
    await supabase.from('recuperacoes_senha').update({ estado: 'Substituído' })
      .eq('utilizador_id', conta.id).in('estado', ['Pendente', 'Autorizado']);
    const { error } = await supabase.from('recuperacoes_senha')
      .insert([{ utilizador_id: conta.id, codigo_hash: hashCodigo(codigo), estado: 'Pendente' }]);
    if (error) {
      console.error(error);
      return res.status(500).json({ erro: 'Não foi possível registar o pedido.' });
    }
  }
  res.json({ codigo });
});

app.post('/portal/recuperar/estado', limiteRecuperacao, async (req, res) => {
  const pedido = await pedidoRecuperacao(req.body.email, req.body.codigo);
  res.json({ estado: pedido ? pedido.estado : 'Inválido' });
});

app.post('/portal/recuperar/concluir', limiteLogin, async (req, res) => {
  const { email, codigo, nova } = req.body;
  if (!nova || String(nova).length < 8) return res.status(400).json({ erro: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' });

  const pedido = await pedidoRecuperacao(email, codigo);
  if (!pedido) return res.status(400).json({ erro: 'Email ou código incorretos.' });
  if (pedido.estado === 'Pendente') return res.status(403).json({ erro: 'O pedido ainda não foi autorizado pela Bordaveiro.' });
  if (pedido.estado !== 'Autorizado') return res.status(400).json({ erro: 'Este pedido já não é válido. Faça um novo pedido.' });

  // Marca o pedido como usado antes de mudar a palavra-passe (o código só serve uma vez)
  const { data: usado } = await supabase.from('recuperacoes_senha')
    .update({ estado: 'Usado' }).eq('id', pedido.id).eq('estado', 'Autorizado').select('id');
  if (!usado?.length) return res.status(400).json({ erro: 'Este pedido já não é válido. Faça um novo pedido.' });

  const { error } = await supabase.from('utilizadores')
    .update({ senha: await bcrypt.hash(String(nova), 10) }).eq('id', pedido.utilizador_id);
  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Não foi possível alterar a palavra-passe.' });
  }
  res.json({ sucesso: true });
});

// Uma conta eliminada perde o acesso no máximo um minuto depois, mesmo com o token ainda válido.
// Se a base de dados falhar, a sessão não é cortada por causa disso.
const contasVerificadas = new Map(); // id -> momento da última verificação
async function contaAtiva(req, res, next) {
  const id = String(req.utilizador.id);
  if (Date.now() - (contasVerificadas.get(id) || 0) < 60 * 1000) return next();
  const consultar = colunas => supabase.from('utilizadores').select(colunas).eq('id', id).maybeSingle();
  let { data, error } = await consultar('id, provisoria, cliente_id');
  // Sem a migração 05 a coluna provisoria ainda não existe: continua a verificar só se a conta existe
  if (error && error.code === '42703') ({ data, error } = await consultar('id'));
  if (!error && !data) return res.status(401).json({ erro: 'Sessão terminada. Inicie sessão novamente.' });
  // Conta provisória: deixa de entrar quando o pedido é faturado ou cancelado, mesmo com a sessão aberta
  if (!error && data.provisoria) {
    const { data: pedidos, error: erroPedidos } = await pedidosDoCliente(data.cliente_id);
    if (!erroPedidos && !contaProvisoriaAtiva(pedidos)) {
      return res.status(401).json({ erro: 'Sessão terminada. Inicie sessão novamente.' });
    }
    if (erroPedidos) return next();
  }
  if (!error) contasVerificadas.set(id, Date.now());
  next();
}

// Pedidos que contam para saber se uma conta provisória ainda está ativa
function pedidosDoCliente(clienteId) {
  return supabase.from('pedidos').select('status, faturado').eq('cliente_id', clienteId)
    .not('status', 'in', filtroEstadosInternos());
}

// ==========================================
// PEDIDO DE ORÇAMENTO SEM CONTA (CONVIDADO)
// Cria a ficha de cliente, uma conta provisória e o pedido, e devolve uma sessão.
// O convidado não indica data: é sempre a Bordaveiro que a põe ao confirmar.
// ==========================================
const limiteConvidado = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { erro: 'Demasiadas tentativas. Aguarde 15 minutos e tente novamente.' }
});

// Teto para todos os visitantes juntos (só conta pedidos aceites), para o formulário público não servir
// para criar contas e encher o Storage em massa, mesmo a partir de vários endereços
const limiteConvidadoGlobal = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 20,
  keyGenerator: () => 'todos',
  skipFailedRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { erro: 'Recebemos muitos pedidos hoje. Tente amanhã ou contacte a Bordaveiro.' }
});

app.post('/portal/convidado', limiteConvidadoGlobal, limiteConvidado,(req, res, next) => receberFicheirosPortal(req, res, next), async (req, res) => {
  const erroPedido = validarPedidoPortal(req.body.subtitulo, itensDoCliente(req.body.itens));
  if (erroPedido) return res.status(400).json({ erro: erroPedido });
  const { erro, dados } = validarConvidado(req.body);
  if (erro) return res.status(400).json({ erro });
  if (!['sim', 'nao'].includes(req.body.tem_quadro)) return res.status(400).json({ erro: 'Indique se já tem o quadro do bordado.' });

  const { data: existentes, error: erroExiste } = await comEmail(supabase.from('utilizadores').select('id'), dados.email).limit(1);
  if (erroExiste) return erroBD(res, erroExiste, 'Erro ao consultar a base de dados.');
  if (existentes.length) return res.status(400).json({ erro: 'Já existe uma conta com este email. Inicie sessão.' });

  // Se algum passo falhar, apaga o que já foi criado para não ficar uma conta sem pedido
  let cliente = null;
  let conta = null;
  try {
    const { data: novoCliente, error: erroCliente } = await supabase.from('clientes')
      .insert([{ nome: dados.nome, email: dados.email, telefone: dados.telefone, nif: dados.nif }]).select('id').single();
    if (erroCliente) throw erroCliente;
    cliente = novoCliente;

    const { data: novaConta, error: erroConta } = await supabase.from('utilizadores').insert([{
      nome: dados.nome,
      email: dados.email,
      senha: await bcrypt.hash(dados.senha, 10),
      perfil: 'cliente',
      cliente_id: cliente.id,
      provisoria: true,
      feedback_ativo: false
    }]).select('*').single();
    if (erroConta) throw erroConta;
    conta = novaConta;

    const id = await criarPedidoPortal(cliente.id, req.body, req.files?.ficheiro || [], { comData: false, temQuadro: req.body.tem_quadro === 'sim' });
    res.json({ token: criarToken(conta), nome: conta.nome, id });
  } catch (e) {
    console.error('Erro no pedido de convidado:', e);
    if (conta) await supabase.from('utilizadores').delete().eq('id', conta.id);
    if (cliente) await supabase.from('clientes').delete().eq('id', cliente.id);
    res.status(500).json({ erro: 'Não foi possível enviar o pedido. Tente novamente.' });
  }
});

// Daqui para baixo, todas as rotas exigem sessão iniciada
app.use(autenticar, contaAtiva);

// Erros de upload (ficheiro grande demais, tipo errado, ficheiros a mais) devolvem uma mensagem clara
function tratarUpload(req, res, next) {
  camposFicheiros(req, res, erro => {
    if (!erro) return next();
    const mensagem = erro.code === 'LIMIT_FILE_SIZE'
      ? 'Cada ficheiro pode ter no máximo 15 MB.'
      : `Só são aceites ficheiros PNG e DST, até ${MAX_FICHEIROS} de cada.`;
    res.status(400).json({ erro: mensagem });
  });
}

// ==========================================
// PORTAL DO CLIENTE
// Cada conta de cliente só vê e cria pedidos do seu próprio cliente_id (vem do token).
// O cliente não indica nem vê valores.
// ==========================================
const ESTADO_PEDIDO_PORTAL = 'Pedido Cliente';
const uploadPortal = upload.fields([{ name: 'ficheiro', maxCount: MAX_FICHEIROS }]);
// Imagens vão para arquivo_imagem (miniaturas); PDF e quadros (EMB, PES, DST, JEF, XXX) para arquivo_dst (botões de download)
const ehImagem = ficheiro => /\.(png|jpe?g)$/i.test(ficheiro.originalname);

const texto = (valor, max) => String(valor ?? '').trim().slice(0, max);
const dataValida = valor => (/^\d{4}-\d{2}-\d{2}$/.test(valor || '') ? valor : null);

// Só guarda nome, descrição, cor/código da linha, cor, género, tamanhos, letra, local, tamanho do bordado,
// observação e quantidade de cada produto (os obrigatórios são verificados por validarPedidoPortal)
function itensDoCliente(json) {
  let itens;
  try { itens = JSON.parse(json || '[]'); } catch { return []; }
  if (!Array.isArray(itens)) return [];
  return itens
    .map(i => ({
      nome: texto(i?.nome, 150),
      descricao: texto(i?.descricao, 500),
      codigos: texto(i?.codigos, 300),
      cor: texto(i?.cor, 100),
      genero: ['Masculino', 'Feminino'].includes(i?.genero) ? i.genero : '',
      tamanhos: texto(i?.tamanhos, 300),
      letra: texto(i?.letra, 100),
      local: texto(i?.local, 150),
      tamanho_bordado: texto(i?.tamanho_bordado, 30),
      observacao: texto(i?.observacao, 500),
      quantidade: Math.min(Math.max(parseInt(i?.quantidade) || 1, 1), 10000)
    }))
    .slice(0, 30);
}

app.get('/portal/pedidos', apenasCliente, async (req, res) => {
  const campos = 'id, data_pedido, descricao, subtitulo, itens, cor_linha, data_pretendida, data_entrega, status, faturado, data_faturado, arquivo_imagem, arquivo_dst';
  const consultar = colunas => supabase
    .from('pedidos')
    .select(colunas)
    .eq('cliente_id', req.utilizador.cliente_id)
    // Orçamentos e rascunhos são só da equipa
    .not('status', 'in', filtroEstadosInternos())
    .order('id', { ascending: false });

  // O convidado (conta provisória) vê o valor, o prazo e o PDF do seu orçamento; os outros clientes não veem valores
  const { provisoria } = await contaCliente(req.utilizador.id);
  const doOrcamento = provisoria ? ', valor, arquivo_pdf' : '';
  let { data, error } = await consultar(`${campos}${doOrcamento}, em_producao${provisoria ? ', prazo_dias, data_aprovacao, condicao_pagamento, tem_quadro' : ''}`);
  // Sem as migrações 04/06/07 as colunas novas ainda não existem: o portal continua a funcionar sem elas
  if (error && error.code === '42703' && provisoria) ({ data, error } = await consultar(`${campos}${doOrcamento}, em_producao, prazo_dias, data_aprovacao`));
  if (error && error.code === '42703') ({ data, error } = await consultar(`${campos}${doOrcamento}, em_producao`));
  if (error && error.code === '42703') ({ data, error } = await consultar(`${campos}${doOrcamento}`));

  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao carregar os pedidos.' });
  }

  // Os preços que a Bordaveiro acrescentar aos produtos não são mostrados ao cliente
  (data || []).forEach(p => {
    if (Array.isArray(p.itens)) p.itens = p.itens.map(({ nome, descricao, codigos, cor, genero, tamanhos, letra, local, tamanho_bordado, observacao, quantidade }) => ({ nome, descricao, codigos, cor, genero, tamanhos, letra, local, tamanho_bordado, observacao, quantidade }));
  });
  res.json(await assinarFicheiros(data || []));
});

// Ficheiros enviados no portal (pedido normal e de convidado), com erros de upload claros
function receberFicheirosPortal(req, res, next) {
  uploadPortal(req, res, erro => {
    if (!erro) return next();
    const mensagem = erro.code === 'LIMIT_FILE_SIZE'
      ? 'Cada ficheiro pode ter no máximo 15 MB.'
      : `Só são aceites ficheiros PNG, JPEG, PDF, EMB, PES, DST, JEF e XXX, até ${MAX_FICHEIROS} no total.`;
    res.status(400).json({ erro: mensagem });
  });
}

// Envia os ficheiros e cria o pedido do portal; devolve o id. Sem comData a data pretendida fica vazia.
// temQuadro (só convidados): se o cliente já tem o quadro do bordado
async function criarPedidoPortal(clienteId, body, ficheiros, { comData, temQuadro }) {
  const itens = itensDoCliente(body.itens);
  const urlImagem = guardarUrls(await enviarFicheiros(ficheiros.filter(ehImagem), 'imagens', 'img'));
  const urlOutros = guardarUrls(await enviarFicheiros(ficheiros.filter(f => !ehImagem(f)), 'matrizes', 'fich'));

  const { data, error } = await supabase
    .from('pedidos')
    .insert([{
      cliente_id: clienteId,
      status: ESTADO_PEDIDO_PORTAL,
      descricao: itens.map(i => i.nome).join(', ').slice(0, 300),
      subtitulo: String(body.subtitulo || '').trim().slice(0, 120) || null,
      itens,
      codigos_linhas: [...new Set(itens.map(i => i.codigos).filter(Boolean))].join(', '),
      data_pretendida: comData ? dataValida(body.data_pretendida) : null,
      origem_artigo: 'Cliente',
      valor: 0,
      tipo_pagamento: 'Na Entrega',
      arquivo_imagem: urlImagem,
      arquivo_dst: urlOutros,
      ...(typeof temQuadro === 'boolean' && { tem_quadro: temQuadro })
    }])
    .select('id');

  if (error) throw error;
  return data[0].id;
}

app.post('/portal/pedidos', apenasCliente, receberFicheirosPortal, async (req, res) => {
  try {
    const erroPedido = validarPedidoPortal(req.body.subtitulo, itensDoCliente(req.body.itens));
    if (erroPedido) return res.status(400).json({ erro: erroPedido });
    if ((await contaCliente(req.utilizador.id)).provisoria) {
      return res.status(403).json({ erro: 'A sua conta provisória serve só para acompanhar o pedido já feito.' });
    }
    const id = await criarPedidoPortal(req.utilizador.cliente_id, req.body, req.files?.ficheiro || [], { comData: true });
    res.json({ id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao enviar o pedido.' });
  }
});

// Quando o cliente pode cancelar está em regras-portal.js (podeCancelar)
const ESTADO_CANCELADO = 'Cancelado';

app.post('/portal/pedidos/:id/cancelar', apenasCliente, async (req, res) => {
  const { data: pedido, error } = await supabase
    .from('pedidos')
    .select('id, status, data_pretendida, data_entrega')
    .eq('id', req.params.id)
    .eq('cliente_id', req.utilizador.cliente_id)
    .maybeSingle();

  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao cancelar o pedido.' });
  }
  if (!pedido) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  const { provisoria } = await contaCliente(req.utilizador.id);
  if (!podeCancelar(pedido, provisoria)) return res.status(409).json({ erro: 'Este pedido já não pode ser cancelado. Contacte a Bordaveiro.' });

  // Só altera se o pedido continuar no mesmo estado (evita cancelar algo que a equipa acabou de mudar)
  const { data, error: erroUpdate } = await supabase
    .from('pedidos')
    .update({ status: ESTADO_CANCELADO })
    .eq('id', pedido.id)
    .eq('status', pedido.status)
    .select('id');

  if (erroUpdate) {
    console.error(erroUpdate);
    return res.status(500).json({ erro: 'Erro ao cancelar o pedido.' });
  }
  if (!data.length) return res.status(409).json({ erro: 'O pedido foi atualizado entretanto. Recarregue a página.' });
  res.json({ sucesso: true });
});

// O convidado aprova o orçamento: a data de entrega conta a partir de hoje
app.post('/portal/pedidos/:id/aprovar', apenasCliente, async (req, res) => {
  const { estado, corpo } = await aprovarOrcamento(req.params.id, req.utilizador.cliente_id, req.body);
  res.status(estado).json(corpo);
});

// Opções da conta que o portal precisa de saber (lidas da base de dados, não do token,
// para que uma alteração do admin tenha efeito logo)
async function contaCliente(id) {
  const consultar = colunas => supabase.from('utilizadores').select(colunas).eq('id', id).maybeSingle();
  let { data, error } = await consultar('feedback_ativo, provisoria');
  // Sem a migração 05 a coluna provisoria ainda não existe: nenhuma conta é provisória
  if (error && error.code === '42703') ({ data } = await consultar('feedback_ativo'));
  return { feedback_ativo: data?.feedback_ativo !== false, provisoria: data?.provisoria === true };
}

app.get('/portal/conta', apenasCliente, async (req, res) => {
  res.json(await contaCliente(req.utilizador.id));
});

// Reclamações e sugestões dos clientes: só sobre o portal / sistema.
// O admin pode desligar esta opção para um cliente que a use para outros assuntos.
const ASSUNTOS_FEEDBACK_PORTAL = ['Erro no portal', 'Fazer ou acompanhar pedidos', 'Palavra-passe / acesso', 'Outro (sobre o portal)'];

app.post('/portal/feedback', apenasCliente, async (req, res) => {
  if (!(await contaCliente(req.utilizador.id)).feedback_ativo) {
    return res.status(403).json({ erro: 'As sugestões e reclamações estão desativadas para a sua conta. Contacte a Bordaveiro diretamente.' });
  }
  const { tipo, assunto, mensagem } = req.body;
  if (!['Reclamação', 'Sugestão'].includes(tipo) || !ASSUNTOS_FEEDBACK_PORTAL.includes(assunto) || !String(mensagem || '').trim()) {
    return res.status(400).json({ erro: 'Dados inválidos.' });
  }

  const { data: cliente } = await supabase.from('clientes').select('nome').eq('id', req.utilizador.cliente_id).maybeSingle();
  const { data, error } = await supabase
    .from('feedback')
    .insert([{
      tipo,
      assunto,
      mensagem: texto(mensagem, 3000),
      autor: `${req.utilizador.nome || 'Cliente'}${cliente ? ` (cliente ${cliente.nome})` : ''}`,
      estado: 'Novo',
      origem: 'Portal',
      utilizador_id: req.utilizador.id
    }])
    .select('id');

  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Não foi possível enviar a mensagem. Tente novamente.' });
  }
  res.json(data[0]);
});

// O cliente troca a palavra-passe definida pelo admin. Fica guardada só como hash,
// por isso ninguém (nem o admin) a consegue ver
app.post('/portal/senha', apenasCliente, limiteLogin, async (req, res) => {
  const { atual, nova } = req.body;
  if (!atual || !nova) return res.status(400).json({ erro: 'Preencha a palavra-passe atual e a nova.' });
  if (String(nova).length < 8) return res.status(400).json({ erro: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' });
  if (nova === atual) return res.status(400).json({ erro: 'A nova palavra-passe tem de ser diferente da atual.' });

  const { data: conta, error } = await supabase
    .from('utilizadores')
    .select('id, senha')
    .eq('id', req.utilizador.id)
    .maybeSingle();
  if (error || !conta) return res.status(500).json({ erro: 'Erro ao alterar a palavra-passe.' });

  const atualCorreta = ehHash(conta.senha)
    ? await bcrypt.compare(String(atual), conta.senha)
    : conta.senha === atual;
  if (!atualCorreta) return res.status(400).json({ erro: 'A palavra-passe atual está incorreta.' });

  const { error: erroUpdate } = await supabase
    .from('utilizadores')
    .update({ senha: await bcrypt.hash(String(nova), 10) })
    .eq('id', conta.id);
  if (erroUpdate) return res.status(500).json({ erro: 'Erro ao alterar a palavra-passe.' });
  res.json({ sucesso: true });
});

// Daqui para baixo, só a equipa Bordaveiro (admin e funcionários)
app.use(apenasEquipa);

// Um erro da base de dados nunca é respondido como sucesso
function erroBD(res, error, mensagem) {
  console.error(error);
  return res.status(500).json({ erro: mensagem });
}

// ==========================================
// 2. GESTÃO DE UTILIZADORES (ADMIN)
// ==========================================
app.get('/utilizadores', apenasAdmin, async (req, res) => {
  const campos = 'id, nome, email, perfil, cliente_id, feedback_ativo, clientes(nome)';
  let { data, error } = await supabase.from('utilizadores').select(`${campos}, provisoria`);
  // Sem a migração 05 a coluna provisoria ainda não existe
  if (error && error.code === '42703') ({ data, error } = await supabase.from('utilizadores').select(campos));
  if (error) return erroBD(res, error, 'Erro ao carregar os utilizadores.');
  res.json(data || []);
});

app.post('/utilizadores', apenasAdmin, async (req, res) => {
  const { nome, email, senha, perfil, cliente_id } = req.body;
  if (!email || !senha) return res.status(400).json({ erro: 'Preencha o email e a palavra-passe.' });
  if (perfil === 'cliente' && !cliente_id) return res.status(400).json({ erro: 'Escolha o cliente desta conta.' });

  // O login não distingue maiúsculas, por isso dois emails só diferentes nisso seriam a mesma conta
  const { data: existentes, error: erroExiste } = await comEmail(supabase.from('utilizadores').select('id'), email).limit(1);
  if (erroExiste) return erroBD(res, erroExiste, 'Erro ao consultar a base de dados.');
  if (existentes.length) return res.status(400).json({ erro: 'Já existe uma conta com este email.' });

  const { error } = await supabase.from('utilizadores').insert([{
    nome,
    email: String(email).trim(),
    senha: await bcrypt.hash(String(senha), 10),
    perfil: ['admin', 'cliente'].includes(perfil) ? perfil : 'funcionario',
    cliente_id: perfil === 'cliente' ? cliente_id : null
  }]);
  if (error) return res.status(400).json({ erro: error.message });
  res.json({ sucesso: true });
});

// Liga/desliga as reclamações e sugestões de uma conta de cliente no portal
app.patch('/utilizadores/:id/feedback', apenasAdmin, async (req, res) => {
  const { data, error } = await supabase
    .from('utilizadores')
    .update({ feedback_ativo: req.body.ativo === true })
    .eq('id', req.params.id)
    .eq('perfil', 'cliente')
    .select('id');
  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao atualizar a conta.' });
  }
  if (!data.length) return res.status(404).json({ erro: 'Conta de cliente não encontrada.' });
  res.json({ sucesso: true });
});

// Pedidos de nova palavra-passe dos clientes à espera de autorização
app.get('/recuperacoes', apenasAdmin, async (req, res) => {
  const desde = new Date(Date.now() - VALIDADE_PEDIDO_DIAS * 864e5).toISOString();
  const { data, error } = await supabase
    .from('recuperacoes_senha')
    .select('id, criado_em, utilizadores(nome, email, clientes(nome))')
    .eq('estado', 'Pendente')
    .gte('criado_em', desde)
    .order('id', { ascending: false });
  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao carregar os pedidos.' });
  }
  res.json(data || []);
});

app.post('/recuperacoes/:id/:decisao', apenasAdmin, async (req, res) => {
  const { decisao } = req.params;
  if (!['autorizar', 'recusar'].includes(decisao)) return res.status(404).json({ erro: 'Ação desconhecida.' });

  const alteracao = decisao === 'autorizar'
    ? { estado: 'Autorizado', autorizado_em: new Date().toISOString() }
    : { estado: 'Recusado' };
  const { data, error } = await supabase
    .from('recuperacoes_senha').update(alteracao)
    .eq('id', req.params.id).eq('estado', 'Pendente').select('id');
  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao atualizar o pedido.' });
  }
  if (!data.length) return res.status(409).json({ erro: 'Este pedido já foi tratado.' });
  res.json({ sucesso: true });
});

app.delete('/utilizadores/:id', apenasAdmin, async (req, res) => {
  const { id } = req.params;
  if (String(id) === String(req.utilizador.id)) return res.status(400).json({ erro: 'Não pode eliminar a sua própria conta.' });

  const { data: conta, error: erroConta } = await supabase.from('utilizadores').select('id, perfil').eq('id', id).maybeSingle();
  if (erroConta) return erroBD(res, erroConta, 'Erro ao eliminar a conta.');
  if (!conta) return res.status(404).json({ erro: 'Conta não encontrada.' });
  if (conta.perfil === 'admin') {
    const { count, error: erroAdmins } = await supabase.from('utilizadores').select('id', { count: 'exact', head: true }).eq('perfil', 'admin');
    if (erroAdmins) return erroBD(res, erroAdmins, 'Erro ao eliminar a conta.');
    if (count <= 1) return res.status(400).json({ erro: 'Tem de existir pelo menos um administrador.' });
  }

  const { error } = await supabase.from('utilizadores').delete().eq('id', id);
  if (error) return erroBD(res, error, 'Erro ao eliminar a conta.');
  contasVerificadas.delete(String(id));
  res.json({ sucesso: true });
});

// ==========================================
// 3. CLIENTES
// ==========================================
app.get('/clientes', async (req, res) => {
  const { data, error } = await supabase.from('clientes').select('*');
  if (error) return erroBD(res, error, 'Erro ao carregar os clientes.');
  res.json(data || []);
});

app.post('/clientes', async (req, res) => {
  // Só os campos do formulário são gravados
  const { nome, email, telefone, nif, aniversario } = req.body;
  if (!texto(nome, 200)) return res.status(400).json({ erro: 'O nome é obrigatório.' });
  const { data, error } = await supabase.from('clientes').insert([{
    nome: texto(nome, 200),
    email: texto(email, 200),
    telefone: texto(telefone, 50),
    nif: texto(nif, 30),
    aniversario: dataValida(aniversario)
  }]).select();
  if (error) return res.status(400).json({ erro: error.message });
  res.json(data);
});

// ==========================================
// 4. PEDIDOS (COM FICHEIROS .DST E IMAGENS PNG)
// ==========================================
app.get('/pedidos', async (req, res) => {
  // utilizadores(provisoria) marca os pedidos de convidados no painel
  const consultar = clientes => supabase.from('pedidos').select(`*, ${clientes}`).order('id', { ascending: false });
  let { data, error } = await consultar('clientes(nome, telefone, nif, utilizadores(provisoria))');
  // Sem a migração 05 a coluna provisoria ainda não existe: o painel continua a funcionar sem ela
  if (error && error.code === '42703') ({ data, error } = await consultar('clientes(nome, telefone, nif)'));
  if (error) return erroBD(res, error, 'Erro ao carregar os pedidos.');
  res.json(await assinarFicheiros(data || []));
});

// Estados que a equipa pode atribuir ('Pedido Cliente' só nasce no portal)
const ESTADOS_EQUIPA = ['Pendente', 'Concluído', 'Orçamento', ESTADO_CANCELADO];

app.post('/pedidos', tratarUpload, async (req, res) => {
  try {
    const dados = req.body;
    const urlDst = guardarUrls(await enviarFicheiros(req.files?.dst, 'matrizes', 'dst'));
    const urlImagem = guardarUrls(await enviarFicheiros(req.files?.imagem, 'imagens', 'img'));

    const { data, error } = await supabase
      .from('pedidos')
      .insert([{
        cliente_id: dados.cliente_id,
        ...camposPedido(dados),
        status: ['Orçamento', ESTADO_RASCUNHO].includes(dados.status) ? dados.status : 'Pendente',
        arquivo_dst: urlDst,
        arquivo_imagem: urlImagem
      }])
      .select();

    if (error) throw error;
    res.json(data[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao criar pedido.' });
  }
});

app.put('/pedidos/:id', tratarUpload, async (req, res) => {
  try {
    const { id } = req.params;
    if (await aguardaAprovacao(req.params.id)) return res.status(409).json({ erro: MSG_AGUARDA_APROVACAO });
    const dados = req.body;

    // Mantém os ficheiros que o utilizador não removeu e junta os novos
    const urlDst = guardarUrls([...lerUrls(dados.arquivo_dst).map(paraUrlGuardado), ...(await enviarFicheiros(req.files?.dst, 'matrizes', 'dst'))]);
    const urlImagem = guardarUrls([...lerUrls(dados.arquivo_imagem).map(paraUrlGuardado), ...(await enviarFicheiros(req.files?.imagem, 'imagens', 'img'))]);

    const { data: anterior } = await supabase
      .from('pedidos').select('arquivo_dst, arquivo_imagem').eq('id', id).maybeSingle();

    const { data, error } = await supabase
      .from('pedidos')
      .update({
        ...camposPedido(dados),
        arquivo_dst: urlDst,
        arquivo_imagem: urlImagem
      })
      .eq('id', id)
      .select();

    if (error) throw error;
    if (!data.length) return res.status(404).json({ erro: 'Pedido não encontrado.' });

    // Os ficheiros que o utilizador retirou do pedido saem também do Storage
    const mantidos = new Set([...lerUrls(urlDst), ...lerUrls(urlImagem)]);
    await apagarFicheiros([...lerUrls(anterior?.arquivo_dst), ...lerUrls(anterior?.arquivo_imagem)].filter(u => !mantidos.has(u)));
    res.json(data[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao atualizar pedido.' });
  }
});

app.patch('/pedidos/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!ESTADOS_EQUIPA.includes(status)) return res.status(400).json({ erro: 'Estado inválido.' });
  if (await aguardaAprovacao(req.params.id)) return res.status(409).json({ erro: MSG_AGUARDA_APROVACAO });
  // Um rascunho confirmado fica com a data do dia em que passa a pedido, não a da foto
  const alteracao = { status };
  if (status === 'Pendente') {
    const { data: atual, error: erroAtual } = await supabase.from('pedidos').select('status').eq('id', req.params.id).maybeSingle();
    if (erroAtual) return erroBD(res, erroAtual, 'Erro ao mudar o estado do pedido.');
    if (atual?.status === ESTADO_RASCUNHO) alteracao.data_pedido = new Date().toISOString();
  }
  const { data, error } = await supabase.from('pedidos').update(alteracao).eq('id', req.params.id).select('id');
  if (error) return erroBD(res, error, 'Erro ao mudar o estado do pedido.');
  if (!data.length) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  res.json({ sucesso: true });
});

// Marca (ou desmarca) um pedido como faturado
app.patch('/pedidos/:id/faturado', async (req, res) => {
  const faturado = req.body.faturado === true;
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(req.body.data_faturado || '');
  const data_faturado = !faturado ? null : dataValida ? req.body.data_faturado : new Date().toISOString().slice(0, 10);
  const { error } = await supabase.from('pedidos').update({ faturado, data_faturado }).eq('id', req.params.id);
  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao atualizar a faturação.' });
  }
  res.json({ sucesso: true });
});

// Marca (ou desmarca) um pedido como estando em produção; o cliente vê-o no portal
app.patch('/pedidos/:id/producao', async (req, res) => {
  const { error } = await supabase.from('pedidos')
    .update({ em_producao: req.body.em_producao === true }).eq('id', req.params.id);
  if (error) return erroBD(res, error, 'Erro ao atualizar a produção.');
  res.json({ sucesso: true });
});

// Confirmação de um pedido feito no portal: passa a pedido oficial com a data de entrega
// (a data pedida pelo cliente, ou a previsão da Bordaveiro) e o valor total com IVA (obrigatório)
app.patch('/pedidos/:id/confirmar', async (req, res) => {
  const dataEntrega = dataValida(req.body.data_entrega);
  const valor = parseFloat(req.body.valor);
  if (!(valor > 0)) return res.status(400).json({ erro: 'Indique o valor do pedido.' });
  if (!dataEntrega) return res.status(400).json({ erro: 'Indique a data de entrega.' });
  const { pedido: lido } = await pedidoComConvidado(req.params.id);
  if (lido?.convidado) return res.status(409).json({ erro: 'Pedido de convidado: use "Enviar orçamento".' });

  const { data, error } = await supabase
    .from('pedidos')
    .update({ status: 'Pendente', data_entrega: dataEntrega, valor })
    .eq('id', req.params.id)
    .eq('status', ESTADO_PEDIDO_PORTAL)
    .select('id');

  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao confirmar o pedido.' });
  }
  if (!data.length) return res.status(409).json({ erro: 'Este pedido já foi confirmado.' });
  res.json({ sucesso: true });
});

// ==========================================
// ORÇAMENTO DE CONVIDADO
// A Bordaveiro põe os preços e o prazo (Orçamento Enviado); o convidado aprova no portal, ou a equipa aprova
// em nome dele. A data de entrega é o dia da aprovação (em Portugal) mais o prazo.
// ==========================================
const MSG_AGUARDA_APROVACAO = 'Este pedido está à espera de aprovação ou pagamento.';

// Pedido com o estado, os itens, o prazo e se é de um convidado (cliente com conta provisória)
async function pedidoComConvidado(id) {
  const consultar = colunas => supabase.from('pedidos').select(colunas).eq('id', id).maybeSingle();
  let semMigracao06 = false;
  let semMigracao07 = false;
  let { data, error } = await consultar('id, status, itens, valor, prazo_dias, tem_quadro, condicao_pagamento, cliente_id, clientes(utilizadores(provisoria))');
  // Sem a migração 07 não há quadro nem condição de pagamento
  if (error && error.code === '42703') {
    semMigracao07 = true;
    ({ data, error } = await consultar('id, status, itens, valor, prazo_dias, cliente_id, clientes(utilizadores(provisoria))'));
  }
  // Sem a migração 06 não há prazo, mas os pedidos de convidados continuam a ser reconhecidos (migração 05)
  if (error && error.code === '42703') {
    semMigracao06 = true;
    ({ data, error } = await consultar('id, status, itens, valor, cliente_id, clientes(utilizadores(provisoria))'));
  }
  // Sem a migração 05 também não há contas provisórias
  if (error && error.code === '42703') ({ data, error } = await consultar('id, status, itens, valor, cliente_id'));
  if (error || !data) return { error, pedido: null };
  const contas = [].concat(data.clientes?.utilizadores || []);
  return { pedido: { ...data, convidado: contas.some(u => u.provisoria), semMigracao06, semMigracao07: semMigracao06 || semMigracao07 } };
}

const FALTA_MIGRACAO_06 = { erro: 'Falta executar a migração 06_orcamento_convidado.sql no Supabase.' };
const FALTA_MIGRACAO_07 = { erro: 'Falta executar a migração 07_pagamento_quadro.sql no Supabase.' };
const faltaMigracao = pedido => (pedido.semMigracao06 ? FALTA_MIGRACAO_06 : pedido.semMigracao07 ? FALTA_MIGRACAO_07 : null);

// Orçamento de convidado à espera de aprovação ou de pagamento: não se edita nem muda de estado à mão
async function aguardaAprovacao(id) {
  const { data } = await supabase.from('pedidos').select('status').eq('id', id).maybeSingle();
  return [ESTADO_ORCAMENTO_ENVIADO, ESTADO_AGUARDA_PAGAMENTO].includes(data?.status);
}

// Filtro de igualdade que também serve para null (orçamentos enviados antes da migração 07 não têm condição)
const igualA = (consulta, coluna, valor) => (valor === null || valor === undefined ? consulta.is(coluna, null) : consulta.eq(coluna, valor));

// Aprova o orçamento: com clienteId só aceita um pedido desse cliente (portal); sem ele é a equipa a aprovar.
// visto = { valor, prazo_dias } que a pessoa tinha no ecrã: se a equipa mudou o orçamento entretanto, não aprova
async function aprovarOrcamento(id, clienteId, visto = {}) {
  const { pedido, error } = await pedidoComConvidado(id);
  if (error) {
    console.error(error);
    return { estado: 500, corpo: { erro: 'Erro ao aprovar o orçamento.' } };
  }
  if (!pedido || (clienteId && String(pedido.cliente_id) !== String(clienteId))) {
    return { estado: 404, corpo: { erro: 'Pedido não encontrado.' } };
  }
  if (faltaMigracao(pedido)) return { estado: 503, corpo: faltaMigracao(pedido) };
  const jaNaoEspera = { estado: 409, corpo: { erro: 'Este orçamento já não está à espera de aprovação. Recarregue a página.' } };
  if (pedido.status !== ESTADO_ORCAMENTO_ENVIADO || !pedido.prazo_dias) return jaNaoEspera;
  const alterado = { estado: 409, corpo: { erro: 'A Bordaveiro alterou este orçamento. Recarregue a página para ver o novo valor.' } };
  if (Number(visto.valor) !== Number(pedido.valor) || Number(visto.prazo_dias) !== Number(pedido.prazo_dias) ||
    (visto.condicao_pagamento || null) !== (pedido.condicao_pagamento || null)) return alterado;

  // Aprovado: fica à espera do pagamento; a data de entrega só é marcada ao oficializar
  const hoje = hojeEmLisboa(new Date());
  const consulta = supabase.from('pedidos')
    .update({ status: ESTADO_AGUARDA_PAGAMENTO, data_aprovacao: hoje })
    .eq('id', id).eq('status', ESTADO_ORCAMENTO_ENVIADO)
    .eq('valor', pedido.valor).eq('prazo_dias', pedido.prazo_dias);
  const { data, error: erroUpdate } = await igualA(consulta, 'condicao_pagamento', pedido.condicao_pagamento).select('id');
  if (erroUpdate) {
    console.error(erroUpdate);
    return { estado: 500, corpo: { erro: 'Erro ao aprovar o orçamento.' } };
  }
  if (!data.length) return alterado;
  return { estado: 200, corpo: { sucesso: true } };
}

// A equipa envia (ou volta a enviar) o orçamento: um preço e um modo de IVA por produto, e o prazo em dias
app.patch('/pedidos/:id/orcamento', async (req, res) => {
  const { pedido, error } = await pedidoComConvidado(req.params.id);
  if (error) return erroBD(res, error, 'Erro ao enviar o orçamento.');
  if (!pedido) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  if (!pedido.convidado || ![ESTADO_PEDIDO_PORTAL, ESTADO_ORCAMENTO_ENVIADO].includes(pedido.status)) {
    return res.status(409).json({ erro: 'Só os pedidos de convidados levam orçamento.' });
  }
  if (faltaMigracao(pedido)) return res.status(503).json(faltaMigracao(pedido));
  const prazo_dias = Number(req.body.prazo_dias);
  if (!PRAZOS_ORCAMENTO.includes(prazo_dias)) return res.status(400).json({ erro: 'Escolha o prazo de entrega.' });
  const condicao_pagamento = req.body.condicao_pagamento;
  if (!CONDICOES_PAGAMENTO.some(c => c[0] === condicao_pagamento)) return res.status(400).json({ erro: 'Escolha a condição de pagamento.' });
  const precos = montarOrcamento(pedido.itens, req.body.precos, req.body.abertura || null, pedido.tem_quadro ?? null);
  if (precos.erro) return res.status(400).json({ erro: precos.erro });

  const { data, error: erroUpdate } = await supabase.from('pedidos')
    .update({ itens: precos.itens, valor: precos.valor, prazo_dias, condicao_pagamento, status: ESTADO_ORCAMENTO_ENVIADO })
    .eq('id', pedido.id).eq('status', pedido.status).select('id');
  if (erroUpdate) return erroBD(res, erroUpdate, 'Erro ao enviar o orçamento.');
  if (!data.length) return res.status(409).json({ erro: 'O pedido foi atualizado entretanto. Recarregue a página.' });
  res.json({ sucesso: true, valor: precos.valor });
});

// A Bordaveiro recebeu o pagamento (total ou a parte do ato): o pedido passa a oficial e o prazo começa hoje
const METODOS_PAGAMENTO = ['Numerário', 'MBWay', 'Multibanco', 'Transferência'];

app.patch('/pedidos/:id/oficializar', async (req, res) => {
  const { pedido, error } = await pedidoComConvidado(req.params.id);
  if (error) return erroBD(res, error, 'Erro ao oficializar o pedido.');
  if (!pedido) return res.status(404).json({ erro: 'Pedido não encontrado.' });
  if (faltaMigracao(pedido)) return res.status(503).json(faltaMigracao(pedido));
  const jaNaoEspera = { erro: 'Este pedido já não está à espera de pagamento. Recarregue a página.' };
  if (pedido.status !== ESTADO_AGUARDA_PAGAMENTO || !pedido.prazo_dias) return res.status(409).json(jaNaoEspera);
  if (!METODOS_PAGAMENTO.includes(req.body.metodo_pagamento)) return res.status(400).json({ erro: 'Escolha o método de pagamento.' });
  const pagamento = pagamentoOficializacao(pedido.valor, req.body.valor_pago);
  if (pagamento.erro) return res.status(400).json({ erro: pagamento.erro });

  const hoje = hojeEmLisboa(new Date());
  const data_entrega = dataEntregaAprovada(hoje, pedido.prazo_dias);
  const { data, error: erroUpdate } = await supabase.from('pedidos')
    .update({ status: 'Pendente', ...pagamento, metodo_pagamento: req.body.metodo_pagamento, data_oficializacao: hoje, data_entrega })
    .eq('id', pedido.id).eq('status', ESTADO_AGUARDA_PAGAMENTO).select('id');
  if (erroUpdate) return erroBD(res, erroUpdate, 'Erro ao oficializar o pedido.');
  if (!data.length) return res.status(409).json(jaNaoEspera);
  res.json({ sucesso: true, data_entrega });
});

// A equipa aprova em nome do convidado (por exemplo, quando ele responde pelo WhatsApp)
app.patch('/pedidos/:id/aprovar-orcamento', async (req, res) => {
  const { estado, corpo } = await aprovarOrcamento(req.params.id, null, req.body);
  res.status(estado).json(corpo);
});

// O PDF gerado na aplicação: cada pedido guarda só a última versão
const apagarPdfGuardado = url => apagarFicheiros([url]);

app.post('/pedidos/:id/pdf', (req, res, next) => {
  upload.single('pdf')(req, res, erro => {
    if (!erro) return next();
    const mensagem = erro.code === 'LIMIT_FILE_SIZE' ? 'O PDF pode ter no máximo 15 MB.' : 'Só são aceites ficheiros PDF.';
    res.status(400).json({ erro: mensagem });
  });
}, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ erro: 'PDF em falta.' });
    const { data: pedido, error: erroPedido } = await supabase
      .from('pedidos').select('arquivo_pdf').eq('id', req.params.id).maybeSingle();
    if (erroPedido) throw erroPedido;
    if (!pedido) return res.status(404).json({ erro: 'Pedido não encontrado.' });

    const url = await enviarFicheiro(req.file, 'matrizes', 'pdf');
    const { error } = await supabase.from('pedidos').update({ arquivo_pdf: url }).eq('id', req.params.id);
    if (error) {
      await apagarPdfGuardado(url);
      throw error;
    }
    await apagarPdfGuardado(pedido.arquivo_pdf);
    res.json({ sucesso: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao guardar o PDF.' });
  }
});

app.delete('/pedidos/:id', async (req, res) => {
  const { data: pedido } = await supabase
    .from('pedidos').select('arquivo_pdf, arquivo_imagem, arquivo_dst').eq('id', req.params.id).maybeSingle();
  const { error } = await supabase.from('pedidos').delete().eq('id', req.params.id);
  if (error) return erroBD(res, error, 'Erro ao eliminar o pedido.');
  // Só depois de o pedido sair da base de dados é que os ficheiros dele são apagados
  await apagarFicheiros(['arquivo_pdf', 'arquivo_imagem', 'arquivo_dst'].flatMap(campo => lerUrls(pedido?.[campo])));
  res.json({ sucesso: true });
});

// ==========================================
// 5. ESTOQUE
// ==========================================
app.get('/estoque', async (req, res) => {
  const { data, error } = await supabase.from('estoque').select('*');
  if (error) return erroBD(res, error, 'Erro ao carregar o estoque.');
  res.json(data || []);
});

app.post('/estoque', async (req, res) => {
  // Só os campos do formulário são gravados
  const { categoria, descricao, quantidade, tamanho, marca, codigo_linha } = req.body;
  if (!texto(descricao, 300)) return res.status(400).json({ erro: 'Preencha a descrição.' });
  const { error } = await supabase.from('estoque').insert([{
    categoria: texto(categoria, 50),
    descricao: texto(descricao, 300),
    quantidade: Math.max(parseInt(quantidade) || 0, 0),
    tamanho: texto(tamanho, 100),
    marca: texto(marca, 100),
    codigo_linha: texto(codigo_linha, 100)
  }]);
  if (error) return erroBD(res, error, 'Erro ao guardar o artigo.');
  res.json({ sucesso: true });
});

app.delete('/estoque/:id', async (req, res) => {
  const { error } = await supabase.from('estoque').delete().eq('id', req.params.id);
  if (error) return erroBD(res, error, 'Erro ao eliminar o artigo.');
  res.json({ sucesso: true });
});

// ==========================================
// 6. RECLAMAÇÕES E SUGESTÕES
// ==========================================
app.get('/feedback', apenasAdmin, async (req, res) => {
  const { data, error } = await supabase.from('feedback').select('*, utilizadores(feedback_ativo)').order('id', { ascending: false });
  if (error) return erroBD(res, error, 'Erro ao carregar as mensagens.');
  res.json(data || []);
});

app.post('/feedback', async (req, res) => {
  const { tipo, assunto, mensagem } = req.body;
  const autor = req.utilizador.nome || 'Desconhecido';
  if (!['Reclamação', 'Sugestão'].includes(tipo) || !String(mensagem || '').trim()) {
    return res.status(400).json({ erro: 'Dados inválidos.' });
  }

  const { data, error } = await supabase
    .from('feedback')
    .insert([{ tipo, assunto, mensagem: String(mensagem).trim(), autor, estado: 'Novo' }])
    .select();

  if (error) {
    console.error(error);
    return res.status(500).json({ erro: 'Erro ao guardar a mensagem.' });
  }
  res.json(data[0]);
});

app.patch('/feedback/:id', apenasAdmin, async (req, res) => {
  const { error } = await supabase.from('feedback').update({ estado: texto(req.body.estado, 50) }).eq('id', req.params.id);
  if (error) return erroBD(res, error, 'Erro ao atualizar a mensagem.');
  res.json({ sucesso: true });
});

// Ligar o servidor (no fim, para garantir que todas as rotas estão ativas)
const PORTA = process.env.PORT || 3000;
app.listen(PORTA, () => console.log(`Servidor Bordaveiro a correr na porta ${PORTA}.`));