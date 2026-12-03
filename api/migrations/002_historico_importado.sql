-- Histórico anterior ao sistema (PDFs/Word de 2026) entra marcado como 'importado'.
-- OS antigas não tinham valor registrado: só para elas a conclusão sem valor é aceita.
ALTER TABLE checklists
  ADD COLUMN origem text NOT NULL DEFAULT 'app' CHECK (origem IN ('app', 'importado'));

ALTER TABLE ordens_servico
  ADD COLUMN origem text NOT NULL DEFAULT 'app' CHECK (origem IN ('app', 'importado'));

ALTER TABLE ordens_servico DROP CONSTRAINT concluida_exige_valor_e_data;
ALTER TABLE ordens_servico ADD CONSTRAINT concluida_exige_valor_e_data
  CHECK (status <> 'concluida'
         OR (concluida_em IS NOT NULL AND (valor IS NOT NULL OR origem = 'importado')));
