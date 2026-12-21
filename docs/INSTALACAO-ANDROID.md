# Instalador Android / TV Box (Termux)

Instalação privada do DashMonitor em Android ARM64 e TV Box Android compatível com Termux.

## Requisitos

- Termux instalado de uma fonte confiável e atualizado.
- Android ARM64 (aarch64), armazenamento livre para Node.js, PostgreSQL e dependências.
- Acesso à internet durante a instalação.
- Conta GitHub com permissão de leitura no repositório privado `josiasjobs/DashMonitor`.

## Primeira instalação

No Termux, instale o GitHub CLI e autentique:

```bash
pkg update -y
pkg install -y git gh
gh auth login
```

Escolha **GitHub.com**, **HTTPS** e **Login with a web browser**. Depois clone a branch do instalador:

```bash
gh repo clone josiasjobs/DashMonitor -- --branch feat/android-termux-installer
cd DashMonitor
bash instalar-android.sh
```

O script instala Node.js LTS, Git, PostgreSQL, GitHub CLI e OpenSSL; valida a autenticação; prepara o banco; cria o `.env` somente na primeira instalação e instala as dependências com `npm ci`.

**Privacidade:** o instalador não contém token GitHub. A autenticação é feita pelo `gh auth login` no dispositivo. Não compartilhe o arquivo `.env`.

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
- Dados e banco PostgreSQL: `~/DashMonitor/dados`
- Configuração e credenciais: `~/DashMonitor/.env`
- Backups: `~/DashMonitor/backups`

## Observações importantes

- O instalador é para Termux em Android/TV Box; não é um APK e não instala um serviço Android nativo.
- O Android pode encerrar processos em segundo plano por economia de bateria. Para operação contínua, desative a otimização de bateria do Termux e avalie Termux:Boot e wakelock. Isso depende da versão do Android e do fabricante.
- A primeira versão não instala ffmpeg. O painel e o monitoramento Modbus funcionam; câmeras RTSP dependem de ffmpeg e serão tratadas numa etapa separada.
- O comando `update` preserva `.env` e `dados`, mas atualiza o código a partir de `main` com `git pull --ff-only`. Alterações locais rastreadas podem impedir a atualização.
- Faça backup antes de atualizar. O backup local não substitui uma cópia em outro dispositivo.
