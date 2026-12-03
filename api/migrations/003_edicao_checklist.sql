-- Correção de checklist já enviado: fica registrado quem alterou e quando.
ALTER TABLE checklists
  ADD COLUMN editado_em  timestamptz,
  ADD COLUMN editado_por integer REFERENCES users (id);
