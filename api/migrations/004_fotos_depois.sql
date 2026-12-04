-- Dados primeiro, fotos depois: o checklist (e a OS) é registrado assim que há sinal e as
-- fotos chegam em seguida. fotos_esperadas guarda quantas fotos o aparelho ainda vai mandar;
-- "fotos pendentes" é derivado (esperadas > fotos gravadas). NULL = checklist completo.
ALTER TABLE checklists ADD COLUMN fotos_esperadas integer CHECK (fotos_esperadas IS NULL OR fotos_esperadas BETWEEN 1 AND 13);
