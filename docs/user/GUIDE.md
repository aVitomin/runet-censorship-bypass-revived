# Руководство пользователя

[Установка и загрузки](INSTALLATION.md) · [Помощь](../../SUPPORT.md) · [English](#english-summary)

[Первый запуск](#первый-запуск) · [Прокси для одного сайта](#выбрать-маршрут-сайта) · [Страница загружается частично](#если-сайт-загружается-не-полностью)

В панели версии 1.3.0 вы увидите **RCB** — сокращение от Runet Censorship Bypass.
*Revived* обозначает возрождённую версию проекта. В версии 1.2.1 названия некоторых
кнопок отличаются. Если для сайта уже есть несколько правил, проверьте
их в настройках перед сменой режима.

## Первый запуск

### Chromium

1. Нажмите значок расширения и откройте **Настройки → Обзор**. В мастере выберите
   источник, например Antizapret, если он доступен на вашем подключении. Нажмите
   **Продолжить**. Дополнительные источники можно настроить в разделе
   **Источник правил**.
2. Проверьте требования выбранного источника.
   - **Antizapret** может использовать прокси этого провайдера для подходящих
     сайтов. Если прокси источника включены, свой сервер добавлять не нужно.
     Если выключены, включите их или настройте свой прокси и правила.
   - Если хотите открывать сайты из списка **Anticensority** через прокси,
     запустите совместимую локальную службу, например Tor. Чтобы использовать
     свой прокси, добавьте собственные правила.
   - **Antifilter** даёт список точных имён сайтов. Включите своё подключение
     для правил **Через прокси** и разрешите использовать его для сайтов из списка.
     Нажмите **Применить**. Расширение загрузит список, если его ещё нет.
   - **Только мои правила и подключения** подходит для ручного выбора сайтов.
     Для правила **Через прокси** нужно включённое подключение.
3. Сохраните изменения и нажмите **Применить**. Новые правила начнут действовать после применения.

### Firefox

1. Нажмите значок расширения и откройте **Настройки → Обзор**. При первом запуске разрешите расширению работу
   в приватных окнах. Это требуется для общей настройки прокси Firefox.
   Если Firefox закроет вкладку, снова откройте настройки.
2. Выберите источник и нажмите **Продолжить**.
   - **Antizapret** использует правила источника, DNS Firefox и ваш прокси.
     Нажмите **Загрузить правила Antizapret**. Если сервер не выдаёт файл с
     вашего подключения, нажмите **Импортировать PAC-файл** и выберите
     поддерживаемый файл Antizapret до 2 МиБ. Включите своё прокси-подключение
     и параметр **Использовать прокси провайдера**. В этом режиме **Авто** направляет публичные домены через
     ваш прокси, в том числе домены вне списка. Для исключения добавьте правило
     **Напрямую**.
   - Для прокси-маршрутов **Anticensority** запустите совместимую службу,
     например Tor, и подтвердите её запуск.
   - Для **Antifilter** загрузите список, включите своё подключение и разрешите
     использовать его для сайтов из списка.
   - Для собственных правил выберите **Только мои правила и подключения**.
3. Сохраните настройки и нажмите **Применить**. Загрузка и импорт Antizapret
   подготавливают правила. Пока идёт загрузка, можно менять настройки или
   выключить маршрутизацию. Только **Применить** переключает действующую
   маршрутизацию. Если файл не загрузился или не прошёл проверку, действующие
   правила сохраняются. Если запросу нужен DNS или прокси и они недоступны, Firefox покажет
   ошибку соединения.

### Antizapret через настройки браузера

Если хотите использовать исходный PAC Antizapret, отключите маршрутизацию
в RCB и укажите `https://p.thenewone.lol:8443/proxy.pac` в системных настройках
прокси Chromium или в настройках соединения Firefox. Доступ к файлу зависит от IP-адреса вашего подключения. Если текущая сеть или VPN не даёт доступа,
проверьте подключение либо выберите другой источник в расширении. Правила
RCB действуют только при включённой маршрутизации в расширении.
[Официальная инструкция Antizapret](https://antizapret.prostovpn.org/).

### Проверка источника и локальный PAC

В разделе **Источник правил** нажмите **Проверить источник**. Если сетевой источник недоступен, расширение покажет причину ошибки или HTTP-код. В Chromium проверяется
первый адрес. Действующие правила сохраняются. Обновление базы
и применение настроек остаются отдельными действиями.
Для Antizapret в Firefox проверка показывает, готовы ли правила в расширении.
Чтобы обратиться к серверу источника, нажмите **Загрузить правила Antizapret**.

В Chromium откройте **Источник правил**. В разделе **Антизапрет (локальный файл)**
найдите **Импортировать доверенный PAC-файл Антизапрета** и выберите файл
поддерживаемого формата до 2 МиБ. После импорта источник будет сохранён.
Включите свой прокси, сохраните изменения и нажмите **Применить**. В режиме
**Авто** публичные домены, включая домены вне списка, идут через настроенный
прокси. Для исключений задайте **Напрямую**. При ошибке выполнения PAC Chromium
может подключиться напрямую. Для обновления импортируйте свежий файл.

Для другого доверенного PAC отдельная проверка файла в Chromium проверяет
кодировку и наличие функции `FindProxyForURL`. Чтобы использовать его как
собственный источник, отдавайте файл с локального сервера на `127.0.0.1`,
укажите его HTTP-адрес, сохраните настройки и нажмите **Применить**.
Чтобы выполнить доверенный локальный PAC средствами Firefox, отключите
маршрутизацию в RCB и укажите `file:///C:/путь/proxy.pac` в поле
**URL автоматической настройки прокси**. Для использования правил Antizapret в
самом RCB выберите **Импортировать PAC-файл** в настройках источника.
[Инструкция Firefox](https://support.mozilla.org/en-US/kb/connection-settings-firefox).

### Проверка и передача данных

Дождитесь, когда маршрутизация включится, и откройте или перезагрузите сайт,
который входит в список источника или совпадает с вашим правилом. Проверьте
режим сайта в панели расширения и убедитесь, что страница загружается.
В мастере можно отметить результат своей проверки.
В Firefox кнопка **Проверить соединение** в разделе **Обслуживание** проверяет
последний подходящий сайт с явным правилом **Через прокси**.

Расширение выбирает маршрут. При использовании прокси браузер отправляет ему
адрес назначения и трафик, доступный протоколу. Подходящий прокси может
получить настроенные для него учётные данные в ответ на запрос аутентификации.
При обычном туннелировании HTTPS прокси видит адрес назначения, а TLS между
браузером и сайтом защищает содержимое страницы. TLS до HTTPS-прокси
защищает соединение браузера с самим прокси. [Документация Chromium о прокси](https://chromium.googlesource.com/chromium/src/+/main/net/docs/proxy.md) ·
[RFC 9110 о туннелях CONNECT](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.6).

Запросы за данными маршрутизации отдельно обращаются к серверам источника.
Сервер получает обычные данные подключения, например IP-адрес. Выполняемая
расширением проверка соединения обращается к проверяемому сайту. Телеметрии
разработчика и облачной синхронизации нет.
[Политика приватности](../release/PRIVACY.md).

### Выбрать маршрут сайта

Откройте обычную вкладку и нажмите значок расширения. Проверьте имя сайта.
**Авто** следует источнику и применимым правилам, **Через прокси** требует
настроенного подключения, **Напрямую** открывает сайт в обход прокси расширения.
Для одного хоста выберите **Только этот хост** в Chromium или **Точный хост**
в Firefox. Проверьте область перед применением, затем перезагрузите сайт.

Если нужное правило уже сохранено в настройках, оставьте переключатель режима
и область как есть. Сохранённое правило начнёт действовать после успешного
применения. Проверьте остальные сохранённые изменения и, когда будете готовы
применить их вместе, нажмите **Применить все сохранённые изменения**.

Если для сайта подходят несколько правил, приоритет у режима **Напрямую**.
Откройте **Правила сайтов** и проверьте каждую запись. Перед удалением или
изменением правила с поддоменами проверьте шаблон в подтверждении. Изменение
коснётся и других сайтов, которые подпадают под это правило. Если на других
поддоменах уже есть правила, выберите область одного хоста или подтвердите
изменение для всего домена.

В Chromium импортированные правила тоже видны в разделе **Правила сайтов**.
Шаблон `*` охватывает все сайты. Меняйте его только в этом разделе.
Firefox не принимает такой шаблон при импорте. Проверьте правила в исходном
профиле, прежде чем переносить настройки.

### Обновить данные маршрутизации

Откройте подробности в панели или раздел **Обслуживание** в настройках.
Дата данных относится к самой базе, время успешной проверки — к обращению
за обновлением. Проверка источника, обновление данных и применение сохранённых
настроек — отдельные действия.

### Если сайт загружается не полностью

Если основная страница открывается, но не видны изображения, видео или другие
элементы, откройте панель расширения в этой обычной вкладке и нажмите
**Ресурсы сайта** внизу панели. В 1.2.1 сначала раскройте **Подробности**
в Chromium или **Диагностика и сведения** в Firefox.

1. Нажмите **Начать сбор**, затем **Перезагрузить исходную вкладку**. Повторите
   действие, при котором пропадает содержимое, и нажмите **Остановить и посмотреть**.
2. Сбор охватывает запросы из выбранной вкладки к другим хостам. Запросы к хосту
   самой страницы исключены, поэтому список может быть пустым. В списке может
   появиться хост, на который перенаправлен ресурс. Если на другой хост
   перенаправилась сама страница, начните новый сбор с конечной страницы.
3. По числу ошибок видно, запросы к каким доменам стоит проверить. Причину и маршрут
   проверяйте отдельно. Если ресурсу нужен прокси, включите в разделе
   **Прокси-подключения** (**Прокси-соединения** в Firefox 1.2.1) подключение
   для правил **Через прокси** и сохраните настройки. Вернитесь в **Ресурсы
   сайта**. Если доступна кнопка **Проверить ещё раз**, нажмите её. В 1.2.1
   снова запустите и остановите сбор.
4. Если для хоста уже показано правило **Напрямую** или **Через прокси**,
   откройте **Правила сайтов** и проверьте, какая точная запись или шаблон
   охватывает хост. В 1.2.1 правило **Через прокси** в результатах подписано
   как **Прокси**. Для строки с правилом выбор недоступен. Если флажок доступен,
   отметьте нужный хост и нажмите **Сохранить выбранные правила**. Для CDN
   выбирайте только нужный хост. В настройках проверьте все сохранённые
   изменения и нажмите **Применить**. После применения точное правило влияет
   и на запросы к этому хосту с других сайтов.

Если не открывается сама страница, начните с [проверки режима и подключения](../../SUPPORT.md#сначала-проверьте).
Для медленных страниц есть [инструкция по замеру загрузки](../../SUPPORT.md#slow-pages).

### Перенести настройки или обратиться за помощью

В разделе **Импорт / Экспорт** экспортируйте настройки для переноса между
установками. Файл содержит правила сайтов и адреса прокси. При импорте
проверьте предварительный просмотр и отдельно примените сохранённый результат.
Для обращения в поддержку откройте **Импорт / Экспорт → Экспорт для поддержки**
и просмотрите скачанный отчёт. В нём указаны версия браузера и расширения,
тип источника и состояние маршрутизации. Правила сайтов, адреса прокси и
учётные данные в отчёт не входят. [Как сообщить о проблеме](../../SUPPORT.md#сообщить-об-ошибке)

## English summary

[Install or update](INSTALLATION.md#english-summary) · [Help](../../SUPPORT.md#english)

[Chromium setup](#chromium-1) · [Firefox setup](#firefox-1) · [Set a proxy for one site](#site-rules-and-routing-data) · [When a page loads only partially](#when-a-page-loads-only-partially)

In the 1.3.0 panel, **RCB** stands for Runet Censorship Bypass.
*Revived* identifies this edition. Some labels differ in 1.2.1.
If several rules already match a site, review them in Settings before
changing its mode.

### Chromium

1. Open the extension panel and select **Settings → Overview**. In the guide, select
   a source such as Antizapret if it works on your connection. Select
   **Continue**. Open **Routing source** for the full source settings.
2. Check what the selected source requires.
   - **Antizapret** can use its provider's proxies for matching sites. With
     source proxies enabled, you can start without adding your own server.
     If source proxies are off, turn them on or set up a proxy and site rules.
   - For **Anticensority** proxy routes, start a compatible local service such
     as Tor. Use your own site rules with your own proxy.
   - **Antifilter** provides an exact-host list. Enable a connection for
     **Proxy** rules and allow its use for listed sites. Apply downloads
     source data if it is not ready yet.
   - **Only my rules and connections** lets you control routes with your own
     site rules. A **Proxy** rule needs an enabled connection.
3. Save changes and select **Apply**. Routing stays off until you apply.

### Firefox

1. Open **Settings → Overview** from the extension panel. On a new installation, allow the extension
   to run in private windows. Firefox requires this for browser-wide proxy
   settings. If Firefox closes Options, reopen it from the extension.
2. Choose a source and select **Continue**.
   - **Antizapret** uses the source rules, Firefox DNS and your own proxy.
     Select **Download Antizapret rules**. If the server cannot serve the file
     on your connection, select **Import PAC file** and choose a supported
     Antizapret file up to 2 MiB. Enable your own proxy connection and turn on
     **Use provider proxies**. In
     this mode, **Auto** sends public domains through your proxy, including
     domains outside the list. Add a **Direct** rule for any exception.
   - For **Anticensority** proxy routes, start a compatible service such as Tor
     and confirm that it is running.
   - For **Antifilter**, download the list, enable your connection and allow it
     for listed sites.
   - To set your own rules, choose **Only my rules and connections**.
3. Save settings and select **Apply**. Downloading or importing Antizapret
   prepares the rules. You can change settings or turn routing off while the
   download runs. **Apply** switches active routing. An unavailable or
   invalid file leaves active rules in place. A protected request fails if a
   required DNS check fails or the configured proxy is unavailable.

### Antizapret through browser settings

To use the original Antizapret PAC, turn off routing in RCB and enter
`https://p.thenewone.lol:8443/proxy.pac` in Chromium's system proxy settings
or Firefox's connection settings. Availability depends on the IP address
the browser uses to fetch it. If your current network or VPN cannot reach
the PAC, check the connection or select another source in the extension.
RCB's site rules apply when routing in the extension is enabled.
[Official Antizapret setup](https://antizapret.prostovpn.org/).

### Source check and local PAC

Open **Routing source** and select **Check source**. For an online source,
a failed check shows the HTTP status or the reason it failed. Chromium checks
the first address. Active rules stay in place. Updating routing
data and applying settings remain separate actions.
For Antizapret in Firefox, the check shows whether rules are ready in the
extension. Select **Download Antizapret rules** to contact the source server.

In Chromium, open **Routing source**. Under **Antizapret (local file)**,
use **Import a trusted Antizapret PAC file** and choose a supported file up to
2 MiB. A successful import saves that source. Enable your own proxy, save any
changes and select **Apply**. In **Auto**, public hostnames, including those
outside the list, use your configured proxy. Use **Direct** for exceptions.
If Chromium cannot run the routing script, it can connect directly. To update
the rules, import a fresh file.

For other trusted PAC files, Chromium's file check verifies UTF-8 and the
presence of a `FindProxyForURL` function. To use one as a custom source, serve
it on `127.0.0.1`, enter the local HTTP URL, save and select **Apply**.
To run a trusted local PAC through Firefox itself,
turn off routing in RCB and enter `file:///C:/path/proxy.pac` under
**Automatic proxy configuration URL**. To use Antizapret rules in RCB,
select **Import PAC file** in the source settings.
[Firefox connection settings](https://support.mozilla.org/en-US/kb/connection-settings-firefox).

### Verification and data flows

Wait for routing to turn on, then open or reload a site covered by the source
or one of your rules. Check its mode in the popup and confirm the page loads.
You can record the result of your check in the setup guide.
In Firefox, **Check connection** under **Maintenance** tests the last eligible
site with an explicit **Proxy** rule.

The extension selects the route. For proxied requests, the browser sends the
proxy the destination and the traffic exposed by the proxy protocol. A matching
proxy can receive the credentials configured for it in response to an
authentication challenge. For a normally tunneled HTTPS site, the proxy sees
the destination while TLS between the browser and the site protects page
content. TLS to an HTTPS proxy protects the browser's connection to the proxy.
[Chromium proxy documentation](https://chromium.googlesource.com/chromium/src/+/main/net/docs/proxy.md) ·
[RFC 9110 on CONNECT tunnels](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.6).

Routing-data downloads contact the source servers separately. The server
receives ordinary connection metadata such as IP address. An extension
connection check contacts the site being checked. The extension has no
developer telemetry or cloud synchronization.
[Privacy notice](../release/PRIVACY.md).

### Site rules and routing data

Open the toolbar popup on a regular website. Check the hostname, then select
**Auto**, **Proxy** or **Direct**. Proxy needs an enabled connection. For a
single host, choose **This host only** in Chromium or **Exact host** in Firefox.
Check the scope before applying the rule, then reload the site.

If you already saved the rule in Settings, leave the popup mode selector and
scope as they are. The saved rule takes effect after a successful apply.
Review the other saved changes. When you are ready to apply them together,
select **Apply all saved changes**.

If several rules match, **Direct** takes priority. Open **Site rules** to
review the entries individually. Before changing or removing a wildcard,
check the pattern in the confirmation. The change also affects other sites
covered by that rule. When other subdomains already have rules, choose one
host or confirm the change for the entire domain.

Chromium also lists imported entries in **Site rules**. The `*` pattern
covers all sites. Edit it only in that section. Firefox does not accept
this pattern on import. Review the original rules before transferring settings.

Use the popup details or **Maintenance** for routing data. The source date
and the last successful check describe different events.

### When a page loads only partially

If the main page opens but images, video or other elements are missing, open
the extension popup in that regular tab. Select **Website resources** at
the bottom of the panel. In 1.2.1, expand **Details** in Chromium or
**Diagnostics and details** in Firefox first.

1. Select **Start capture**, then **Reload source tab**. Reproduce the missing
   content and select **Stop and review**.
2. Capture observes requests in the selected tab to other hosts. The page's
   own host is excluded, so the list can be empty. A resource redirect can add
   its destination host to the list. If the page itself redirects to a different
   host, start a new capture from the destination page.
3. Failure counts show which domains to investigate. Check the cause and
   route separately. If a resource needs a proxy, enable a connection for
   **Proxy** rules under **Proxy connections** and save your settings. Return
   to **Website resources**. If **Review again** is available, select it.
   In 1.2.1, start and stop a new capture.
4. If the row already shows a **Direct** or **Proxy** rule, open **Site rules**
   to check which exact rule or wildcard covers the host. Selection is
   unavailable for that row. If the checkbox is available, select the host and
   choose **Save selected rules**. For a CDN, select only the host you need.
   In Settings, review all saved changes and select **Apply**. Once applied,
   the exact-host rule also affects requests from other sites to that host.

If the main page fails to open, [check the site mode and connection first](../../SUPPORT.md#troubleshooting).

### Transfer settings or get help

Use **Import / Export** to move settings. The transfer file contains site rules
and proxy addresses. For a bug report, open **Import / Export → Export for support**.
Review the downloaded report before attaching it. It includes browser and
extension versions, source type and routing status. It omits site rules, proxy
addresses and credentials. [How to report a bug](../../SUPPORT.md#report-a-bug)
