import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

const API = "http://localhost:8000";
const hoje = (diasAtras = 0) => new Date(Date.now() - diasAtras * 86400000).toLocaleDateString("en-CA");
const br = (data) => (data ? data.split("-").reverse().join("/") : "—");

async function api(caminho, method = "GET", dados) {
  const pdf = dados instanceof File;
  const resposta = await fetch(API + caminho, {
    method,
    headers: dados && { "Content-Type": pdf ? "application/pdf" : "application/json" },
    body: pdf ? dados : dados && JSON.stringify(dados),
  }).catch(() => {
    throw new Error("Não foi possível conectar à API");
  });
  if (resposta.status === 204) return null;
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new Error(typeof corpo.detail === "string" ? corpo.detail : "Dados inválidos: confira os campos");
  }
  return corpo;
}

// [nome, descrição, meses, calibrações: [dias atrás, dias de validade, resultado]]
const EXEMPLOS = [
  ["PT-101", "Transmissor de pressão 0–10 bar", 12, [[60, 365, "aprovado"]]],
  ["TT-200", "Termopar tipo K", 6, [[400, 180, "aprovado"]]],
  ["FT-300", "Medidor de vazão", 3, [[20, 90, "aprovado"]]],
  ["LT-400", "Transmissor de nível", 12, []],
  ["AT-500", "Analisador de pH", 12, [[500, 365, "reprovado"], [30, 365, "aprovado"]]],
  ["PH-600", "Manômetro de processo", 6, [[250, 180, "aprovado"]]],
];

function App() {
  const [instrumentos, setInstrumentos] = useState([]);
  const [calibracoes, setCalibracoes] = useState([]);
  const [selecionadoId, setSelecionadoId] = useState(null);
  const [instrumento, setInstrumento] = useState(null); // em edição
  const [calibracao, setCalibracao] = useState(null); // em edição
  const [erro, setErro] = useState("");

  // roda a ação, recarrega as listas (mesmo se falhar) e mostra o erro
  async function executar(acao = () => {}) {
    let mensagem = "";
    try {
      await acao();
    } catch (e) {
      mensagem = e.message;
    }
    try {
      setInstrumentos(await api("/instrumentos"));
      setCalibracoes(await api("/calibracoes"));
    } catch (e) {
      mensagem ||= e.message;
    }
    setErro(mensagem);
  }

  useEffect(() => {
    executar();
  }, []);

  function salvar(evento, recurso, editado, extra) {
    evento.preventDefault();
    const formulario = evento.target;
    const dados = { ...Object.fromEntries(new FormData(formulario)), ...extra };
    executar(async () => {
      await api(editado ? `/${recurso}/${editado.id}` : `/${recurso}`, editado ? "PUT" : "POST", dados);
      formulario.reset();
      (recurso === "instrumentos" ? setInstrumento : setCalibracao)(null);
    });
  }

  function excluir(recurso, id, pergunta) {
    if (!window.confirm(pergunta)) return;
    executar(async () => {
      await api(`/${recurso}/${id}`, "DELETE");
      if (recurso === "instrumentos") setInstrumento(null);
      setCalibracao(null);
    });
  }

  function carregarExemplo() {
    executar(async () => {
      const usuarios = await (await fetch("https://jsonplaceholder.typicode.com/users")).json();
      for (const [i, [tag, descricao, meses, lista]] of EXEMPLOS.entries()) {
        if (instrumentos.some((existente) => existente.tag === tag)) continue;
        const { id } = await api("/instrumentos", "POST", {
          tag, descricao, periodicidade_meses: meses, fabricante: usuarios[i].company.name,
        });
        for (const [diasAtras, validade, resultado] of lista) {
          await api("/calibracoes", "POST", {
            data: hoje(diasAtras), data_validade: hoje(diasAtras - validade), resultado,
            laboratorio: usuarios[i + 3].company.name, instrumento_id: id,
          });
        }
      }
    });
  }

  // a situação vem da calibração mais recente (a API já devolve da mais nova para a mais antiga)
  const linhas = instrumentos.map((item) => {
    const ultima = calibracoes.find((c) => c.instrumento_id === item.id);
    const emDia = Boolean(ultima) && ultima.data_validade >= hoje();
    const texto = !ultima ? "Sem calibração" : emDia ? "Em dia" : "Vencida";
    return { ...item, emDia, texto, validade: ultima?.data_validade };
  });
  const emDia = linhas.filter((linha) => linha.emDia).length;
  const selecionado = instrumentos.find((i) => i.id === selecionadoId);
  const doSelecionado = calibracoes.filter((c) => c.instrumento_id === selecionadoId);

  return (
    <main>
      <h1>IFCE · Calibração de instrumentos</h1>
      {erro && <p className="erro" role="alert">{erro}</p>}

      <section>
        <h2>Situação das calibrações</h2>
        {[["Em dia", emDia], ["Vencida", linhas.length - emDia]].map(([nome, quantidade]) => (
          <label key={nome} className="barra">
            {nome}: {quantidade}
            <meter max={linhas.length || 1} value={quantidade} />
          </label>
        ))}
      </section>

      <section>
        <h2>Instrumentos</h2>
        <button className="secundario" onClick={carregarExemplo}>Carregar dados de exemplo</button>
        {linhas.length === 0 ? <p>Nenhum instrumento cadastrado.</p> : (
          <table>
            <thead>
              <tr><th>Tag</th><th>Descrição</th><th>Situação</th><th>Validade</th><th></th></tr>
            </thead>
            <tbody>
              {linhas.map((linha) => (
                <tr key={linha.id} className={linha.id === selecionadoId ? "selecionada" : ""}>
                  <td>{linha.tag}</td>
                  <td>{linha.descricao}</td>
                  <td className={linha.emDia ? "em-dia" : "vencida"}>{linha.texto}</td>
                  <td>{br(linha.validade)}</td>
                  <td className="acoes">
                    <button onClick={() => { setSelecionadoId(linha.id); setCalibracao(null); }}>Calibrações</button>
                    <button className="secundario" onClick={() => setInstrumento(linha)}>Editar</button>
                    <button className="secundario" onClick={() => excluir("instrumentos", linha.id, `Excluir ${linha.tag} e todas as suas calibrações?`)}>Excluir</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <form key={instrumento?.id ?? "novo"} className="formulario" onSubmit={(e) => salvar(e, "instrumentos", instrumento)}>
          <h3>{instrumento ? "Editar instrumento" : "Novo instrumento"}</h3>
          <label>Tag<input name="tag" defaultValue={instrumento?.tag} placeholder="PT-101" required /></label>
          <label>Descrição<input name="descricao" defaultValue={instrumento?.descricao} required /></label>
          <label>Fabricante (opcional)<input name="fabricante" defaultValue={instrumento?.fabricante ?? ""} /></label>
          <label>Periodicidade (meses)<input name="periodicidade_meses" type="number" min="1" defaultValue={instrumento?.periodicidade_meses} required /></label>
          <div className="acoes">
            <button>Salvar</button>
            {instrumento && <button type="button" className="secundario" onClick={() => setInstrumento(null)}>Cancelar</button>}
          </div>
        </form>
      </section>

      <section>
        <h2>{selecionado ? `Calibrações de ${selecionado.tag}` : "Calibrações"}</h2>
        {!selecionado ? <p>Selecione um instrumento para ver e registrar calibrações.</p> : (
          <>
            {doSelecionado.length === 0 ? <p>Nenhuma calibração registrada.</p> : (
              <table>
                <thead>
                  <tr><th>Data</th><th>Validade</th><th>Laboratório</th><th>Resultado</th><th>Certificado (PDF)</th><th></th></tr>
                </thead>
                <tbody>
                  {doSelecionado.map((c) => (
                    <tr key={c.id}>
                      <td>{br(c.data)}</td>
                      <td>{br(c.data_validade)}</td>
                      <td>{c.laboratorio}</td>
                      <td>{c.resultado}</td>
                      <td>
                        {c.certificado_pdf && <a href={`${API}/calibracoes/${c.id}/arquivo`} target="_blank" rel="noreferrer">Baixar</a>}
                        <input
                          type="file"
                          accept=".pdf"
                          aria-label={`Certificado da calibração ${c.id}`}
                          onChange={(e) => {
                            const arquivo = e.target.files[0];
                            e.target.value = ""; // permite escolher o mesmo arquivo de novo
                            if (arquivo) executar(() => api(`/calibracoes/${c.id}/arquivo`, "POST", arquivo));
                          }}
                        />
                      </td>
                      <td className="acoes">
                        <button className="secundario" onClick={() => setCalibracao(c)}>Editar</button>
                        <button className="secundario" onClick={() => excluir("calibracoes", c.id, "Excluir esta calibração?")}>Excluir</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <form key={`${selecionado.id}-${calibracao?.id}`} className="formulario" onSubmit={(e) => salvar(e, "calibracoes", calibracao, { instrumento_id: selecionado.id })}>
              <h3>{calibracao ? "Editar calibração" : `Nova calibração de ${selecionado.tag}`}</h3>
              <label>Data da calibração<input name="data" type="date" defaultValue={calibracao?.data} required /></label>
              <label>Validade<input name="data_validade" type="date" defaultValue={calibracao?.data_validade} required /></label>
              <label>Laboratório<input name="laboratorio" defaultValue={calibracao?.laboratorio} required /></label>
              <label>
                Resultado
                <select name="resultado" defaultValue={calibracao?.resultado}>
                  <option value="aprovado">Aprovado</option>
                  <option value="reprovado">Reprovado</option>
                </select>
              </label>
              <div className="acoes">
                <button>Salvar</button>
                {calibracao && <button type="button" className="secundario" onClick={() => setCalibracao(null)}>Cancelar</button>}
              </div>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
