# Политика приватности

[English](#english) · [Разрешения](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PERMISSIONS_AND_PRIVACY.md) · [Помощь](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md)

Политика относится к расширению **Обход блокировок Рунета — Revived**
для настольных Chromium и Firefox. Расширение использует имя сайта и сведения
о сетевых запросах, чтобы выбрать маршрут и при необходимости пройти
авторизацию на прокси. Через API браузера ему могут быть доступны адреса
и идентификаторы запросов.

[Хранение](#что-остаётся-в-браузере) · [Ресурсы сайта](#ресурсы-сайта) · [Сетевые запросы](#что-передаётся-по-сети) · [Экспорт](#перенос-настроек-и-поддержка) · [Удаление данных](#как-удалить-данные)

## Что остаётся в браузере

В профиле хранятся правила сайтов, адреса прокси, введённые для них имена
и пароли, выбор источников, копии данных маршрутизации, применённые настройки
и сведения для восстановления. Служебные записи могут содержать адрес
проверяемого сервера, адрес прокси, время и тип ошибки, сведения о повторной
попытке авторизации. Доступ к профилю может дать доступ и к этим данным.
Хранилище расширения не заменяет зашифрованный менеджер паролей.

В локальной сборке 1.4.0 имена профилей, их назначения и порядок списков хранятся
в браузере. Для крупных наборов RCB использует локальную базу IndexedDB.
До завершения текущих запросов или восстановления настроек могут сохраняться
предыдущие варианты правил. Открытая вкладка настроек помнит до восьми
последних операций с результатом и временем. Для отмены последней массовой
правки она хранит затронутые записи или прежний состав списков до 30 минут.
При закрытии или перезагрузке вкладки эта история исчезает.

Для основной страницы RCB сопоставляет номер вкладки с идентификатором
текущего запроса до его завершения. Если страница не открылась через
назначенный прокси, RCB может
на минуту запомнить в памяти номер обычной вкладки и идентификатор действующих
настроек. Это позволяет показать ошибку в панели. В этой отметке нет адреса
сайта, содержимого страницы или текста сетевой ошибки.

Расширение не внедряет на сайты скрипты аналитики, не читает содержимое
страниц через контентные скрипты и не отправляет разработчику телеметрию,
историю посещений или отчёты о сбоях. В нём нет рекламы и облачной синхронизации.

## Ресурсы сайта

Сбор начинается, только когда вы нажимаете **Начать сбор**. Он охватывает
одну выбранную обычную вкладку и длится не более двух минут.
Сбор остановится раньше, если очередной запрос превысит один из лимитов —
100 дополнительных хостов, 1 000 запросов к ним или 256 одновременно
незавершённых запросов. Из-за лимитов, ограничений браузера и кэша результат
может быть неполным. [Как проверить страницу](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#если-сайт-загружается-не-полностью).

В памяти остаются результат загрузки страницы, имена дополнительных хостов,
типы ресурсов и счётчики запросов и ошибок. Идентификаторы нужны для связи
событий во время сбора. Полные адреса, параметры запроса, заголовки, содержимое,
пароли и исходные тексты сетевых ошибок в результат не записываются.
Результат не входит в отчёт для поддержки и никуда не отправляется.

Список очищается при ручной очистке, закрытии инструмента или исходной вкладки,
переходе этой вкладки на другой хост или через десять минут после начала сбора.
По вашей команде браузер может заново загрузить страницу с обычными для неё
сетевыми запросами и файлами cookie.

Если вы сохраните выбранные хосты, они войдут в настройки как правила
**Через прокси** и могут попасть в файл экспорта. Правила **Напрямую** сохраняются.
После применения новое правило действует на запросы к этому хосту из разных
вкладок. Одно сохранение не включает и не изменяет действующую маршрутизацию.

## Что передаётся по сети

**Сайты и прокси.** Сетевые службы и сайт видят соединение в зависимости
от маршрута. Прокси получает адрес назначения и ту часть трафика, которую
раскрывает его протокол. При обычном туннелировании HTTPS содержимое защищает
TLS между браузером и сайтом. Расширение не добавляет шифрование.

**Авторизация.** При запросе авторизации браузер может передать имя и пароль
соответствующему прокси из применённой конфигурации. Это не учётные данные
для входа на сайт. Firefox обрабатывает запросы авторизации сайта отдельно.
Поддерживается авторизация на HTTP- и HTTPS-прокси. Возможность авторизации
на любом SOCKS-сервере не гарантируется. Если вы выбрали HTTP-прокси, соединение
до прокси может быть незашифрованным. Сохранение новых данных не меняет
действующие настройки до применения. Уже открытые соединения и кэш авторизации
браузера могут ещё использовать старые данные.

**Источники правил.** При загрузке сервер получает обычные сведения о запросе
и видимый ему IP-адрес. Расширение не отправляет на сервер обновлений список
ваших правил и пароли прокси. Адрес пользовательского источника сам может
содержать секретные данные. Не публикуйте его.

- **Chromium.** Встроенные и пользовательские PAC-источники могут обновляться
  по вашей команде, по расписанию и при повторной попытке. Сервер может
  получить метки для проверки кэша. С версии 1.3.1 при проверке встроенного
  источника расширение может запросить и резервные адреса. Для встроенных
  PAC запросы идут без данных входа на сайты и без адреса страницы, с которой
  начат запрос. Перенаправления отклоняются. В версии 1.3.0 эти ограничения
  действуют только для основного адреса Antizapret. Для пользовательских
  адресов браузер может перейти по перенаправлению до проверки конечного адреса.
  Браузер выполняет загруженный PAC для выбора маршрута. При этом возможны
  DNS-запросы. Для локального импорта Antizapret и списка Antifilter расширение
  формирует PAC из данных по своим правилам.
- **Firefox.** В расширение входит набор правил Anticensority. Когда RCB создаёт
  расписание, первая проверка назначается через 5 минут, следующие — каждые
  12 часов. Для Antifilter проверяется его список, в остальных
  режимах возможны обращения к Anticensority, в том числе при ручных правилах
  и локальном Antizapret. При включённой маршрутизации учитывается применённый
  источник, при выключенной — сохранённый. Подготовка данных не означает их
  установку. Для Anticensority используются два заданных адреса на
  `anticensority.github.io` и `raw.githubusercontent.com`. Допускается до трёх
  перенаправлений только между этими адресами. Конечный адрес проверяется.
  Запросы не содержат данных входа на сайты и адреса предыдущей страницы.
  Firefox проверяет формат, размер, дату и контрольные суммы данных.
  Загруженный PAC не выполняется как программа. Проверки не удостоверяют
  подпись автора.
- **Antizapret.** При загрузке правил браузер обращается к серверу источника.
  С версии 1.3.1 RCB ограничивает такие запросы до одного в минуту на профиль.
  В профиле сохраняются время попытки и номер следующего адреса.
  В Chromium проверенный файл может остаться в памяти до минуты для применения
  без повторной загрузки.
  При импорте он читает выбранный файл на устройстве. В Firefox кнопка
  **Проверить источник** проверяет локальную копию. Если для правила нужен
  IP-адрес, DNS-сервер Firefox может получить имя сайта. В Chromium
  онлайн-источник может использовать прокси провайдера. С локальными правилами
  Antizapret в режиме **Авто** через ваше подключение могут идти и публичные
  домены вне списка. Для исключений выберите **Напрямую**.
- **Antifilter.** При выборе источника оба браузера могут загрузить список
  точных имён с `https://antifilter.download/list/domains.lst` при подготовке
  и плановой проверке. Перенаправления отклоняются. Запросы не включают данные
  входа на сайты и адрес предыдущей страницы. Расширение проверяет формат,
  размер, даты, число правил и контрольные суммы SHA-256. Список не содержит
  прокси и не выполняется как код. Использование ваших подключений для
  сайтов из списка требует отдельного разрешения в настройках.
  В 1.3.1 при повторной проверке RCB может передать Antifilter дату предыдущей
  версии списка в заголовке `If-Modified-Since`. Если файл не изменился,
  RCB проверяет сохранённые данные на устройстве.
- **Rulist (по желанию, с 1.3.1).** Если вы разрешили резерв и Antifilter
  недоступен или его данным больше 7 дней, RCB запрашивает у `api.github.com`
  дату и идентификатор последней правки файла `bol-van/rulist/reestr_hostname.txt`.
  Если нужен файл, RCB получает эту версию с `raw.githubusercontent.com`.
  GitHub видит сетевой IP-адрес, время и путь запроса. RCB не добавляет
  историю посещений, ваши правила, данные входа или адрес открытого сайта.
  Списки могут отличаться. RCB хранит проверенные данные и сведения об
  источнике локально. Чтобы остановить новые запросы к Rulist, снимите
  флажок резерва и сохраните настройки. При проверке или загрузке до
  сохранения в Firefox действует текущий выбор в форме.

Обновление данных не включает выключенную маршрутизацию и не применяет
ожидающие изменения. Во время работы обновляется действующий источник.
Время последней проверки и дата самих данных могут отличаться.

**Проверка соединения.** Firefox по вашей команде отправляет GET-запрос
к подходящему сайту с явным правилом **Через прокси** и останавливается
на перенаправлении. Chromium может проверять сайт после применения такого
правила в панели, повторять проверку, пока она актуальна, и следовать
перенаправлениям. Запрос может дойти и до сервера перенаправления.
Во время такой проверки браузер не передаёт данные входа на сайт и адрес предыдущей страницы.
Подходящий прокси всё ещё может запросить авторизацию. Проверка одного
соединения не подтверждает маршрут каждого запроса.

## Перенос настроек и поддержка

**Экспорт настроек** сохраняет файл на устройстве. В него входят сохранённые
правила сайтов, область их действия и адреса прокси. В нём нет несохранённых
правок, имён пользователей и паролей прокси, адресов пользовательских
источников, произвольных примечаний, загруженных списков и активного состояния.
По правилам можно узнать о ваших интересах, поэтому храните этот файл у себя.

В «Правилах сайтов» можно [добавить список доменов](../user/GUIDE.md#добавить-сайты-списком).
RCB обрабатывает вставленный текст или выбранный файл на устройстве.
Исходный текст, комментарии и пропущенные строки в настройки не записываются.
Кнопка копирования помещает выбранный перечень в системный буфер обмена.
При выгрузке TXT в файл попадают имена сайтов и поддерживаемые шаблоны.
При переносе через JSON сохраняются также связи правил с подключениями
и порядок списков. Имена профилей и списков создаются заново.

Сборка 1.4.0 читает файлы JSON до 4 МиБ в формате v1 и до 16 МиБ
в компактном формате v2. При экспорте в v1 RCB учитывает пределы 1.3.1 —
1 МиБ на файл и до 5 000 записей в каждом разделе. Для больших наборов
и профилей RCB создаёт файл v2. Размер файла и объём правил, которые можно
сохранить в новом профиле, проверяются отдельно.
Перед заменой RCB показывает изменения, недостающие данные и неподдерживаемые
поля. Настройки заменяются после подтверждения. Сам импорт не обращается к сети.
Введите недостающие
учётные данные или подтвердите, что они не нужны. Чтобы изменить действующие
правила, отдельно примените настройки.

**Экспорт для поддержки** создаёт другой файл. В нём указаны время экспорта,
версии браузера и расширения, язык, платформа, локальный статус источника
и состояние маршрутизации. При выгрузке RCB не проверяет связь с источником
или прокси. Для сохранённых и подтверждённых действующих настроек указаны
тип источника и шесть логических параметров. Пользовательский источник отмечен
без имени и адреса. Когда управление отключено или не подтверждено, действующие
настройки в отчёт не включаются.

Отчёт не содержит правил сайтов, адресов прокси и источников, имён пользователей,
паролей, cookie, истории посещений, сетевых журналов и внутренних идентификаторов
применённых настроек. Импортировать отчёт как настройки нельзя.
Проверьте файл, текст и снимки экрана перед отправкой. При публикации на GitHub
указанные вами данные станут доступны GitHub и читателям обращения.

## Разрешения и использование данных

Для маршрутизации и авторизации расширению нужен доступ к сетевым запросам.
Firefox требует доступ к приватным окнам, поскольку настройка прокси действует
на весь браузер. Выдаёте разрешение только вы. При его отзыве маршрутизация
может быть заблокирована до восстановления доступа или выключения управления
прокси расширением. Доступ к ограниченным сайтам регулируется отдельно.

В Firefox заявлены данные аутентификации и сведения о посещаемых адресах.
В Chrome Web Store дополнительно указаны события сетевых запросов и ошибки
для авторизации и проверки соединений. Расширение не регистрирует нажатия
клавиш, движения мыши и действия на странице.

Данные используются только для описанных функций в соответствии с
[правилами ограниченного использования данных Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
Разработчик не продаёт их, не использует и не передаёт для рекламы, постороннего
профилирования, оценки кредитоспособности или выдачи займов. У разработчика
нет сервиса для просмотра ваших посещений или учётных данных. Получатели
могут прочитать сведения, которые вы сами отправите в поддержку.

## Как удалить данные

Чтобы изменить действующие правила, отредактируйте или удалите их и нажмите
**Применить**. Выключение маршрутизации сохраняет настройки. При удалении
расширения браузер обычно удаляет его локальные данные. Скачанные файлы,
кэш браузера и переданные другим людям копии останутся. Расширение не создаёт аккаунт на сервере разработчика
и не хранит там резервную копию ваших данных.

Расширение управляет прокси браузера. Оно не предоставляет VPN и не гарантирует
доступность сайта, анонимность, сокрытие IP-адреса или отсутствие DNS-запросов.
При некоторых сбоях PAC или браузера Chromium может подключиться напрямую.
В Firefox резервная блокировка может совпасть с адресом работающей локальной
службы. Она не защищает от вредоносного ПО на устройстве.

[Задать вопрос](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md) · [Сообщить об уязвимости приватно](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SECURITY.md).
Не публикуйте пароли, профили браузера или полные адреса с токенами.

## English

This notice covers the desktop Chromium and Firefox editions of Runet Censorship
Bypass — Revived. [Installation](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/INSTALLATION.md#english-summary) · [Русский](#политика-приватности)

### Data used in your browser

The extension uses the current site's hostname and network-request metadata to
select routes and handle proxy authentication. Browser APIs can provide request
URLs and identifiers. The extension does not collect browsing history. The
extension does not inject analytics scripts into websites or read page content
through content scripts, and it has no telemetry, advertising, crash-report
upload or developer analytics endpoint.

Browser-local storage holds saved rules, proxy addresses and optional
credentials, selected sources, cached routing artifacts, applied settings and
recovery metadata. Limited operational records may include a connection-check
target origin, proxy endpoint, timestamps, failure categories and request-bound
authentication retry state. These are not exported as browsing history or
uploaded to a developer service. Storage is local, not an encrypted password
vault or cloud synchronization service. People/software with access to your
browser profile may be able to access it.

The local 1.4.0 build stores profile names, assignments and ordered lists locally.
Large sets use IndexedDB. Older rule versions may be retained while requests
finish or recovery is pending. The open settings tab shows the last eight
settings operations, times and outcomes. It keeps the affected rules or list
contents for one undo for up to 30 minutes. Closing or reloading that page
discards this history.

For a top-level navigation, RCB matches the tab ID to the current request
identifier until the request finishes. If the assigned proxy fails, the extension
can keep the affected regular tab's ID and active configuration identifier
in memory for up to one minute per tab. The popup warning holds no site
address, page content or raw network error.

### Optional website resource helper

Capture starts when you select **Start capture** and covers one selected
non-private tab for up to two minutes. It stops early if another request would
exceed 100 additional hosts, 1,000 requests to those hosts or 256 requests
pending at once. [How to check a page](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#when-a-page-loads-only-partially).

The helper keeps the page load outcome, external hostnames, coarse resource
types and request and failure counts in memory. It uses request IDs only to
match events during capture. It does not retain full URLs, queries,
headers, bodies, credentials or raw request errors, write captured results to
browser storage, include them in support reports or send them to a service.
Clear, closing the tool or source tab, navigating the source to another host,
or ten minutes from capture start erase the result. Browser restrictions and
cache can make observations incomplete. Reload source tab reloads that page
only when the user requests it, with ordinary website traffic and cookies.

Saving explicitly selected hosts adds normal browser-wide Saved Proxy rules;
those chosen rules then follow ordinary local storage/export behavior below.
Existing Direct rules remain unchanged. Saving does not apply or enable routing.

### Data that leaves the browser

- **Routed traffic.** The site and network services see the connection for
  the chosen route. A proxy receives the destination and the traffic its
  protocol exposes. In a normal HTTPS tunnel, TLS between the browser and
  the site protects the page contents. The extension adds no encryption.
- **Proxy authentication.** The browser can supply the username and password
  from the applied configuration to a matching proxy that requests them.
  The extension does not submit these credentials to a website login or upload
  them to the developer. Firefox handles website login separately. Saving new
  credentials leaves the old ones active until you select **Apply**.
  Existing connections and browser caches can continue using old credentials.
  HTTP and HTTPS proxy authentication are supported. Support for every SOCKS
  authentication method is not guaranteed. A connection to an HTTP proxy
  can expose credentials in transit.
- **Antizapret.** The source server receives the visible IP address when you
  download rules. From 1.3.1, RCB limits requests for this file to once
  per minute per profile. It stores the attempt time and the next address
  index locally. Chromium can keep a verified check result in memory for up
  to a minute so Apply can use it without another download.
  Import reads a file on your device. In Firefox, **Check
  source** checks the local copy. When a rule needs an IP address,
  Firefox can use its configured DNS resolver for a hostname
  lookup. The resolver can receive that hostname. Chromium can use the proxies
  of the online Antizapret source. With local Antizapret rules, **Auto** can send
  public hosts through your proxy even when they are outside the list. Choose
  **Direct** for exceptions.
- **Chromium routing sources** can refresh manually, on a schedule or on retry.
  The source server receives the requested address and ordinary connection
  metadata, including a network-visible IP address and possible cache validators.
  Starting in 1.3.1, a built-in PAC check can try backup addresses. Built-in
  PAC requests omit website credentials and the referrer and reject redirects.
  In 1.3.0 these restrictions apply only to the primary Antizapret URL.
  For custom sources the browser may follow a redirect before the extension
  checks the final URL. Chromium runs downloaded provider PAC in its PAC engine, which
  can trigger DNS lookups. For local Antizapret imports and Antifilter, the
  extension generates PAC from parsed data. Keep custom source URLs private
  because they can contain sensitive access information. Provider updates do
  not upload your site rules or proxy passwords.
- **Firefox routing data** includes a bundled Anticensority dataset. When RCB
  creates a schedule, the first check is due five minutes later. Further checks
  are scheduled every 12 hours. Firefox checks Antifilter when selected and
  otherwise can contact Anticensority, even in manual or local Antizapret mode.
  The applied source takes precedence while routing is on. The saved source is
  used when routing is off. Anticensority uses two fixed HTTPS addresses on
  `anticensority.github.io` and `raw.githubusercontent.com`. The servers receive
  ordinary request metadata, including a network-visible IP address. Requests omit
  website credentials and referrer and allow at most three redirects, each to
  one of the two exact configured source URLs. The final URL is validated too.
  Requests do not upload your rules or proxy credentials as update data.
  The extension validates format, size, source date and locally computed
  hashes without executing downloaded PAC JavaScript. These checks do not
  establish an author's cryptographic signature; the separate signed update
  channel is unconfigured. Updates do not enable routing when off or apply
  pending user settings when on. These requests can still occur in manual
  mode. Provider installation is deferred while either the saved or the
  active settings use manual mode.
- **Antifilter.** Both browsers download an exact-host domain
  list from https://antifilter.download/list/domains.lst when this source is
  selected, including manual preparation and scheduled checks. Requests omit
  website credentials and referrers and reject redirects. The server receives
  ordinary connection metadata, including a network-visible IP address.
  Requests do not upload site rules or proxy credentials as update payloads.
  Format, size, dates, rule counts and locally computed SHA-256 hashes are
  checked before the data is stored locally. No downloaded JavaScript is
  executed to import this list. These checks do not authenticate an author's
  signature. The list includes no proxy service. Using your connections for
  those sites requires your consent. From 1.3.1, RCB may send the previous
  Antifilter file date in the `If-Modified-Since` header. When the file is
  unchanged, RCB verifies the saved data locally.
- **Rulist (optional, from 1.3.1).** If you enable the backup and Antifilter
  is unavailable or its list is over 7 days old, RCB asks `api.github.com`
  for the date and ID of the latest commit to `bol-van/rulist/reestr_hostname.txt`.
  If needed, RCB downloads that revision from `raw.githubusercontent.com`.
  GitHub sees the network-visible IP address, request time and path.
  RCB does not include browsing history, site rules, sign-in details or the
  current site address. The lists may differ. RCB stores verified data and
  source metadata locally. Clear the backup checkbox and save to stop new
  Rulist requests. In Firefox, an explicit source check or download before
  saving uses the checkbox in the form.
- **Updating data.** The popup uses the existing updater and adds no
  telemetry or scheduled tasks. It refreshes the applied source without
  applying pending edits or switching routing on. The source date and time
  of the last successful check are separate. Manual mode disables the popup
  update action. Scheduled requests in Firefox can still occur.
- **Connection checks.** At your request, Firefox sends a GET request to an
  eligible site with an explicit **Proxy** rule. It omits credentials and the referrer, does
  not follow redirects and discards the body. Chromium can check after popup
  Proxy Apply and repeat checks of an established target while it remains
  relevant to the applied configuration. Chromium also omits website
  credentials/referrer but can follow redirects. Checks can therefore contact
  the destination and, on Chromium, redirect recipients. A matching proxy can
  still request and receive configured proxy authentication. A check is not a
  telemetry request or proof of every request's route.
- **Files and support.** Export downloads a local file. You decide whether
  and where to share it. When you open a GitHub support link or attach a file,
  GitHub and the recipients handle your information under their own policies.

### Import and export

**Export settings** saves your site rules, their scope and proxy addresses.
The file excludes unsaved edits, usernames, passwords, custom source URLs,
notes, labels, downloaded lists, PAC files and active state. A file can reveal
your interests or network configuration. Keep it private. This export cannot
restore the entire profile or synchronize installations.

When you [add sites from a list](../user/GUIDE.md#add-sites-from-a-list),
RCB processes pasted text or the selected file on your device. It saves new
rules after confirmation. The original text, comments and skipped lines
are not stored in your settings.

Copy sends the selected list to the system clipboard. TXT export includes
hostnames and supported patterns. A JSON transfer also preserves assignments
and list order. It generates new profile and list names on import.

Version 1.4.0 reads v1 JSON files up to 4 MiB and compact v2 files up to
16 MiB. It writes v1 within the 1.3.1 limits of 1 MiB per file and 5,000
entries per section. Larger sets and profiles use v2. The file size and
the number of rules a new profile can save are checked separately.
Import shows changes, missing
credentials and unsupported fields, and asks before replacing saved settings.
Import itself makes no network requests and does not apply settings or enable routing.
Missing credentials must be re-entered or explicitly marked unnecessary before
an enabled incomplete profile can be applied. Existing active settings continue
until a separate successful Apply.

**Export for support** creates a diagnostic file with the export time,
browser and extension versions, language, platform, local source status
and routing status. Exporting it does not test the connection to the source
or proxy. For saved and verified active settings it includes only
a source identifier and six on/off flags. Custom sources are marked as
custom without names or URLs. The active settings section is absent when
control is off or unverified.

The report excludes importable configuration, site rules, proxy addresses,
source URLs, usernames, passwords, cookies, browsing history, raw network
logs and internal generation identifiers. You cannot import it as settings.
Inspect the report, screenshots and your message before sharing them.

### Permissions and private windows

Broad host/network access is used for routing and proxy authentication, not for
advertising or harvesting page contents. Details are in the
[permission audit](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PERMISSIONS_AND_PRIVACY.md).
Firefox declares `authenticationInfo` and `browsingActivity` because proxy
authentication and destinations can be transmitted as part of routing.

Firefox requires private-window access because its browser-wide proxy setting
also affects those windows. The extension cannot grant the permission itself.
If permission is revoked, routing may be blocked until you turn the extension's
proxy control off or restore access. Restricted-site access is separate, and
privileged browser pages are outside ordinary site routing.

### Limited use of user data

In line with the Limited Use requirements of the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use),
user data is used only to provide the disclosed website-routing,
proxy-authentication, source-update and connection-check features.
The developer does not sell user data,
use or transfer it for advertising, unrelated profiling, creditworthiness or
lending, or provide a service for human access to browsing activity or credentials.
Transfers to selected sources, proxies and connection-check destinations are
limited to the functions described above. Support recipients can read what
you choose to share. Keep credentials and private configuration out of reports.

In the Chrome Web Store disclosure, authentication information covers proxy
credentials. Web history covers destinations used for routing. User activity
covers network-request events and errors used for authentication and connection
handling. The extension does not track mouse movements, keystrokes or page
interactions. These disclosures also cover local processing.

### Retention, controls and limitations

Edit or remove saved settings and Apply when you want active routing to change.
Turning routing off releases the extension's proxy setting; it does not erase
saved settings. Removing the extension normally removes its browser-local
storage. Separately downloaded export files, browser caches, and files you
shared with others are not removed by uninstalling the extension. The product
does not provide a server-side account or a developer-held cloud backup to delete.

The extension is not a VPN service and does not guarantee bypass, connectivity,
anonymity, encryption, IP hiding, DNS-leak prevention or security protection.
Chromium can connect directly on some browser/PAC failures. Firefox's blocking
fallback has a possible collision with a local service; it is not protection
against compromised local software. Data availability and an active status
do not verify a proxy connection.

### Contact

For general questions, use the [support forms](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose).
For a possible vulnerability, follow the
[security policy](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SECURITY.md)
and use [private reporting](https://github.com/aVitomin/runet-censorship-bypass-revived/security/advisories/new).
Do not put secrets, private configuration, full URLs with tokens, or browser
profiles in public reports. Use the policy's contact-only fallback if private
reporting is unavailable.
