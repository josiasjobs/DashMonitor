# Instalador Android / TV Box (Termux)

Instalação do DashMonitor em Android ARM64 e TV Box Android compatível com Termux.

## Requisitos

- Termux instalado de uma fonte confiável e atualizado.
- Android ARM64 (aarch64), armazenamento livre para Node.js, PostgreSQL e dependências.
- Acesso à internet durante a instalação.

## Primeira instalação

Depois que o repositório estiver público, execute no Termux:

```bash
pkg update -y
pkg install -y git
git clone https://github.com/josiasjobs/DashMonitor.git
cd DashMonitor
git checkout feat/android-termux-installer
bash instalar-android.sh
```

O script instala Node.js LTS, Git, PostgreSQL e OpenSSL; clona/atualiza o código, prepara o banco e instala as dependências com `npm ci`. Não exige autenticação GitHub.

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
- Dados e banco PostgreSQL: `~/DashMonitor/dados`
- Configuração e credenciais: `~/DashMonitor/.env`
- Backups: `~/DashMonitor/backups`

## Observações

- O instalador é para Termux em Android/TV Box; não é um APK e não instala um serviço Android nativo.
- O Android pode encerrar processos em segundo plano por economia de bateria. Para operação contínua, desative a otimização de bateria do Termux e avalie Termux:Boot e wakelock. Isso depende da versão do Android e do fabricante.
- A primeira versão não instala ffmpeg. O painel e o monitoramento Modbus funcionam; câmeras RTSP dependem de ffmpeg e serão tratadas separadamente.
- O comando `update` preserva `.env` e `dados`, mas atualiza o código a partir de `main` com `git pull --ff-only`. Faça backup antes de atualizar.
- Faça cópias de backup também fora do dispositivo.
