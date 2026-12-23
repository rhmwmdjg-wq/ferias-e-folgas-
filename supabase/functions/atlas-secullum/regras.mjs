// Regras puras da integração (sem rede), testadas em testes/secullum.test.js.
export const digitos = (v) => String(v ?? "").replace(/\D/g, "");
const doc = (v) => { const d = digitos(v); return d && !/^0+$/.test(d) ? d.padStart(11, "0") : ""; };

/** Lê um campo sem depender de maiúsculas (a API responde "Id" ou "id"). */
export function campo(o, nome) {
  if (!o || typeof o !== "object") return undefined;
  const k = Object.keys(o).find((x) => x.toLowerCase() === nome.toLowerCase());
  return k === undefined ? undefined : o[k];
}
export function dataIso(v) {
  const s = String(v ?? "");
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return m[1] === "0001" ? null : `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
export function horaMin(v) {
  const m = /(?:^|T|\s)(\d{1,2}):(\d{2})/.exec(String(v ?? ""));
  return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, "0") + ":" + m[2] : null;
}
/** Período válido: datas reais, em ordem, no máximo 31 dias. */
export function periodoOk(a, b) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(a || "") || !re.test(b || "")) return false;
  const x = Date.parse(a + "T00:00:00Z"), y = Date.parse(b + "T00:00:00Z");
  if (isNaN(x) || isNaN(y) || new Date(x).toISOString().slice(0, 10) !== a || new Date(y).toISOString().slice(0, 10) !== b) return false;
  return y >= x && (y - x) / 86400000 <= 30;
}
/** Índice CPF/PIS -> servidor do Atlas. Documento repetido é descartado, para nunca ligar à pessoa errada. */
export function indice(servidores) {
  const cpf = new Map(), pis = new Map();
  const por = (m, k, id) => { if (k) m.set(k, m.has(k) && m.get(k) !== id ? null : id); };
  servidores.forEach((s) => { por(cpf, doc(s.cpf), String(s.id)); por(pis, doc(s.pis), String(s.id)); });
  return (c, p) => { const k = doc(c); if (k && cpf.has(k)) return cpf.get(k); return pis.get(doc(p)) || null; };
}
/** Data de hoje em Brasília (AAAA-MM-DD). */
export const hojeBrasilia = (d = new Date()) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);
const minutos = (v) => { const h = horaMin(v); return h ? +h.slice(0, 2) * 60 + +h.slice(3) : null; };
/** Horários do Secullum. Escalas, plantões e noturnos ficam marcados e não são avaliados. */
export function horarios(lista) {
  return lista.map((h) => {
    const numero = Number(campo(h, "Numero")), descricao = String(campo(h, "Descricao") ?? "").slice(0, 80), dias = {};
    let estranho = false;
    (campo(h, "Dias") || []).forEach((d) => {
      const n = Number(campo(d, "DiaSemana"));
      if (!Number.isInteger(n) || n < 0 || n > 6 || dias[n]) { estranho = true; return; }
      const e1 = minutos(campo(d, "Entrada1")), s1 = minutos(campo(d, "Saida1")), e2 = minutos(campo(d, "Entrada2")), s2 = minutos(campo(d, "Saida2"));
      const folga = Number(campo(d, "TipoDia") ?? 0) !== 0 || campo(d, "Neutro") === true;
      dias[n] = folga || e1 === null ? { e1: null } : { e1, s1, e2, s2, livre: campo(d, "AlmocoLivre") === true };
      const seq = [e1, s1, e2, s2].filter((x) => x !== null);
      if (!folga && seq.some((x, i) => i && x <= seq[i - 1])) estranho = true;   // vira a noite
    });
    const escala = estranho || Object.keys(dias).length !== 7 || /\d+\s*X\s*\d+|ESCALA|PLANTON|SOBREAVISO|NOTURN|VIGIA|MENSAL/i.test(descricao);
    return { id: Number(campo(h, "Id")) || null, numero, descricao, escala, dias };
  }).filter((h) => Number.isInteger(h.numero));
}
export function vinculos(funcionarios, achar, hor = []) {
  const r = new Map();
  funcionarios.forEach((f) => {
    const id = achar(campo(f, "Cpf"), campo(f, "NumeroPis")); if (!id) return;
    const texto = (n, obj) => { const o = campo(f, obj); return String(campo(f, n) ?? campo(o, "Descricao") ?? "").slice(0, 120); };
    const o = campo(f, "Horario"), hid = Number(campo(f, "HorarioId") ?? campo(o, "Id"));
    const num = campo(f, "HorarioNumero") ?? campo(o, "Numero") ?? hor.find((h) => h.id && h.id === hid)?.numero;
    const horario = num !== undefined && num !== null && hor.some((h) => h.numero === Number(num)) ? Number(num) : null;
    const novo = { srvId: id, horario, departamento: texto("DepartamentoDescricao", "Departamento"), funcao: texto("FuncaoDescricao", "Funcao"), demissao: dataIso(campo(f, "Demissao")) };
    const atual = r.get(id);
    if (!atual || (atual.demissao && !novo.demissao)) r.set(id, novo);   // vale o contrato ativo
  });
  return [...r.values()];
}
export function batidas(fonte, achar) {
  const r = new Map(); let ignoradas = 0, semServidor = 0;
  fonte.forEach((b) => {
    const srvId = achar(campo(b, "FuncionarioCpf"), campo(b, "FuncionarioPis"));
    if (!srvId) { semServidor++; return; }
    const id = Number(campo(b, "Id")), data = dataIso(campo(b, "Data")), hora = horaMin(campo(b, "Hora"));
    if (!Number.isSafeInteger(id) || id <= 0 || !data || !hora) { ignoradas++; return; }
    const n = (v) => (v === undefined || v === null || v === "" || !Number.isInteger(Number(v)) ? null : Number(v));
    r.set(id, { id, srvId, data, hora, tipo: n(campo(b, "Tipo")), origem: n(campo(b, "Origem")) });
  });
  return { linhas: [...r.values()], ignoradas, semServidor };
}
export function afastamentos(lista, achar) {
  const r = new Map();
  lista.forEach((a) => {
    const srvId = achar(campo(a, "Cpf"), campo(a, "NumeroPis"));
    const inicio = dataIso(campo(a, "Inicio")), fim = dataIso(campo(a, "Fim"));
    if (!srvId || !inicio || !fim) return;
    const l = { srvId, inicio, fim, justificativa: String(campo(a, "JustificativaNome") ?? "").slice(0, 20) };
    r.set(Object.values(l).join("|"), l);
  });
  return [...r.values()];
}
