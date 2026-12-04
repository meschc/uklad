#!/usr/bin/env sh
# Журналы контейнеров — в файл перед выкладкой или откатом.
#
# `docker compose up` пересоздаёт api и web, и их журналы уходят вместе со
# старыми контейнерами. 04.12 так пропали улики падений, которые видел
# UptimeRobot: выкладка через час после них стёрла всё. Теперь журнал
# уходящей версии остаётся в `logs/`, последние десять файлов.
#
#   ./save-logs.sh            # вызывают deploy.sh и rollback.sh
#
# Сбой здесь выкладку не останавливает: журнал — не повод не выкладывать.
cd "$(dirname "$0")"
mkdir -p logs && chmod 700 logs
f="logs/$(date -u +%Y-%m-%dT%H%MZ)-$(cat .deploy-tags 2>/dev/null | tail -n 1 || echo unknown).log"
# Файл только для владельца: в журнале бывают адреса почты из ошибок входа.
(umask 077 && docker compose logs --timestamps --no-color api web > "$f" 2>&1) \
  || echo "Внимание: журналы контейнеров не сохранились"
# Срок — не дольше 30 дней (политика ПДн): при редких выкладках «десять
# последних» пролежали бы месяцами. Без выкладок чистит cron — README.
find logs -name '*.log' -mtime +30 -delete 2>/dev/null
# shellcheck disable=SC2012
ls -1t logs/*.log 2>/dev/null | tail -n +11 | while read -r old; do rm -f "$old"; done
exit 0
