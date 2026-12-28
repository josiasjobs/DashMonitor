-- =====================================================================
-- DashMonitor - Esquema PostgreSQL
-- Hierarquia: local -> edifício -> dispositivo (CLP LOGO!) -> ponto (I1..I8 / Q1..Q4)
-- Este script é idempotente: é executado automaticamente na inicialização.
-- =====================================================================

-- migração de bancos antigos: a tabela "locais" e as colunas "local_id" tinham outros nomes. Precisa rodar antes dos
-- CREATE TABLE abaixo, senão uma tabela "locais" vazia seria criada ao lado da antiga, que tem os dados.
DO $$
BEGIN
  IF to_regclass('saloes') IS NULL OR to_regclass('locais') IS NOT NULL THEN
    RETURN;
  END IF;
  DROP VIEW IF EXISTS vw_status_pontos;  -- os nomes das colunas mudam; é recriada mais abaixo
  ALTER TABLE saloes RENAME TO locais;
  ALTER SEQUENCE saloes_id_seq RENAME TO locais_id_seq;
  ALTER INDEX saloes_pkey RENAME TO locais_pkey;
  ALTER TABLE edificios RENAME COLUMN salao_id TO local_id;
  ALTER TABLE edificios RENAME CONSTRAINT edificios_salao_id_fkey TO edificios_local_id_fkey;
  ALTER INDEX IF EXISTS idx_edificios_salao RENAME TO idx_edificios_local;
  IF to_regclass('cameras') IS NOT NULL THEN
    ALTER TABLE cameras RENAME COLUMN salao_id TO local_id;
    ALTER TABLE cameras RENAME CONSTRAINT cameras_salao_id_fkey TO cameras_local_id_fkey;
    ALTER INDEX IF EXISTS idx_cameras_salao RENAME TO idx_cameras_local;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS usuarios (
  id          SERIAL PRIMARY KEY,
  nome        TEXT NOT NULL,
  login       TEXT NOT NULL UNIQUE,
  senha_hash  TEXT NOT NULL,
  papel       TEXT NOT NULL DEFAULT 'visualizador' CHECK (papel IN ('admin', 'visualizador')),
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- telas de monitoramento liberadas ao perfil Monitor (papel 'visualizador'); os demais acessam todas
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telas TEXT[] NOT NULL DEFAULT '{mapa,cameras}';
-- o perfil 'operador' deixou de existir: bancos antigos passam esses usuários para Monitor (o menor privilégio)
UPDATE usuarios SET papel = 'visualizador' WHERE papel = 'operador';
ALTER TABLE usuarios ALTER COLUMN papel SET DEFAULT 'visualizador';
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_papel_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_papel_check CHECK (papel IN ('admin', 'visualizador'));

CREATE TABLE IF NOT EXISTS locais (
  id           SERIAL PRIMARY KEY,
  nome         TEXT NOT NULL,
  endereco     TEXT,
  imagem_mapa  TEXT,               -- caminho da imagem de satélite / planta (em /uploads)
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS edificios (
  id         SERIAL PRIMARY KEY,
  local_id   INTEGER NOT NULL REFERENCES locais(id) ON DELETE CASCADE,
  nome       TEXT NOT NULL,        -- Guarita, Auditório, Escritórios, Galpão, Caixa d'água...
  tipo       TEXT NOT NULL DEFAULT 'outro',
  descricao  TEXT,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dispositivos (
  id             SERIAL PRIMARY KEY,
  edificio_id    INTEGER NOT NULL REFERENCES edificios(id) ON DELETE CASCADE,
  nome           TEXT NOT NULL,
  modelo         TEXT NOT NULL DEFAULT 'LOGO! 12/24RCE (6ED1052-1MD08-0BA2)',
  -- módulos de expansão digitais DM8 12/24R (6ED1055-1MB00-0BA2): cada um soma 4 entradas e 4 saídas
  expansoes      INTEGER NOT NULL DEFAULT 0 CHECK (expansoes BETWEEN 0 AND 4),
  ip             INET NOT NULL,
  porta          INTEGER NOT NULL DEFAULT 502 CHECK (porta BETWEEN 1 AND 65535),
  unit_id        INTEGER NOT NULL DEFAULT 1 CHECK (unit_id BETWEEN 0 AND 255),
  intervalo_ms   INTEGER NOT NULL DEFAULT 1000 CHECK (intervalo_ms >= 200),
  ativo          BOOLEAN NOT NULL DEFAULT TRUE,
  -- estado de comunicação (atualizado pelo serviço Modbus)
  online         BOOLEAN NOT NULL DEFAULT FALSE,
  ultimo_contato TIMESTAMPTZ,
  ultimo_erro    TEXT,
  -- posição no mapa do local (percentual 0..100, NULL = não posicionado)
  mapa_x         NUMERIC(6,3),
  mapa_y         NUMERIC(6,3),
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pontos (
  id               SERIAL PRIMARY KEY,
  dispositivo_id   INTEGER NOT NULL REFERENCES dispositivos(id) ON DELETE CASCADE,
  tipo_io          VARCHAR(2) NOT NULL CONSTRAINT pontos_tipo_io_check CHECK (tipo_io IN ('I', 'Q', 'AI')),   -- I = entrada, Q = saída, AI = entrada analógica
  numero           INTEGER NOT NULL CHECK (numero BETWEEN 1 AND 24),
  nome             TEXT,
  categoria        TEXT NOT NULL DEFAULT 'generico',  -- presenca, sirene, motor, nivel, porta, bomba, iluminacao, alarme, generico
  monitorar        BOOLEAN NOT NULL DEFAULT FALSE,    -- só pontos monitorados geram status/eventos
  inverter         BOOLEAN NOT NULL DEFAULT FALSE,    -- inverte a lógica (contato NF)
  alarme_quando    TEXT NOT NULL DEFAULT 'nunca' CHECK (alarme_quando IN ('nunca', 'ligado', 'desligado')),
  permite_comando  BOOLEAN NOT NULL DEFAULT FALSE,    -- apenas saídas Q: permite ligar/desligar pela dashboard
  texto_ligado     TEXT NOT NULL DEFAULT 'Ligado',
  texto_desligado  TEXT NOT NULL DEFAULT 'Desligado',
  -- status atual
  valor            BOOLEAN,           -- valor lógico (já considerando "inverter")
  em_alarme        BOOLEAN NOT NULL DEFAULT FALSE,
  atualizado_em    TIMESTAMPTZ,
  -- posição no mapa do local
  mapa_x           NUMERIC(6,3),
  mapa_y           NUMERIC(6,3),
  UNIQUE (dispositivo_id, tipo_io, numero)
);

CREATE TABLE IF NOT EXISTS eventos (
  id              BIGSERIAL PRIMARY KEY,
  dispositivo_id  INTEGER REFERENCES dispositivos(id) ON DELETE CASCADE,
  ponto_id        INTEGER REFERENCES pontos(id) ON DELETE CASCADE,
  tipo            TEXT NOT NULL CHECK (tipo IN ('mudanca', 'alarme', 'normalizado', 'online', 'offline', 'comando')),
  valor           BOOLEAN,
  mensagem        TEXT NOT NULL,
  usuario_id      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  reconhecido     BOOLEAN NOT NULL DEFAULT FALSE,
  reconhecido_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  reconhecido_em  TIMESTAMPTZ,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- migração para bancos criados antes da coluna "expansoes"
ALTER TABLE dispositivos ADD COLUMN IF NOT EXISTS expansoes INTEGER NOT NULL DEFAULT 0 CHECK (expansoes BETWEEN 0 AND 4);
-- posição do ponto nos cards laterais da "Tela do mapa": 0–4 = esquerda (de cima para baixo), 5–9 = direita.
-- No máximo um card por célula em cada local (garantido pela API, pois o local vem do edifício do CLP).
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS card_posicao SMALLINT CHECK (card_posicao BETWEEN 0 AND 9);
-- migração única de bancos antigos (cards 0–7, 4 por lado): a constraint antiga cita o limite 7; ao trocá-la, a coluna
-- direita (4–7) passa a 5–8. Depois da troca a definição já não contém 7, então a migração não roda de novo.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pontos_card_posicao_check'
              AND pg_get_constraintdef(oid) LIKE '%7%') THEN
    ALTER TABLE pontos DROP CONSTRAINT pontos_card_posicao_check;
    UPDATE pontos SET card_posicao = card_posicao + 1 WHERE card_posicao >= 4;
    ALTER TABLE pontos ADD CONSTRAINT pontos_card_posicao_check CHECK (card_posicao BETWEEN 0 AND 9);
  END IF;
END $$;
-- marca "Card": o ponto está disponível para os cards do Painel de monitoramento, sem limite de quantidade; card_posicao é
-- só a posição na arrumação padrão (nula se não couber). Bancos antigos marcam quem já tinha posição.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'pontos' AND column_name = 'card') THEN
    ALTER TABLE pontos ADD COLUMN card BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE pontos SET card = (card_posicao IS NOT NULL);
  END IF;
END $$;
-- grupos de gráficos: card duplo na Tela do mapa com até 3 pontos AI empilhados (ex.: células de uma caixa d'água)
CREATE TABLE IF NOT EXISTS grupos_grafico (
  id             SERIAL PRIMARY KEY,
  dispositivo_id INTEGER NOT NULL REFERENCES dispositivos(id) ON DELETE CASCADE,
  nome           TEXT NOT NULL,
  tipo           TEXT NOT NULL DEFAULT 'generico' CHECK (tipo IN ('caixa_dagua', 'temperatura', 'generico')),
  card_posicao   SMALLINT CHECK (card_posicao BETWEEN 0 AND 9),  -- ocupa esta célula e a seguinte (mesma coluna)
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS grupo_id INTEGER REFERENCES grupos_grafico(id) ON DELETE SET NULL;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS grupo_ordem SMALLINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_pontos_grupo ON pontos(grupo_id);
-- ponto crítico: em alarme, mostra banner e moldura vermelha piscando no mapa (só faz sentido com condição de alarme)
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS critico BOOLEAN NOT NULL DEFAULT FALSE;
-- comando por pulso (saídas Q): "Acionar" liga a saída e o servidor a desliga após pulso_ms. NULL = liga/desliga mantido
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS pulso_ms INTEGER CHECK (pulso_ms BETWEEN 200 AND 30000);
-- Comandos de rede: botões que escrevem um bit da memória VM (ligado a um bloco NI no programa do LOGO!)
-- ou uma flag M. Com pulso_ms o botão é "Acionar" (liga e desliga sozinho); sem, é Ligar/Desligar.
CREATE TABLE IF NOT EXISTS comandos (
  id              SERIAL PRIMARY KEY,
  dispositivo_id  INTEGER NOT NULL REFERENCES dispositivos(id) ON DELETE CASCADE,
  nome            TEXT NOT NULL,
  ni              SMALLINT CHECK (ni BETWEEN 1 AND 64),     -- só referência (NI1..NI64 do programa)
  endereco        TEXT NOT NULL,                            -- "V0.0" ou "M1" (normalizado)
  pulso_ms        INTEGER CHECK (pulso_ms BETWEEN 200 AND 30000),
  ordem           SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (dispositivo_id, endereco)
);
CREATE INDEX IF NOT EXISTS idx_comandos_dispositivo ON comandos (dispositivo_id);
-- eventos de comando de rede apontam para o comando (o ponto fica nulo)
ALTER TABLE eventos ADD COLUMN IF NOT EXISTS comando_id INTEGER REFERENCES comandos(id) ON DELETE SET NULL;
-- local desativado: a coleta Modbus de todos os CLPs dele fica parada (cadastro e histórico são mantidos)
ALTER TABLE locais ADD COLUMN IF NOT EXISTS ativo BOOLEAN NOT NULL DEFAULT TRUE;

-- comandos de rede liberados a cada usuário nos cards do Painel de monitoramento
CREATE TABLE IF NOT EXISTS usuario_comandos (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  comando_id INTEGER NOT NULL REFERENCES comandos(id) ON DELETE CASCADE,
  PRIMARY KEY (usuario_id, comando_id)
);
-- arrumação própria dos cards de cada usuário, por local (sem linha = arrumação padrão)
CREATE TABLE IF NOT EXISTS usuario_layouts (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  local_id   INTEGER NOT NULL REFERENCES locais(id) ON DELETE CASCADE,
  cards      JSONB NOT NULL,
  PRIMARY KEY (usuario_id, local_id)
);

-- programação de horário do ponto (ver src/horario.js): fora das faixas o ponto fica inativo (sem status, alarme ou eventos).
-- fora_horario é estado de execução, mantido pelo coletor Modbus.
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS horario_ativo BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS horario JSONB;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS fora_horario BOOLEAN NOT NULL DEFAULT FALSE;

-- Pontos analógicos (AI1..AI8 do LOGO!): bancos antigos têm tipo_io CHAR(1) com CHECK só de I/Q.
-- A view depende da coluna, então é removida antes (ela é recriada mais abaixo).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name = 'pontos' AND column_name = 'tipo_io' AND character_maximum_length = 1) THEN
    DROP VIEW IF EXISTS vw_status_pontos;
    ALTER TABLE pontos ALTER COLUMN tipo_io TYPE VARCHAR(2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pontos_tipo_io_check'
                    AND pg_get_constraintdef(oid) LIKE '%''AI''%') THEN
    ALTER TABLE pontos DROP CONSTRAINT IF EXISTS pontos_tipo_io_check;
    ALTER TABLE pontos ADD CONSTRAINT pontos_tipo_io_check CHECK (tipo_io IN ('I', 'Q', 'AI'));
  END IF;
END $$;
-- escala como no bloco do LOGO!Soft Comfort: valor = bruto × ganho + offset (DOUBLE PRECISION: o pg devolve NUMERIC como texto)
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS ganho DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS offset_valor DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS unidade TEXT;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS casas SMALLINT NOT NULL DEFAULT 1 CHECK (casas BETWEEN 0 AND 4);
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS alarme_alto DOUBLE PRECISION;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS alarme_baixo DOUBLE PRECISION;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS histerese DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (histerese >= 0);
-- faixa de exibição (mínimo e máximo reais da grandeza) usada pelo indicador de nível vertical da Tela do mapa; nula = sem indicador
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS escala_min DOUBLE PRECISION;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS escala_max DOUBLE PRECISION;
-- estado atual do ponto analógico (valor convertido e registrador bruto)
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS valor_num DOUBLE PRECISION;
ALTER TABLE pontos ADD COLUMN IF NOT EXISTS valor_bruto INTEGER;

-- Histórico dos pontos analógicos (uma amostra a cada AMOSTRA_INTERVALO_S; limpeza por AMOSTRA_RETENCAO_DIAS)
CREATE TABLE IF NOT EXISTS amostras (
  ponto_id   INTEGER NOT NULL REFERENCES pontos(id) ON DELETE CASCADE,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now(),
  valor      DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_amostras_ponto ON amostras (ponto_id, criado_em DESC);

CREATE INDEX IF NOT EXISTS idx_eventos_criado_em ON eventos (criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_eventos_ponto ON eventos (ponto_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_eventos_pendentes ON eventos (criado_em DESC) WHERE tipo = 'alarme' AND NOT reconhecido;
CREATE INDEX IF NOT EXISTS idx_edificios_local ON edificios (local_id);
CREATE INDEX IF NOT EXISTS idx_dispositivos_edificio ON dispositivos (edificio_id);

-- Visão consolidada usada pela dashboard e por integrações externas (Grafana, relatórios...)
CREATE OR REPLACE VIEW vw_status_pontos AS
SELECT
  p.id               AS ponto_id,
  s.id               AS local_id,
  s.nome             AS local,
  e.id               AS edificio_id,
  e.nome             AS edificio,
  d.id               AS dispositivo_id,
  d.nome             AS dispositivo,
  host(d.ip)         AS ip,
  d.online,
  p.tipo_io || p.numero AS endereco,
  p.nome,
  p.categoria,
  p.valor,
  CASE WHEN p.tipo_io = 'AI' THEN NULL
       WHEN p.valor IS NULL THEN NULL
       WHEN p.valor THEN p.texto_ligado ELSE p.texto_desligado END AS status_texto,
  p.em_alarme,
  p.atualizado_em,
  p.valor_num,
  p.unidade
FROM pontos p
JOIN dispositivos d ON d.id = p.dispositivo_id
JOIN edificios e    ON e.id = d.edificio_id
JOIN locais s       ON s.id = e.local_id
WHERE p.monitorar;

-- Categorias dos sensores (nome, ícone e comportamento no mapa), editáveis na tela Configurações > Categorias.
-- "chave" é o identificador interno gravado em pontos.categoria e nunca muda; "generico" é o padrão e não pode ser excluído.
-- comportamento: animação do marcador no mapa quando o ponto está ligado.
CREATE TABLE IF NOT EXISTS categorias (
  id              SERIAL PRIMARY KEY,
  chave           TEXT NOT NULL UNIQUE,
  nome            TEXT NOT NULL,
  icone           TEXT NOT NULL DEFAULT 'generico',
  comportamento   TEXT NOT NULL DEFAULT 'nenhum' CHECK (comportamento IN ('nenhum', 'girar', 'tremer', 'acender', 'pulsar')),
  texto_ligado    TEXT NOT NULL DEFAULT 'Ligado',
  texto_desligado TEXT NOT NULL DEFAULT 'Desligado'
);
-- categorias iniciais: só quando a tabela está vazia (assim as que o usuário excluir não voltam a cada inicialização)
INSERT INTO categorias (chave, nome, icone, comportamento, texto_ligado, texto_desligado)
SELECT * FROM (VALUES
  ('presenca',    'Sensor de presença',        'presenca',    'pulsar',  'Presença detectada', 'Sem presença'),
  ('sirene',      'Sirene',                    'sirene',      'tremer',  'Tocando',            'Silenciosa'),
  ('motor',       'Motor',                     'motor',       'girar',   'Em funcionamento',   'Parado'),
  ('nivel',       'Sensor de nível',           'nivel',       'nenhum',  'Nível alto',         'Nível baixo'),
  ('porta',       'Porta / portão',            'porta',       'nenhum',  'Aberta',             'Fechada'),
  ('bomba',       'Bomba',                     'bomba',       'girar',   'Ligada',             'Desligada'),
  ('iluminacao',  'Iluminação',                'iluminacao',  'acender', 'Acesa',              'Apagada'),
  ('alarme',      'Alarme / falha',            'alarme',      'nenhum',  'Falha',              'Normal'),
  ('temperatura', 'Temperatura (termostato)',  'temperatura', 'nenhum',  'Temperatura alta',   'Normal'),
  ('generico',    'Genérico',                  'generico',    'nenhum',  'Ligado',             'Desligado')
) AS v(chave, nome, icone, comportamento, texto_ligado, texto_desligado)
WHERE NOT EXISTS (SELECT 1 FROM categorias);

-- Câmeras IP (somente visualização): o servidor lê o RTSP com o ffmpeg e repassa os quadros ao navegador.
CREATE TABLE IF NOT EXISTS cameras (
  id        SERIAL PRIMARY KEY,
  local_id  INTEGER NOT NULL REFERENCES locais(id) ON DELETE CASCADE,
  nome      TEXT NOT NULL,
  url       TEXT NOT NULL,            -- rtsp://host[:porta]/caminho (sem usuário/senha)
  usuario   TEXT,
  senha     TEXT,                     -- texto puro: o servidor precisa dela para conectar; nunca vai ao navegador
  ativo     BOOLEAN NOT NULL DEFAULT TRUE,
  ordem     SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_cameras_local ON cameras (local_id);

-- Grupos de câmeras de um local: escolhidos no menu lateral para exibir só parte delas na grade.
CREATE TABLE IF NOT EXISTS grupos_camera (
  id        SERIAL PRIMARY KEY,
  local_id  INTEGER NOT NULL REFERENCES locais(id) ON DELETE CASCADE,
  nome      TEXT NOT NULL
);
-- uma câmera pode estar em vários grupos ("id" próprio: o backup sincroniza as tabelas por ele)
CREATE TABLE IF NOT EXISTS grupos_camera_itens (
  id         SERIAL PRIMARY KEY,
  grupo_id   INTEGER NOT NULL REFERENCES grupos_camera(id) ON DELETE CASCADE,
  camera_id  INTEGER NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  -- conferido só no fim da transação: a restauração do backup pode trocar os pares entre os ids
  CONSTRAINT grupos_camera_itens_par UNIQUE (grupo_id, camera_id) DEFERRABLE INITIALLY DEFERRED
);

-- Gatilho: abre a câmera na "Tela do mapa" enquanto o ponto está ligado.
CREATE TABLE IF NOT EXISTS camera_gatilhos (
  id         SERIAL PRIMARY KEY,
  camera_id  INTEGER NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  ponto_id   INTEGER NOT NULL REFERENCES pontos(id) ON DELETE CASCADE,
  canto      TEXT NOT NULL DEFAULT 'sd' CHECK (canto IN ('se', 'sd', 'ie', 'id')), -- superior/inferior esquerdo/direito
  tamanho    TEXT NOT NULL DEFAULT 'm'  CHECK (tamanho IN ('p', 'm', 'g')),
  manter_s   INTEGER NOT NULL DEFAULT 0 CHECK (manter_s BETWEEN 0 AND 300),     -- segue aberta N s após desligar
  -- conferido só no fim da transação: permite trocar os pontos entre gatilhos da mesma câmera num único salvamento
  CONSTRAINT camera_gatilhos_camera_ponto UNIQUE (camera_id, ponto_id) DEFERRABLE INITIALLY DEFERRED
);
-- quando a câmera abre: com o ponto ligado (padrão) ou desligado (ex.: sensor de porta que desliga com a porta aberta)
ALTER TABLE camera_gatilhos ADD COLUMN IF NOT EXISTS quando TEXT NOT NULL DEFAULT 'ligado' CHECK (quando IN ('ligado', 'desligado'));
-- bancos criados com a versão anterior (UNIQUE comum, nome automático): troca pela restrição adiável
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'camera_gatilhos_camera_id_ponto_id_key') THEN
    ALTER TABLE camera_gatilhos DROP CONSTRAINT camera_gatilhos_camera_id_ponto_id_key;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'camera_gatilhos_camera_ponto') THEN
    ALTER TABLE camera_gatilhos ADD CONSTRAINT camera_gatilhos_camera_ponto UNIQUE (camera_id, ponto_id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;
