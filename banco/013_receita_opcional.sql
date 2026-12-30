-- Serviço hospitalar e exame laboratorial: a falta da receita deixa de ser pendência e vira aviso.
create or replace function privado.pendencias_despesa(d public.despesas, r public.receitas, p public.pessoas) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  f text[] := '{}';
  direta boolean := d.categoria in ('Consulta médica','Psicoterapia');
  copart boolean := d.categoria = 'Coparticipação';
  -- a norma só exige a nota fiscal (Ato 046/2021-P, art. 14-A, II): guia ou requisição é opcional
  opcional boolean := d.categoria in ('Serviço hospitalar','Exame laboratorial');
  dif int;
begin
  if d.situacao = 'Não pedir' then return f; end if;

  if d.pessoa_id is null then f := f || 'Informar o beneficiário'::text;
  elsif p.id is not null and p.salus = 'nao' then
    f := f || ('Falta informar na ficha de ' || p.nome || ' se é titular ou dependente no Salus'); end if;
  if d.valor is null then f := f || 'Falta o valor pago'::text; end if;
  if coalesce(btrim(d.fornecedor),'') = '' then f := f || 'Falta quem emitiu o documento'::text; end if;

  if d.data_despesa is null then f := f || 'Falta a data do documento fiscal'::text;
  else
    if d.data_despesa > privado.hoje() then f := f || 'Data do documento fiscal no futuro'::text; end if;
    if direta and d.data_despesa < date '2026-10-01' then
      f := f || 'Consulta e psicoterapia só são reembolsadas a partir de outubro/2026'::text; end if;
    if d.categoria = 'Medicamento' and d.data_despesa < date '2025-05-01' then
      f := f || 'Medicamento só é reembolsado a partir de maio/2025'::text; end if;
    if d.situacao = 'A enviar' and privado.hoje() > privado.prazo_salus(d.data_despesa) then
      f := f || ('Prazo encerrado em ' || to_char(privado.prazo_salus(d.data_despesa),'DD/MM/YYYY')); end if;
  end if;

  -- documento fiscal
  if copart then
    if d.comprovante_arquivo is null then f := f || 'Anexar o boleto ou extrato com o valor discriminado'::text; end if;
    if d.pagamento_arquivo is null and d.comprovante_tipo is distinct from 'Nota fiscal' then
      f := f || 'Anexar o comprovante de pagamento'::text; end if;
  else
    if d.comprovante_tipo is null then
      f := f || (case when direta then 'Informar o documento: nota fiscal ou Receita Saúde' else 'Falta a nota fiscal' end);
    elsif direta and d.comprovante_tipo = 'Boleto ou extrato' then
      f := f || 'Só vale nota fiscal ou Receita Saúde'::text;
    elsif not direta and d.comprovante_tipo <> 'Nota fiscal' then
      f := f || 'Só vale nota fiscal'::text; end if;
    if coalesce(btrim(d.comprovante_numero),'') = '' then f := f || 'Falta o número do documento fiscal'::text; end if;
    if d.comprovante_arquivo is null then f := f || 'Anexar o documento fiscal'::text; end if;
    if not d.cpf_ok then f := f || 'Conferir o CPF do beneficiário no documento fiscal'::text; end if;
    if direta and not d.servico_ok then f := f || 'Conferir se o documento especifica o serviço prestado'::text; end if;
  end if;
  if not d.requisitos_ok then
    f := f || (case when d.categoria = 'Medicamento'
      then 'Confirmar: registro na Anvisa, comprado no Brasil, sem fim estético e não pago pelo plano'
      when copart then 'Confirmar: plano incluído no auxílio-saúde e sem fim estético'
      else 'Confirmar: feito no Brasil, sem fim estético e não pago pelo plano' end); end if;

  -- receita ou requisição (consulta, psicoterapia, coparticipação, serviço hospitalar e exame não exigem)
  if opcional then
    if r.id is not null and r.pessoa_id is distinct from d.pessoa_id then f := f || 'Receita e nota são de pessoas diferentes'::text; end if;
  elsif not direta and not copart then
    if d.receita_id is null then f := f || 'Falta a receita ou requisição'::text;
    elsif r.id is not null then
      f := f || privado.pendencias_receita(r);
      if r.pessoa_id is distinct from d.pessoa_id then f := f || 'Receita e nota são de pessoas diferentes'::text; end if;
      if r.data_emissao is not null and d.data_despesa is not null then
        dif := d.data_despesa - r.data_emissao;
        if dif < 0 then f := f || 'Nota fiscal anterior à receita'::text;
        elsif d.categoria = 'Medicamento' and dif > 30 then
          if not r.uso_continuo then f := f || ('Nota emitida ' || dif || ' dias após a receita (máximo 30)');
          elsif r.data_emissao < (d.data_despesa - interval '12 months')::date then
            f := f || 'Receita de uso contínuo com mais de 12 meses na data da nota'::text; end if;
        end if;
      end if;
    end if;
    if d.categoria = 'Medicamento' and not d.exclusiva_ok then
      f := f || 'Conferir se a nota tem só os medicamentos da receita'::text; end if;
  end if;
  return f;
end $$;

create or replace function privado.avisos_despesa(d public.despesas, r public.receitas) returns text[] language plpgsql stable set search_path = '' as $$
declare a text[] := '{}';
begin
  if d.situacao = 'Não pedir' then return a; end if;
  if d.categoria = 'Vacina' then a := a || 'As normas do TJRS não citam vacinas: confirme com o SASS, (51) 3210-6900, em que tipo de despesa lançar'::text; end if;
  if d.categoria = 'Procedimento ambulatorial' then a := a || 'As normas falam em "serviços hospitalares": confirme o enquadramento com o SASS, (51) 3210-6900'::text; end if;
  if d.categoria in ('Serviço hospitalar','Exame laboratorial') and d.receita_id is null and d.situacao in ('A enviar','Enviada','Devolvida') then
    a := a || 'A norma pede só a nota fiscal. Se tiver a guia ou a requisição, guarde junto, para o caso de pedirem'::text; end if;
  if d.receita_id is not null and r.id is null then a := a || 'A receita não foi compartilhada com você'::text; end if;
  if d.categoria = 'Vacina' and r.data_emissao is not null and d.data_despesa - r.data_emissao > 30 then
    a := a || 'Nota mais de 30 dias depois da receita'::text; end if;
  return a;
end $$;
