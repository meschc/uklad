# Прогон влитого на staging

Скрипты шлют те же запросы, что кабинет и стол, и сверяют ответ сервера.
Браузер не нужен.

```
STG_EMAIL=… STG_PASSWORD=… STG_ORG="Компания прогона" \
  node scripts/staging/run.mjs [smoke] [pick]
```

- Почта и пароль — только из окружения, в репозиторий не кладём.
- Сценарий дописывает в кабинет свою тару и заявку с меткой прогона
  (`world.mjs`), чужие записи не трогает. Всё равно гоняем на отдельной
  компании прогона, а не на компании с живыми данными.
- Локально — на стенде `e2e/server/stand.mjs`
  (`STAND_ORIGIN=http://localhost:8080`, `STG_URL=http://localhost:8080`,
  учётка `own-b@example.com`, пароль `PW` из `server/api/test/stand.mjs`).

Новый сценарий — файл в `scenarios/` с `run({ fresh, check })` и строка в
`SCENARIOS` в `run.mjs`. Формы операций стола — в
`server/api/test/deskOps.pg.test.mjs`.
