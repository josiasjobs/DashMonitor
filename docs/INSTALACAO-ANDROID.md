# Instalador Android / TV Box (Termux)

Instalação do DashMonitor em Android ARM64 e TV Box Android compatível com Termux.

## Requisitos

- Termux instalado de uma fonte confiável e atualizado.
- Android ARM64 (aarch64), armazenamento livre para Node.js, PostgreSQL e dependências.
- Acesso à internet durante a instalação.

## Primeira instalação

Abra o Termux e execute:

```bash
pkg update -y && pkg install -y curl
curl -fsSLO https://raw.githubusercontent.com/josiasjobs/DashMonitor/main/instalar-android.sh && bash instalar-android.sh
```

Não é preciso conta no GitHub, login nem token: o repositório é público.

O script instala Node.js LTS, Git, PostgreSQL e OpenSSL, baixa o código em `~/DashMonitor` (ou o atualiza, se já
existir), prepara o banco e instala as dependências com `npm ci`. Na primeira instalação ele pergunta o login e a
senha do administrador (mínimo de 10 caracteres).

## Banco de dados

Na instalação nova, as credenciais PostgreSQL são:

- Usuário: `admin`
- Senha: `admin`
- Banco: `dashmonitor`

**Atenção:** essa senha é previsível e foi solicitada para facilitar o uso próprio. Não exponha a porta 5432 à rede nem reutilize essa configuração em ambientes compartilhados ou expostos. Altere a senha antes de qualquer implantação fora de uma rede controlada.

## Gerenciamento

```bash
dashmonitor start
dashmonitor stop
dashmonitor restart
dashmonitor status
dashmonitor logs
dashmonitor update
dashmonitor backup
```

- Aplicação: `http://localhost:3000`
- Rede local: `http://IP-DO-DISPOSITIVO:3000`
- Banco PostgreSQL: `$PREFIX/var/lib/postgresql`
- Imagens dos mapas: `~/DashMonitor/uploads`
- Logs: `~/DashMonitor/dados`
- Configuração e credenciais: `~/DashMonitor/.env`
- Backups: `~/DashMonitor/backups`

## Backup e restauração

`dashmonitor backup` gera um `.tar.gz` com o banco (`banco.sql`: cadastro, usuários e histórico), o `.env` e as
imagens dos mapas. O arquivo contém senhas: guarde-o em local protegido.

Para restaurar (substitui os dados atuais):

```bash
dashmonitor stop
pg_ctl -D "$PREFIX/var/lib/postgresql" status || pg_ctl -D "$PREFIX/var/lib/postgresql" -l "$PREFIX/var/lib/postgresql/logfile" start
cd ~/DashMonitor
tar -xzf backups/ARQUIVO.tar.gz
psql "$(sed -n 's/^DATABASE_URL=//p' .env)" -v ON_ERROR_STOP=1 -f banco.sql
rm banco.sql
dashmonitor start
```

## Observações

- O instalador é para Termux em Android/TV Box; não é um APK e não instala um serviço Android nativo.
- O Android pode encerrar processos em segundo plano por economia de bateria. Para operação contínua, desative a otimização de bateria do Termux e avalie Termux:Boot e wakelock. Isso depende da versão do Android e do fabricante.
- A primeira versão não instala ffmpeg. O painel e o monitoramento Modbus funcionam; câmeras RTSP dependem de ffmpeg e serão tratadas separadamente.
- O comando `update` preserva `.env`, o banco e as imagens, mas atualiza o código a partir de `main` com `git pull --ff-only`. Faça backup antes de atualizar.
- Faça cópias de backup também fora do dispositivo.
