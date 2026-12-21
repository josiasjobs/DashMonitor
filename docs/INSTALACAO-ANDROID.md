# Instalador Android / TV Box (Termux)

Instalação privada do DashMonitor em Android ARM64 e TV Box Android compatível com Termux.

## Requisitos

- Termux instalado de uma fonte confiável e atualizado.
- Android ARM64 (aarch64), armazenamento livre para Node.js, PostgreSQL e dependências.
- Acesso à internet durante a instalação.
- Conta GitHub com permissão de leitura no repositório privado `josiasjobs/DashMonitor`.

## Instalação

No Termux, execute:

```bash
pkg install -y curl
curl -fsSL https://raw.githubusercontent.com/josiasjobs/DashMonitor/feat/android-termux-installer/instalar-android.sh -o instalar-dashmonitor.sh
chmod +x instalar-dashmonitor.sh
./instalar-dashmonitor.sh
```

O script instala Node.js LTS, Git, PostgreSQL, GitHub CLI e OpenSSL; autentica com GitHub CLI quando necessário; clona ou atualiza o repositório; prepara o banco; cria o `.env` somente na primeira instalação e instala as dependências com `npm ci`.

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
- O Android pode encerrar processos em segundo plano por economia de bateria. Para operação contínua, desative a otimização de bateria do Termux e avalie o uso de Termux:Boot e wakelock. Isso depende da versão do Android e do fabricante.
- A primeira versão não instala ffmpeg. O monitoramento Modbus e o painel funcionam; o recurso de câmeras RTSP depende de ffmpeg e será tratado numa etapa separada.
- Faça backup antes de atualizar. O comando `update` preserva `.env` e `dados`, mas atualiza o código com `git pull --ff-only`; alterações locais rastreadas podem impedir a atualização.
- Não use `dashmonitor backup` como única cópia de segurança: copie também a pasta `backups` para outro dispositivo.
