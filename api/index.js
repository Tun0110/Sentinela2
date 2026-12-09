const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cors = require("cors");

const app = express();

app.use(express.json());
app.use(cors());

app.use(express.static(path.join(__dirname, "../frontend")));

const DB_FILE = path.join(__dirname, "db.json");

function getDefaultDB() {
  return {
    usuarios: [],
    pacientes: [],
    triagens: [],
    consultas: []
  };
}

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    return getDefaultDB();
  }

  try {
    const content = fs.readFileSync(DB_FILE, "utf8").trim();
    if (!content) {
      return getDefaultDB();
    }

    const parsed = JSON.parse(content);
    return {
      usuarios: Array.isArray(parsed.usuarios) ? parsed.usuarios : [],
      pacientes: Array.isArray(parsed.pacientes) ? parsed.pacientes : [],
      triagens: Array.isArray(parsed.triagens) ? parsed.triagens : [],
      consultas: Array.isArray(parsed.consultas) ? parsed.consultas : []
    };
  } catch (err) {
    return getDefaultDB();
  }
}

function writeDB(data) {
  const tempFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tempFile, DB_FILE);
}

// LOGIN
app.post("/login", (req, res) => {
  const { usuario, senha } = req.body || {};

  if (!usuario || !senha) {
    return res.status(400).json({
      erro: "Usuário e senha são obrigatórios"
    });
  }

  const db = readDB();

  const user = db.usuarios.find(u =>
    u.usuario === usuario &&
    u.senha === senha
  );

  if (!user) {
    return res.status(401).json({
      erro: "Login inválido"
    });
  }

  const { senha: _, ...userSemSenha } = user;
  res.json(userSemSenha);
});

// ATENDIMENTO
app.post("/atendimento", (req, res) => {
  const { nome, cpf, tipo } = req.body || {};

  if (!nome || !cpf) {
    return res.status(400).json({
      erro: "Nome e CPF são obrigatórios"
    });
  }

  const db = readDB();

  const paciente = {
    id: crypto.randomUUID(),
    nome,
    cpf,
    tipo,
    status: "triagem",
    createdAt: new Date()
  };

  db.pacientes.push(paciente);
  writeDB(db);

  res.json(paciente);
});

// TRIAGEM
app.post("/triagem", (req, res) => {
  const { nome, sintoma, temperatura, alergia, observacao } = req.body || {};

  if (!nome || !sintoma) {
    return res.status(400).json({
      erro: "Nome e sintoma são obrigatórios"
    });
  }

  const db = readDB();

  let risco = req.body.risco;
  const tempNum = Number(temperatura);

  if (!Number.isNaN(tempNum) && temperatura !== "" && temperatura !== null && temperatura !== undefined) {
    if (tempNum >= 39) {
      risco = "vermelho";
    } else if (tempNum >= 38) {
      risco = "amarelo";
    } else if (!risco) {
      risco = "verde";
    }
  } else if (!risco) {
    risco = "verde";
  }

  const triagem = {
    id: crypto.randomUUID(),
    nome,
    sintoma,
    temperatura: Number.isNaN(tempNum) ? temperatura : tempNum,
    alergia,
    observacao,
    risco,
    status: "aguardando_medico",
    createdAt: new Date()
  };

  db.triagens.push(triagem);
  writeDB(db);

  res.json(triagem);
});

// LISTAR TRIAGENS
app.get("/triagens", (req, res) => {
  const db = readDB();
  res.json(db.triagens);
});

// IMPLEMENTADO: rota com lista fixa de medicações
app.get("/lista-medicacoes", (req, res) => {
  res.json([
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
  ]);
});

// CONSULTA
app.post("/consulta", (req, res) => {
  const { paciente, diagnostico, medicacao, obs } = req.body || {};

  if (!paciente || !diagnostico) {
    return res.status(400).json({
      erro: "Paciente e diagnóstico são obrigatórios"
    });
  }

  const db = readDB();

  const consulta = {
    id: crypto.randomUUID(),
    paciente,
    diagnostico,
    medicacao,
    obs,
    createdAt: new Date()
  };

  db.consultas.push(consulta);
  writeDB(db);

  res.json(consulta);
});

// MEDICAÇÕES
app.get("/medicacoes", (req, res) => {
  const db = readDB();
  res.json(db.consultas);
});

// START
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
  });
}

module.exports = app;