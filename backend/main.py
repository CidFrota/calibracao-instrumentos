import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

BANCO = "dados.db"
PASTA_UPLOADS = "uploads"
TABELAS = {"instrumentos": "instrumento", "calibracoes": "calibracao"}
Recurso = Literal["instrumentos", "calibracoes"]


class Instrumento(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    tag: str = Field(min_length=1)
    descricao: str = Field(min_length=1)
    fabricante: Optional[str] = None
    periodicidade_meses: int = Field(gt=0)


class Calibracao(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    data: date
    data_validade: date
    laboratorio: str = Field(min_length=1)
    resultado: Literal["aprovado", "reprovado"]
    instrumento_id: int


@contextmanager
def banco():
    conexao = sqlite3.connect(BANCO)
    conexao.row_factory = sqlite3.Row
    try:
        with conexao:  # commit se der certo, rollback se der erro
            yield conexao
    finally:
        conexao.close()


os.makedirs(PASTA_UPLOADS, exist_ok=True)
with banco() as con:
    con.execute("""CREATE TABLE IF NOT EXISTS instrumento (
        id INTEGER PRIMARY KEY, tag TEXT NOT NULL, descricao TEXT NOT NULL,
        fabricante TEXT, periodicidade_meses INTEGER NOT NULL)""")
    con.execute("""CREATE TABLE IF NOT EXISTS calibracao (
        id INTEGER PRIMARY KEY, data DATE NOT NULL, data_validade DATE NOT NULL,
        laboratorio TEXT NOT NULL, resultado TEXT NOT NULL,
        instrumento_id INTEGER NOT NULL, certificado_pdf TEXT)""")

app = FastAPI(title="Calibração de Instrumentos")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def buscar(con, recurso, id):
    linha = con.execute(f"SELECT * FROM {TABELAS[recurso]} WHERE id = ?", (id,)).fetchone()
    if linha is None:
        raise HTTPException(404, "Registro não encontrado")
    return dict(linha)


def gravar(con, recurso, dados, id):
    # os nomes de tabela e coluna vêm do código; os valores vão como parâmetros
    colunas = list(dados)
    if id is None:
        marcas = ", ".join("?" * len(colunas))
        sql = f"INSERT INTO {TABELAS[recurso]} ({', '.join(colunas)}) VALUES ({marcas})"
        id = con.execute(sql, list(dados.values())).lastrowid
    else:
        buscar(con, recurso, id)
        campos = ", ".join(f"{coluna} = ?" for coluna in colunas)
        con.execute(f"UPDATE {TABELAS[recurso]} SET {campos} WHERE id = ?", [*dados.values(), id])
    return buscar(con, recurso, id)


@app.get("/{recurso}")
def listar(recurso: Recurso):
    ordem = "tag" if recurso == "instrumentos" else "data DESC"
    with banco() as con:
        return [dict(linha) for linha in con.execute(f"SELECT * FROM {TABELAS[recurso]} ORDER BY {ordem}")]


@app.get("/{recurso}/{id}")
def obter(recurso: Recurso, id: int):
    with banco() as con:
        return buscar(con, recurso, id)


@app.post("/instrumentos", status_code=201)
@app.put("/instrumentos/{id}")
def salvar_instrumento(dados: Instrumento, id: Optional[int] = None):
    with banco() as con:
        con.execute("BEGIN IMMEDIATE")  # trava a escrita para a tag não repetir
        if con.execute("SELECT 1 FROM instrumento WHERE tag = ? AND id IS NOT ?", (dados.tag, id)).fetchone():
            raise HTTPException(409, "Já existe um instrumento com essa tag")
        return gravar(con, "instrumentos", dados.model_dump(), id)


@app.post("/calibracoes", status_code=201)
@app.put("/calibracoes/{id}")
def salvar_calibracao(dados: Calibracao, id: Optional[int] = None):
    if dados.data_validade <= dados.data:
        raise HTTPException(422, "A validade deve ser posterior à data da calibração")
    with banco() as con:
        con.execute("BEGIN IMMEDIATE")  # o instrumento não pode sumir antes de gravar
        buscar(con, "instrumentos", dados.instrumento_id)
        return gravar(con, "calibracoes", dados.model_dump(mode="json"), id)


@app.delete("/{recurso}/{id}", status_code=204)
def excluir(recurso: Recurso, id: int):
    filtro = "instrumento_id = ?" if recurso == "instrumentos" else "id = ?"
    with banco() as con:
        con.execute("BEGIN IMMEDIATE")
        buscar(con, recurso, id)
        arquivos = con.execute(f"SELECT certificado_pdf FROM calibracao WHERE {filtro}", (id,)).fetchall()
        con.execute(f"DELETE FROM calibracao WHERE {filtro}", (id,))
        if recurso == "instrumentos":
            con.execute("DELETE FROM instrumento WHERE id = ?", (id,))
    # os PDFs só são apagados depois que o banco confirmou
    for (nome,) in arquivos:
        if nome and os.path.exists(os.path.join(PASTA_UPLOADS, nome)):
            os.remove(os.path.join(PASTA_UPLOADS, nome))


@app.post("/calibracoes/{id}/arquivo")
async def enviar_certificado(id: int, pedido: Request):
    conteudo = await pedido.body()
    # exigir o Content-Type impede que outro site envie arquivos (o CORS bloqueia)
    if pedido.headers.get("content-type") != "application/pdf" or not conteudo.startswith(b"%PDF-"):
        raise HTTPException(400, "Envie um arquivo PDF")
    nome = uuid.uuid4().hex + ".pdf"
    with banco() as con:
        antigo = buscar(con, "calibracoes", id)["certificado_pdf"]
        with open(os.path.join(PASTA_UPLOADS, nome), "wb") as destino:
            destino.write(conteudo)
        calibracao = gravar(con, "calibracoes", {"certificado_pdf": nome}, id)
    if antigo and os.path.exists(os.path.join(PASTA_UPLOADS, antigo)):
        os.remove(os.path.join(PASTA_UPLOADS, antigo))
    return calibracao


@app.get("/calibracoes/{id}/arquivo")
def baixar_certificado(id: int):
    with banco() as con:
        nome = buscar(con, "calibracoes", id)["certificado_pdf"]
    if not nome or not os.path.exists(os.path.join(PASTA_UPLOADS, nome)):
        raise HTTPException(404, "Esta calibração não possui certificado")
    return FileResponse(
        os.path.join(PASTA_UPLOADS, nome), media_type="application/pdf", filename=f"certificado-{id}.pdf"
    )
