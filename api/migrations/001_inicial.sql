CREATE TABLE users (
  id          serial PRIMARY KEY,
  nome        text NOT NULL,
  email       text NOT NULL UNIQUE,
  senha_hash  text NOT NULL,
  role        text NOT NULL CHECK (role IN ('admin', 'viewer')),
  ativo       boolean NOT NULL DEFAULT true,
  criado_em   timestamptz NOT NULL DEFAULT now()
);

-- Placa NÃO é única de propósito: a lista de referência da Transfal traz uma placa
-- repetida (frotas 541 e 549). Divergências ficam registradas em ponto_atencao.
CREATE TABLE cavalos (
  id             serial PRIMARY KEY,
  frota          integer NOT NULL UNIQUE,
  placa          text NOT NULL,
  ativo          boolean NOT NULL DEFAULT true,
  ponto_atencao  text,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  baixado_em     timestamptz
);
CREATE INDEX cavalos_placa_idx ON cavalos (placa);

CREATE TABLE checklists (
  id             serial PRIMARY KEY,
  cavalo_id      integer NOT NULL REFERENCES cavalos (id),
  mes_ref        text NOT NULL CHECK (mes_ref ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  data_vistoria  date,
  situacao       text NOT NULL CHECK (situacao IN ('regular', 'regular_obs', 'irregular', 'sem_checklist')),
  observacao     text,
  justificativa  text,
  criado_por     integer REFERENCES users (id),
  criado_em      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT checklist_unico_por_mes UNIQUE (cavalo_id, mes_ref),
  CONSTRAINT sem_checklist_exige_justificativa
    CHECK (situacao <> 'sem_checklist' OR coalesce(btrim(justificativa), '') <> ''),
  CONSTRAINT irregular_exige_descricao
    CHECK (situacao <> 'irregular' OR coalesce(btrim(observacao), '') <> ''),
  CONSTRAINT vistoria_exige_data
    CHECK (situacao = 'sem_checklist' OR data_vistoria IS NOT NULL)
);

CREATE TABLE fotos_checklist (
  id            serial PRIMARY KEY,
  checklist_id  integer NOT NULL REFERENCES checklists (id) ON DELETE CASCADE,
  tipo          text NOT NULL CHECK (tipo IN ('dianteira', 'lateral_esq', 'lateral_dir', 'traseira', 'detalhe')),
  r2_key        text NOT NULL,
  thumb_key     text NOT NULL,
  capturada_em  timestamptz NOT NULL
);
CREATE UNIQUE INDEX fotos_checklist_padrao_unica
  ON fotos_checklist (checklist_id, tipo) WHERE tipo <> 'detalhe';
CREATE INDEX fotos_checklist_checklist_idx ON fotos_checklist (checklist_id);

CREATE SEQUENCE os_numero_seq;

CREATE TABLE ordens_servico (
  id             serial PRIMARY KEY,
  numero         integer NOT NULL UNIQUE DEFAULT nextval('os_numero_seq'),
  cavalo_id      integer NOT NULL REFERENCES cavalos (id),
  checklist_id   integer REFERENCES checklists (id),
  descricao      text NOT NULL CHECK (btrim(descricao) <> ''),
  valor          numeric(12, 2) CHECK (valor IS NULL OR valor >= 0),
  status         text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'aguardando_peca', 'concluida')),
  aberta_em      timestamptz NOT NULL DEFAULT now(),
  concluida_em   timestamptz,
  criado_por     integer REFERENCES users (id),
  -- identificador gerado no celular: reenvio da fila offline não duplica a OS
  chave_cliente  text UNIQUE,
  CONSTRAINT concluida_exige_valor_e_data
    CHECK (status <> 'concluida' OR (valor IS NOT NULL AND concluida_em IS NOT NULL))
);
CREATE INDEX ordens_servico_cavalo_idx ON ordens_servico (cavalo_id);
CREATE INDEX ordens_servico_status_idx ON ordens_servico (status);

CREATE TABLE fotos_os (
  id         serial PRIMARY KEY,
  os_id      integer NOT NULL REFERENCES ordens_servico (id) ON DELETE CASCADE,
  momento    text NOT NULL CHECK (momento IN ('antes', 'depois')),
  r2_key     text NOT NULL,
  thumb_key  text NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (os_id, r2_key)
);
