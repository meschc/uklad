#!/bin/bash
# «Терминал» хаба. Кнопка в хабе открывает этот файл, macOS сама запускает его
# в Терминале; работает и двойным щелчком в Finder. Всё остальное —
# в terminal.mjs рядом.
cd "$(dirname "$0")/../.." || exit 1
exec node scripts/hub/terminal.mjs
