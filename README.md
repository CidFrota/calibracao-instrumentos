# Calibração de Instrumentos (IFCE)

Trabalho final de Programação Avançada (IFCE), proposta 18. Backend em FastAPI com SQLite (módulo `sqlite3` do Python), frontend em React com Vite. 
A aplicação roda com Docker.

## O que a aplicação faz
- CRUD de instrumentos (tag, descrição, fabricante, periodicidade em meses).
- CRUD de calibrações (data, validade, laboratório, resultado). Um instrumento tem várias calibrações (1:N).
- Envio e download do certificado de calibração em PDF.
- Situação de cada instrumento: "Em dia" se a validade da calibração mais recente ainda não passou; caso contrário "Vencida" (inclui instrumento sem calibração).
- Gráfico de barras com a quantidade de instrumentos em dia e vencidos.
- Botão "Carregar dados de exemplo": cria 6 instrumentos usando nomes de empresas da API pública JSONPlaceholder.

## Como rodar
Use [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado e aberto.

1. Baixe ou clone este repositório e abra um terminal na pasta dele.
2. Rode:
```
docker compose up
```
3. Espere aparecer `Application startup complete` (a primeira vez demora mais) e abra http://localhost:5173.

A documentação automática da API fica em http://localhost:8000/docs.

Para encerrar, use `Ctrl+C` no terminal. Os dados ficam em `backend/dados.db` e os PDFs em `backend/uploads/`; para começar do zero, encerre e apague `backend/dados.db`.

Se as portas 8000 ou 5173 estiverem ocupadas, feche o programa que as usa antes de rodar.

## Rotas da API
| Método | Rota | Função |
|---|---|---|
| GET, POST | /instrumentos | listar, criar |
| GET, PUT, DELETE | /instrumentos/{id} | consultar, atualizar, excluir (apaga também as calibrações) |
| GET, POST | /calibracoes | listar, criar |
| GET, PUT, DELETE | /calibracoes/{id} | consultar, atualizar, excluir |
| POST, GET | /calibracoes/{id}/arquivo | enviar (corpo é o próprio PDF, `Content-Type: application/pdf`) e baixar o certificado |

## Arquivos
- `compose.yaml`: sobe o backend e o frontend.
- `backend/main.py`: tabelas, validações e rotas.
- `frontend/src/App.jsx`: tela, chamadas à API, situação e dados de exemplo.
- `frontend/index.html`: página e estilos.
