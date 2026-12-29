#!/usr/bin/env bash
# Админка Уклада через SSH-туннель (deploy/README.md, «Админка»).
#
# В интернет админка не выходит: на сервере её порт слушает только 127.0.0.1.
# Скрипт пробрасывает его на этот компьютер и открывает в браузере. Пускает
# SSH-ключ, а не IP, поэтому работает из любой сети.
#
#   deploy/admin-tunnel.sh [хост]   открыть (хост — псевдоним из ~/.ssh/config, по умолчанию uklad)
#   deploy/admin-tunnel.sh --quiet  только поднять, браузер не открывать (кнопка в хабе)
#   deploy/admin-tunnel.sh --close  закрыть туннель
set -euo pipefail

PORT=8081
URL="http://localhost:${PORT}/"
FORWARD="${PORT}:127.0.0.1:${PORT}"

if [ "${1:-}" = "--close" ]; then
  pkill -f "ssh .*-L ${FORWARD}" && echo "Туннель закрыт." || echo "Туннель не был открыт."
  exit 0
fi

QUIET=""
if [ "${1:-}" = "--quiet" ]; then
  QUIET=1
  shift
fi

# Занятый порт ещё не туннель: после сна Mac ssh висит, а связи уже нет.
# Поэтому спрашиваем саму админку.
alive() {
  local page
  page="$(curl -fsS -m 4 --noproxy '*' "${URL}login" 2>/dev/null)" || return 1
  [[ "${page}" == *'action="/login"'* ]]
}

# VPN на Mac пропускает сайты, но глушит SSH: сервер молчит, пока ssh не сдастся.
# Маршрут к серверу ушёл в VPN — ищем обычную сеть, где сервер здоровается, и
# печатаем её имя. Шифрование и проверка ключа сервера остаются за ssh.
direct_net() {
  local cfg addr port net hello
  [ "$(uname)" = "Darwin" ] || return 1
  cfg="$(ssh -G "$1" 2>/dev/null)" || return 1
  addr="$(awk '$1 == "hostname" { print $2 }' <<<"${cfg}")"
  port="$(awk '$1 == "port" { print $2 }' <<<"${cfg}")"
  [[ "$(route -n get "${addr}" 2>/dev/null)" == *"interface: utun"* ]] || return 1
  for net in en0 en1 en2 en3 en4 en5; do
    ipconfig getifaddr "${net}" >/dev/null 2>&1 || continue
    hello="$(nc -b "${net}" -w 4 "${addr}" "${port}" </dev/null 2>/dev/null | tr -d '\0')" || true
    [[ "${hello}" == SSH-* ]] && echo "${net}" && return 0
  done
  return 1
}

HOST="${1:-uklad}"
if alive; then
  echo "Туннель уже открыт."
else
  # Зависший туннель держит порт — убираем свой, чужую программу не трогаем.
  pkill -f "ssh .*-L ${FORWARD}" && sleep 1 || true
  # -f -N: уйти в фон после входа, без команды на сервере.
  # ExitOnForwardFailure: не делать вид, что всё хорошо, если порт не пробросился.
  # BatchMode: из хаба спросить пароль негде, лучше сразу сказать, что ключ не подошёл.
  NET="$(direct_net "${HOST}")" || NET=""
  ssh -f -N ${NET:+-o "ProxyCommand=nc -b ${NET} %h %p"} ${QUIET:+-o BatchMode=yes} -o ConnectTimeout=10 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "${FORWARD}" "${HOST}"
  alive || { echo "Туннель открыт, но админка не отвечает." >&2; exit 1; }
  echo "Туннель к ${HOST} открыт. Закрыть: $0 --close"
fi
[ -z "${QUIET}" ] || exit 0

if command -v open >/dev/null 2>&1; then
  open "${URL}"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "${URL}" >/dev/null 2>&1
else
  echo "Откройте ${URL}"
fi
