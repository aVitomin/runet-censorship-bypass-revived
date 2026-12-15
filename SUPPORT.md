# Помощь и сообщения об ошибках

[Установка](docs/user/INSTALLATION.md) ·
[Руководство](docs/user/GUIDE.md) ·
[Создать обращение](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose) ·
[English](#english)

## Первый запуск

Откройте **Настройки → Обзор** через значок расширения. В Firefox сначала
[разрешите работу в приватных окнах](#firefox-private-windows).
Выберите источник по инструкции для [Chromium](docs/user/GUIDE.md#chromium)
или [Firefox](docs/user/GUIDE.md#firefox).

В Chromium онлайн-источник Antizapret может работать в режиме **Авто** без своего прокси.
Для явного правила **Через прокси** [настройте подключение](docs/user/GUIDE.md#добавить-свой-прокси).
Это может быть готовый прокси или локальная программа. Для Antifilter и для Antizapret
в Firefox тоже нужно своё подключение.
После применения настроек обновите сайт и проверьте его режим в панели.

## Что получает прокси

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола.
При обычном туннелировании HTTPS соединение браузера с сайтом по TLS защищает
содержимое страницы. HTTPS-прокси также защищает соединение браузера с самим
прокси. Если подходящий прокси запрашивает аутентификацию для применённого
маршрута, браузер может передать ему настроенные учётные данные.

Загрузка правил обращается к серверу источника и передаёт обычные данные
подключения, включая видимый серверу IP-адрес. Проверка соединения обращается
к проверяемому сайту. Телеметрии разработчика и облачной синхронизации нет.
[Подробнее о приватности](docs/release/PRIVACY.md).

## Сначала проверьте

| Что произошло | Что проверить |
| --- | --- |
| Сайт не открывается | Проверьте имя сайта, его режим и состояние маршрутизации в панели. Если для сайта нужен прокси, проверьте его доступность и выбранное подключение |
| Страница открывается, но не видны изображения, видео или другие элементы | [Проверьте ресурсы именно этой вкладки](docs/user/GUIDE.md#если-сайт-загружается-не-полностью) |
| После сохранения нет кнопки «Применить» | Если видите **Выбрать источник**, откройте **Источник правил** и выберите источник. Проверьте все сохранённые изменения. Чтобы включить маршрутизацию, нажмите **Применить и включить** или **Применить**. Если браузер сообщает о внешнем управлении, проверьте другие расширения и политики |
| Не удалось обновить правила | Откройте **Обслуживание** и запишите название действующего источника и сообщение. В **Источнике правил** проверьте, совпадает ли выбранный источник с действующим. [Проверка источника](docs/user/GUIDE.md#проверка-источника-и-локальный-pac) не применяет настройки |
| **Авто** работает иначе, чем ожидалось | Этот режим следует источнику и общим правилам. Он может направить сайт через прокси |
| Firefox просит разрешение | [Разрешите работу расширения в приватных окнах](#firefox-private-windows) |
| Прокси контролирует другая программа | Проверьте другие расширения и политики браузера. Повторное сохранение правил не возвращает управление |
| База не изменилась после проверки | Посмотрите дату данных и время последней успешной проверки. При ручном источнике обновление базы не переключает маршрутизацию |

Сначала посмотрите состояние в **Обзоре** и **Обслуживании**. Успешная проверка
одного подключения не подтверждает доступность всех сайтов. Удалять расширение
или сбрасывать настройки для первого обращения не нужно.

<a id="firefox-private-windows"></a>

### Разрешение Firefox на работу в приватных окнах

В меню Firefox откройте **Дополнения и темы → Расширения** и выберите
**Обход блокировок Рунета — Revived**. В разделе **Работа в приватных окнах**
выберите **Разрешить**. Вернитесь в настройки расширения. Если Firefox закрыл
вкладку, откройте настройки заново. Нажмите **Проверить снова**, если кнопка
показана. При необходимости заново выберите источник. Проверьте сохранённые
изменения перед нажатием **Применить**.

<a id="slow-pages"></a>

## Сайты загружаются медленно

1. Выберите одну общедоступную страницу, которая долго открывается. Для отчёта
   укажите её адрес без личных параметров, режим сайта и состояние маршрутизации.
2. Откройте **F12 → Сеть / Network** и отключите кеш на время замеров.
   Перезагрузите страницу три раза в текущем режиме. Запишите значения
   **Load / Загрузка**. Отметьте, если страница не открылась или содержимое
   появилось заметно позже.
3. Укажите выбранный источник, включены ли прокси источника и используются ли
   свои прокси, Tor, WARP или системный VPN. Для пользовательского источника
   достаточно слова «пользовательский».

Для замера оставьте настройки маршрутизации как есть. Пропустите сравнение
режимов, если для него нужно применить другие сохранённые изменения, изменить
правило, которое затрагивает другие сайты, или отключить нужный вам прокси.
Это относится и к кнопке **Применить все сохранённые изменения**. В отчёте
достаточно замеров в текущем режиме. При необходимости приложите просмотренный
файл **Импорт / Экспорт → Экспорт для поддержки**.

## Сообщить об ошибке

Проверьте [существующие обращения](https://github.com/aVitomin/runet-censorship-bypass-revived/issues),
затем заполните [короткую форму](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new?template=bug_report.yml):

1. Браузер, его версия, ОС, версия расширения и способ установки.
2. Что делали, что ожидали и что получилось.
3. При необходимости — видимое состояние и снимок экрана без личных данных.

Если нужен отчёт о среде и состоянии, откройте
**Импорт / Экспорт → Экспорт для поддержки**. Просмотрите файл и приложите его
к обращению. В отчёте отдельно указаны тип источника
и флаги сохранённых и действующих настроек. При выключенном или неподтверждённом
управлении действующие настройки не указаны. Эти флаги не подтверждают доступность
самого прокси или маршруты всех ресурсов страницы.

Не прикладывайте **экспорт настроек**, профиль браузера, HAR/NetLog или сырые
логи: они могут раскрыть сайты, частные адреса, пароли, токены и cookies.
Экспорт настроек исключает пароли, но сохраняет правила сайтов и адреса прокси.

## Предложить улучшение или сообщить об уязвимости

[Предложите улучшение][feature-request]. Опишите, что хотите сделать, что вам
мешает и какого результата ждёте.
Уязвимости отправляйте приватно по [политике безопасности](SECURITY.md).

## English

### First use

Open **Settings → Overview** from the extension icon. In Firefox,
[allow private window access](#firefox-private-windows-en) first.
Choose a source using the instructions for [Chromium](docs/user/GUIDE.md#chromium-1)
or [Firefox](docs/user/GUIDE.md#firefox-1).

In Chromium, online Antizapret can supply its own proxies in **Auto**.
For an explicit **Proxy** rule, [configure a connection](docs/user/GUIDE.md#add-your-own-proxy)
using a proxy server or a compatible local app. You also need your own connection
for Antifilter and for Antizapret in Firefox.
After applying your settings, reload the site and check its mode in the popup.

### What the proxy receives

The proxy sees the destination and the traffic its protocol exposes. For a
normally tunneled HTTPS site, TLS between the browser and the site protects
page content. An HTTPS proxy also protects the connection from the browser to
the proxy. If a matching proxy requests authentication for an applied route,
the browser can send the configured proxy credentials to that proxy.

Routing-data downloads contact the source server, which sees ordinary
connection metadata including the IP address visible to it. A connection check
contacts the site being checked. The extension has no developer telemetry or
cloud synchronization. [Privacy notice](docs/release/PRIVACY.md#english).

### Troubleshooting

Check the extension status, your proxy/local service, and whether saved changes
were applied. Auto follows the selected source and rules; it can use a proxy.
Firefox requires [permission to run in private windows](#firefox-private-windows-en)
for its browser-wide proxy setting.

- If you see **Choose source** after saving, open **Routing source** and select
  one. Review all saved changes, then select **Apply and turn on** or **Apply**.
  Check for another extension or a browser policy if RCB cannot control the proxy.
- If a rules update fails, note the source and message under **Maintenance**.
  Check whether **Routing source** shows the same source. A [source check](docs/user/GUIDE.md#source-check-and-local-pac)
  does not apply your settings.
- If the page will not open, check its hostname, mode and routing status in
  the popup. If it needs a proxy, check the selected connection and whether
  the proxy is reachable.
- If the page opens with missing images, video or other elements,
  [check the resources requested by that tab](docs/user/GUIDE.md#when-a-page-loads-only-partially).

<a id="firefox-private-windows-en"></a>

#### Allow the extension to run in private windows

In the Firefox menu, open **Add-ons and themes → Extensions** and select
**Runet Censorship Bypass — Revived**. Under **Run in Private Windows**, choose
**Allow**. Return to the extension's Settings. If Firefox closed the tab,
open Settings again. Select **Check again** if the button is shown. Choose your
source again if needed. Review saved changes before selecting **Apply**.

<a id="slow-pages-en"></a>

#### Slow pages

1. Choose one public page that is slow to open. For the report, record its
   address without personal parameters, its site mode and the routing status.
2. Open **DevTools → Network** and disable the cache for the test. Reload
   the page three times in its current mode and record each **Load** time.
   Note if the page fails to load or visible content appears much later.
3. Include the selected source, whether source proxies are enabled, and
   whether you use your own proxy, Tor, WARP or a system VPN. For a custom
   source, give its type only.

Keep your routing settings as they are for the test. Skip comparisons that
would apply other saved changes, edit a rule that affects other sites, or
disable a proxy you need. This includes **Apply all saved changes**. Timings
from your current mode are enough. If useful, attach a reviewed report from
**Import / Export → Export for support**.

### Report a bug

Check [existing reports](https://github.com/aVitomin/runet-censorship-bypass-revived/issues)
and [open the bug form](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new?template=bug_report.yml).
Include browser, OS and extension versions, installation method, steps and
expected/actual results. If a report would help, open
**Import / Export → Export for support**, inspect the file and attach it.
Support reports distinguish saved and verified applied source types
and routing flags; applied settings are unavailable when control is off or
unverified. Flags do not prove proxy reachability or every resource's route.
Keep settings exports, profiles, raw network logs and credentials out of the report.

### Suggest an improvement

Use the [feature request form][feature-request] to describe what you want to do,
what gets in the way, and how you’d like it to work.

### Report a vulnerability

Use the [private GitHub form](https://github.com/aVitomin/runet-censorship-bypass-revived/security/advisories/new).
If the form is unavailable, see [how to request a secure contact](SECURITY.md#report-a-vulnerability)
without sharing details publicly.

[feature-request]: https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new?template=feature_request.yml
