
const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");
const crypto = require("crypto");

const app = express();

// Configuração do Render
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

// Estrutura do projeto
const FRONTEND_DIR = path.resolve(__dirname, "../frontend");

// Configure DATA_DIR para utilizar armazenamento persistente.
const DATA_DIR = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : __dirname;

const DB_FILE = path.join(DATA_DIR, "db.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use((req, res, next) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        req.body = {};
    }
    next();
});

// Arquivos do frontend
if (fs.existsSync(FRONTEND_DIR)) {
    app.use(express.static(FRONTEND_DIR));
} else {
    console.warn("Pasta frontend não encontrada:", FRONTEND_DIR);
}

// ========================================
// BANCO DE DADOS
// ========================================

function criarBancoInicial() {
    return {
        usuarios: [],
        pacientes: [],
        triagens: [],
        consultas: [],
        chamadas: [],
        chamadaAtual: null
    };
}

function readDB() {
    if (!fs.existsSync(DB_FILE)) {
        const banco = criarBancoInicial();
        writeDB(banco);
        return banco;
    }

    let banco;

    try {
        const conteudo = fs.readFileSync(DB_FILE, "utf8");
        banco = JSON.parse(conteudo);
    } catch (erro) {
        throw new Error(
            `Não foi possível ler ${DB_FILE}. Verifique se o JSON está válido. ${erro.message}`
        );
    }

    if (!banco || typeof banco !== "object" || Array.isArray(banco)) {
        throw new Error("A estrutura principal de db.json é inválida.");
    }

    const listas = [
        "usuarios",
        "pacientes",
        "triagens",
        "consultas",
        "chamadas"
    ];

    for (const campo of listas) {
        if (banco[campo] === undefined || banco[campo] === null) {
            banco[campo] = [];
        }

        if (!Array.isArray(banco[campo])) {
            throw new Error(`O campo "${campo}" em db.json precisa ser uma lista.`);
        }
    }

    if (banco.chamadaAtual === undefined) {
        banco.chamadaAtual = null;
    }

    return banco;
}

function writeDB(data) {
    fs.mkdirSync(DATA_DIR, { recursive: true });

    const temporario = `${DB_FILE}.${process.pid}.tmp`;

    try {
        fs.writeFileSync(
            temporario,
            JSON.stringify(data, null, 2),
            "utf8"
        );

        fs.renameSync(temporario, DB_FILE);

    } catch (erro) {
        if (fs.existsSync(temporario)) {
            try {
                fs.unlinkSync(temporario);
            } catch (erroLimpeza) {
                console.error("Erro ao remover arquivo temporário:", erroLimpeza);
            }
        }

        throw erro;
    }
}

function tratarErro(res, erro, mensagem) {
    console.error(mensagem, erro);

    if (!res.headersSent) {
        res.status(500).json({ erro: mensagem });
    }
}

function novoId() {
    return crypto.randomUUID();
}

function textoSeguro(valor, padrao = "") {
    if (valor === undefined || valor === null) return padrao;
    return String(valor).trim();
}

// ========================================
// SENHAS
// ========================================

function hashPassword(senha) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(senha, salt, 64).toString("hex");

    return `scrypt-v1$${salt}$${hash}`;
}

function verificarPassword(senhaInformada, senhaArmazenada) {
    const armazenada = String(senhaArmazenada || "");

    if (armazenada.startsWith("scrypt-v1$")) {
        const partes = armazenada.split("$");

        if (partes.length !== 3) return false;

        const [, salt, hashHex] = partes;

        if (
            !/^[a-f0-9]{32}$/i.test(salt) ||
            !/^[a-f0-9]{128}$/i.test(hashHex)
        ) {
            return false;
        }

        const hashEsperado = Buffer.from(hashHex, "hex");

        const hashRecebido = crypto.scryptSync(
            senhaInformada,
            salt,
            hashEsperado.length
        );

        return crypto.timingSafeEqual(hashEsperado, hashRecebido);
    }

    // Compatibilidade com contas antigas.
    return senhaInformada === armazenada;
}

// ========================================
// SAÚDE DO SERVIDOR
// ========================================

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        servidor: "Sentinela",
        timestamp: new Date().toISOString()
    });
});

// ========================================
// LISTAR USUÁRIOS
// ========================================

app.get("/usuarios", (req, res) => {
    try {
        const db = readDB();

        const usuarios = db.usuarios.map(u => ({
            usuario: u.usuario,
            tipo: u.tipo
        }));

        res.json(usuarios);

    } catch (erro) {
        tratarErro(res, erro, "Erro ao carregar usuários.");
    }
});

// ========================================
// CADASTRAR USUÁRIO
// ========================================

app.post("/usuarios", (req, res) => {
    try {
        const db = readDB();

        const usuario = textoSeguro(req.body.usuario);

        const senha = req.body.senha === undefined || req.body.senha === null
            ? ""
            : String(req.body.senha);

        const tipo = textoSeguro(req.body.tipo);

        if (!usuario || !senha || !tipo) {
            return res.status(400).json({
                erro: "Preencha todos os campos."
            });
        }

        if (usuario.length > 100 || senha.length > 200) {
            return res.status(400).json({
                erro: "Usuário ou senha muito longos."
            });
        }

        const tiposPermitidos = [
            "atendimento",
            "triagem",
            "medico"
        ];

        if (!tiposPermitidos.includes(tipo)) {
            return res.status(400).json({
                erro: "Selecione um setor válido."
            });
        }

        const existe = db.usuarios.some(u =>
            textoSeguro(u.usuario).toLowerCase() === usuario.toLowerCase()
        );

        if (existe) {
            return res.status(409).json({
                erro: "Este usuário já está cadastrado."
            });
        }

        const novoUsuario = {
            usuario,
            senha: hashPassword(senha),
            tipo
        };

        db.usuarios.push(novoUsuario);
        writeDB(db);

        res.status(201).json({
            mensagem: "Usuário salvo no banco de dados.",
            usuario: {
                usuario: novoUsuario.usuario,
                tipo: novoUsuario.tipo
            }
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao salvar o usuário.");
    }
});

// ========================================
// LOGIN
// ========================================

app.post("/login", (req, res) => {
    try {
        const db = readDB();

        const usuario = textoSeguro(req.body.usuario);

        const senha = req.body.senha === undefined || req.body.senha === null
            ? ""
            : String(req.body.senha);

        if (!usuario || !senha) {
            return res.status(400).json({
                erro: "Informe usuário e senha."
            });
        }

        const user = db.usuarios.find(u =>
            textoSeguro(u.usuario).toLowerCase() === usuario.toLowerCase()
        );

        if (!user || !verificarPassword(senha, user.senha)) {
            return res.status(401).json({
                erro: "Usuário ou senha inválidos."
            });
        }

        // Atualiza senhas antigas em texto puro.
        if (!String(user.senha).startsWith("scrypt-v1$")) {
            user.senha = hashPassword(senha);
            writeDB(db);
        }

        res.json({
            usuario: user.usuario,
            tipo: user.tipo
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao realizar login.");
    }
});

// ========================================
// CADASTRAR PACIENTE
// ========================================

app.post("/atendimento", (req, res) => {
    try {
        const db = readDB();

        const nome = textoSeguro(req.body.nome);
        const cpf = textoSeguro(req.body.cpf).replace(/\D/g, "");
        const tipo = textoSeguro(req.body.tipo);

        if (!nome || !cpf || !tipo) {
            return res.status(400).json({
                erro: "Nome, CPF e tipo de atendimento são obrigatórios."
            });
        }

        if (nome.length > 150) {
            return res.status(400).json({
                erro: "O nome informado é muito longo."
            });
        }

        if (cpf.length !== 11) {
            return res.status(400).json({
                erro: "O CPF deve conter exatamente 11 dígitos."
            });
        }

        const tiposPermitidos = [
            "Convenio",
            "Particular",
            "Publico"
        ];

        if (!tiposPermitidos.includes(tipo)) {
            return res.status(400).json({
                erro: "Tipo de atendimento inválido."
            });
        }

        const paciente = {
            id: novoId(),
            nome,
            cpf,
            tipo,
            status: "triagem",
            createdAt: new Date().toISOString()
        };

        db.pacientes.push(paciente);
        writeDB(db);

        res.status(201).json({
            mensagem: "Paciente cadastrado e enviado para a fila de triagem.",
            paciente
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao salvar paciente.");
    }
});

// ========================================
// LISTAR PACIENTES
// ========================================

app.get("/pacientes", (req, res) => {
    try {
        const db = readDB();
        res.json(db.pacientes);

    } catch (erro) {
        tratarErro(res, erro, "Erro ao carregar pacientes.");
    }
});

// ========================================
// SALVAR TRIAGEM
// ========================================

app.post("/triagem", (req, res) => {
    try {
        const db = readDB();

        const nome = textoSeguro(req.body.nome);
        const sintoma = textoSeguro(req.body.sintoma);
        const temperatura = Number(req.body.temperatura);

        const alergia = textoSeguro(
            req.body.alergia,
            "Nenhuma"
        ) || "Nenhuma";

        const observacao = textoSeguro(req.body.observacao);

        const sintomasPermitidos = [
            "dor_leve",
            "resfriado",
            "coriza",
            "tosse",
            "febre",
            "vomito",
            "diarreia",
            "falta_ar_moderada",
            "falta_ar_grave",
            "infarto",
            "avc",
            "convulsao",
            "hemorragia"
        ];

        if (!nome || !sintoma || !Number.isFinite(temperatura)) {
            return res.status(400).json({
                erro: "Informe nome, sintoma e temperatura válida."
            });
        }

        if (temperatura < 30 || temperatura > 45) {
            return res.status(400).json({
                erro: "A temperatura deve estar entre 30 °C e 45 °C."
            });
        }

        if (!sintomasPermitidos.includes(sintoma)) {
            return res.status(400).json({
                erro: "Selecione um sintoma válido."
            });
        }

        if (
            nome.length > 150 ||
            alergia.length > 500 ||
            observacao.length > 2000
        ) {
            return res.status(400).json({
                erro: "Um ou mais campos ultrapassaram o tamanho permitido."
            });
        }

        // Classificação simplificada original do servidor.
        // Não substitui avaliação profissional ou protocolo clínico.

        const vermelhos = [
            "infarto",
            "avc",
            "convulsao",
            "hemorragia",
            "falta_ar_grave"
        ];

        const amarelos = [
            "febre",
            "vomito",
            "diarreia",
            "falta_ar_moderada"
        ];

        let risco = "verde";

        if (temperatura >= 39 || vermelhos.includes(sintoma)) {
            risco = "vermelho";
        } else if (temperatura >= 38 || amarelos.includes(sintoma)) {
            risco = "amarelo";
        }

        const triagem = {
            id: novoId(),
            nome,
            sintoma,
            temperatura,
            alergia,
            observacao,
            risco,
            status: "aguardando_medico",
            createdAt: new Date().toISOString()
        };

        db.triagens.push(triagem);

        const paciente = db.pacientes.find(p =>
            textoSeguro(p.nome).toLowerCase() === nome.toLowerCase() &&
            p.status === "triagem"
        );

        if (paciente) {
            paciente.status = "aguardando_medico";
        }

        writeDB(db);

        res.status(201).json({
            mensagem: "Triagem salva com sucesso.",
            ...triagem
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao salvar triagem.");
    }
});

// ========================================
// LISTAR TRIAGENS
// ========================================

app.get("/triagens", (req, res) => {
    try {
        const db = readDB();

        res.json(
            db.triagens.filter(t => t.status !== "atendido")
        );

    } catch (erro) {
        tratarErro(res, erro, "Erro ao carregar triagens.");
    }
});

// ========================================
// LISTA DE MEDICAÇÕES
// ========================================

const LISTA_MEDICACOES = [
    "Dipirona",
    "Paracetamol",
    "Ibuprofeno",
    "Amoxicilina",
    "Azitromicina",
    "Loratadina",
    "Omeprazol",
    "Buscopan",
    "Dramin",
    "Soro fisiológico"
];

app.get("/lista-medicacoes", (req, res) => {
    res.json(LISTA_MEDICACOES);
});

// ========================================
// SALVAR CONSULTA
// ========================================

app.post("/consulta", (req, res) => {
    try {
        const db = readDB();

        const paciente = textoSeguro(req.body.paciente);
        const diagnostico = textoSeguro(req.body.diagnostico);
        const medicacao = textoSeguro(req.body.medicacao);
        const obs = textoSeguro(req.body.obs);

        if (!paciente || !medicacao) {
            return res.status(400).json({
                erro: "Paciente e medicação são obrigatórios."
            });
        }

        if (!LISTA_MEDICACOES.includes(medicacao)) {
            return res.status(400).json({
                erro: "A medicação selecionada não está na lista disponível."
            });
        }

        if (
            paciente.length > 150 ||
            diagnostico.length > 2000 ||
            obs.length > 3000
        ) {
            return res.status(400).json({
                erro: "Um ou mais campos ultrapassaram o tamanho permitido."
            });
        }

        const consulta = {
            id: novoId(),
            paciente,
            diagnostico,
            medicacao,
            obs,
            createdAt: new Date().toISOString()
        };

        db.consultas.push(consulta);

        // Atualiza a triagem mais recente ainda não atendida.
        const triagem = [...db.triagens].reverse().find(t =>
            textoSeguro(t.nome).toLowerCase() === paciente.toLowerCase() &&
            t.status !== "atendido"
        );

        if (triagem) {
            triagem.status = "atendido";
        }

        const registroPaciente = [...db.pacientes].reverse().find(p =>
            textoSeguro(p.nome).toLowerCase() === paciente.toLowerCase() &&
            p.status !== "atendido"
        );

        if (registroPaciente) {
            registroPaciente.status = "atendido";
        }

        writeDB(db);

        res.status(201).json({
            mensagem: "Consulta salva com sucesso.",
            consulta
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao salvar consulta.");
    }
});

// ========================================
// LISTAR MEDICAÇÕES PRESCRITAS
// ========================================

app.get("/medicacoes", (req, res) => {
    try {
        const db = readDB();
        res.json(db.consultas);

    } catch (erro) {
        tratarErro(res, erro, "Erro ao carregar medicações.");
    }
});

// ========================================
// CHAMAR PACIENTE NA TV
// ========================================

app.post("/tv/chamar", (req, res) => {
    try {
        const db = readDB();

        const paciente = textoSeguro(req.body.paciente);

        const localTipo = textoSeguro(
            req.body.localTipo,
            "GUICHÊ"
        ) || "GUICHÊ";

        const localNumero = textoSeguro(
            req.body.localNumero,
            "01"
        ) || "01";

        if (!paciente) {
            return res.status(400).json({
                erro: "Informe o nome do paciente."
            });
        }

        if (
            paciente.length > 150 ||
            localTipo.length > 50 ||
            localNumero.length > 10
        ) {
            return res.status(400).json({
                erro: "Os dados da chamada ultrapassaram o tamanho permitido."
            });
        }

        const chamada = {
            id: novoId(),
            paciente,
            localTipo,
            localNumero,
            createdAt: new Date().toISOString()
        };

        db.chamadaAtual = chamada;

        db.chamadas.unshift(chamada);

        db.chamadas = db.chamadas.slice(0, 20);

        writeDB(db);

        res.status(201).json({
            mensagem: "Chamada registrada com sucesso.",
            chamada
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao registrar chamada.");
    }
});

// ========================================
// TV: CHAMADA ATUAL E HISTÓRICO
// ========================================

app.get("/tv/chamada", (req, res) => {
    try {
        const db = readDB();

        res.set("Cache-Control", "no-store");

        res.json({
            chamada: db.chamadaAtual || null,
            historico: db.chamadas || []
        });

    } catch (erro) {
        tratarErro(res, erro, "Erro ao carregar chamadas da TV.");
    }
});

// ========================================
// ROTA NÃO ENCONTRADA
// ========================================

app.use((req, res) => {
    res.status(404).json({
        erro: "Rota não encontrada."
    });
});

// ========================================
// TRATAMENTO GLOBAL DE ERROS
// ========================================

app.use((erro, req, res, next) => {
    console.error("Erro não tratado pelo servidor:", erro);

    if (res.headersSent) {
        return next(erro);
    }

    if (erro.type === "entity.parse.failed") {
        return res.status(400).json({
            erro: "O corpo da requisição contém JSON inválido."
        });
    }

    if (erro.type === "entity.too.large") {
        return res.status(413).json({
            erro: "A requisição excedeu o tamanho permitido."
        });
    }

    res.status(500).json({
        erro: "Erro interno do servidor."
    });
});

// ========================================
// INICIAR SERVIDOR
// ========================================

const server = app.listen(PORT, HOST, () => {
    console.log("Sistema Hospitalar Sentinela iniciado.");
    console.log(`Porta: ${PORT}`);
    console.log(`Frontend: ${FRONTEND_DIR}`);
    console.log(`Banco de dados: ${DB_FILE}`);
});

server.on("error", erro => {
    console.error("Erro ao iniciar o servidor:", erro);
    process.exit(1);
});
