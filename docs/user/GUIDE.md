# Руководство пользователя

[Установка](INSTALLATION.md) · [Интерфейс](SCREENSHOTS.md) · [Помощь](../../SUPPORT.md) · [English](#english-summary)

[Первый запуск](#первый-запуск) · [Свой прокси](#добавить-свой-прокси) · [Правило для сайта](#выбрать-маршрут-сайта) · [Страница загрузилась частично](#если-сайт-загружается-не-полностью) · [Перенос настроек](#перенести-настройки-или-обратиться-за-помощью)

**RCB** — сокращение от Runet Censorship Bypass. *Revived* означает, что проект возрождён.
Если названия кнопок отличаются, [проверьте версию расширения](INSTALLATION.md#обновить-расширение).
Если для сайта уже есть несколько правил, проверьте их в настройках перед сменой режима.

## Первый запуск

**Нет своего прокси?** В Chromium выберите онлайн-источник **Antizapret**.
Если он доступен и маршруты источника включены, достаточно режима **Авто**.
Переключать сайт на **Через прокси** для этого не нужно.

**Хотите сами выбирать сайты?** В мастере нажмите **Выбирать сайты вручную**
(в 1.3.0 — **Только мои правила и подключения**). Для режима **Через прокси**
[настройте подключение](#добавить-свой-прокси), сохраните и примените настройки.
Затем [выберите сайт в панели](#выбрать-маршрут-сайта).

**Что такое своё подключение?** Подойдёт готовый прокси, адрес и порт которого
вы знаете, или запущенная на компьютере программа с локальным прокси.
Свой сервер создавать не обязательно. Источник задаёт правила выбора сайтов.
Подключение определяет, через что пойдёт запрос.

### Chromium

1. Нажмите значок расширения и откройте **Настройки → Обзор**. В мастере выберите
   источник, например Antizapret, если он доступен на вашем подключении. Нажмите
   **Продолжить**. Дополнительные источники можно настроить в разделе
   **Источник правил**.
2. Проверьте требования выбранного источника.
   - **Antizapret** может использовать прокси самого сервиса. Если этот способ
     выключен, откройте **Прокси-подключения**, включите **Использовать маршруты
     источника** (в 1.3.0 — **Использовать прокси от источника**) и сохраните настройки.
   - Если хотите открывать сайты из списка **Anticensority** через прокси,
     запустите совместимую локальную службу, например Tor. Чтобы использовать
     свой прокси, добавьте собственные правила.
   - **Antifilter** даёт список точных имён сайтов. [Настройте подключение](#добавить-свой-прокси).
     В **Прокси-подключениях** включите **Использовать маршруты источника**
     и **Использовать подключения для правил «Через прокси» на сайтах из списка Antifilter**.
     Если списка ещё нет, расширение загрузит его при применении.
   - **Выбирать сайты вручную** подходит для отдельных сайтов.
     Для правила **Напрямую** прокси не требуется.
3. Сохраните настройки. Проверьте выбранный источник и другие сохранённые изменения.
   Если маршрутизация выключена, нажмите **Применить и включить**. В мастере
   и при включённой маршрутизации кнопка называется **Применить**.

### Firefox

1. Нажмите значок расширения и откройте **Настройки → Обзор**. При первом запуске разрешите расширению работу
   в приватных окнах. Это требуется для общей настройки прокси Firefox.
   Если Firefox закроет вкладку, снова откройте настройки.
2. Выберите источник и нажмите **Продолжить**.
   - **Antizapret** использует правила источника, DNS Firefox и ваш прокси.
     Нажмите **Загрузить правила Antizapret**. Если сервер не выдаёт файл с
     вашего подключения, нажмите **Импортировать PAC-файл** и выберите
     поддерживаемый файл Antizapret до 2 МиБ. Включите своё прокси-подключение
     и параметр **Использовать мой прокси для правил Antizapret**
     (в 1.3.0 — **Использовать прокси провайдера**). В режиме **Авто**
     через ваш прокси идут и публичные домены вне списка. Для исключения добавьте правило
     **Напрямую**.
   - Для прокси-маршрутов **Anticensority** запустите совместимую службу,
     например Tor, и подтвердите её запуск.
   - **Antifilter** поставляет список без прокси. Нажмите **Загрузить список Antifilter**.
     [Настройте подключение](#добавить-свой-прокси). В разделе **Источник правил**
     включите **Использовать маршруты источника** (в 1.3.0 — **Использовать прокси провайдера**)
     и **Использовать подключения для правил «Через прокси» на сайтах из списка Antifilter**.
   - Для собственных правил выберите **Выбирать сайты вручную**.
3. Сохраните настройки и нажмите **Применить**. Загрузка и импорт Antizapret
   подготавливают правила. Пока идёт загрузка, можно менять настройки или
   выключить маршрутизацию. Только **Применить** переключает действующую
   маршрутизацию. Если файл не загрузился или не прошёл проверку, действующие
   правила сохраняются. Если запросу нужен DNS или прокси и они недоступны, Firefox покажет
   ошибку соединения.

### Добавить свой прокси

Если используете Tor, Tor Browser или WARP в режиме локального прокси, запустите
программу. В Chromium откройте **Прокси-подключения**, в Firefox — **Дополнительно**.
Включите использование программы для правил **Через прокси**, сохраните и
примените настройки. Для Antifilter дополнительно разрешите использовать
подключения для списка. Вводить тот же адрес второй раз не нужно.

Если у вас есть адрес и порт отдельного сервера, выполните следующие шаги.

1. В настройках откройте **Прокси-подключения**. В Chromium нажмите
   **Добавить пользовательский прокси-сервер**, в Firefox — **Добавить свой прокси**.
2. Укажите тип прокси, хост и порт. Если сервер требует авторизации, введите
   данные для этого прокси. Включите **Использовать для правил «Через прокси»**
   и сохраните подключение.
3. Если в Chromium появилась кнопка **Выбрать источник**, нажмите её и выберите
   источник правил. Для ручной настройки подходит **Только мои правила и подключения**.
   Проверьте все сохранённые изменения и нажмите **Применить** или **Применить и включить**.
   Чтобы использовать подключение на одном сайте, [выберите маршрут в панели](#выбрать-маршрут-сайта).

### Antizapret через настройки браузера

Чтобы использовать исходный PAC АнтиЗапрета, выключите маршрутизацию RCB.
Скопируйте адрес `https://p.thenewone.lol:8443/proxy.pac`. С версии 1.3.1 он
также доступен в настройках RCB под надписью **Настроить Antizapret отдельно
в браузере**. В Firefox вставьте адрес в поле автоматической настройки прокси.
Chromium использует системную настройку, которая может затронуть и другие программы.

АнтиЗапрет рассчитан на подключения через российских провайдеров. При HTTP 403
проверьте, через какую сеть или VPN браузер обращается к источнику.
Правила сайтов RCB действуют только при включённой маршрутизации расширения.
[Официальная инструкция Antizapret](https://antizapret.prostovpn.org/).

### Проверка источника и локальный PAC

В разделе **Источник правил** нажмите **Проверить источник**. Кнопка
проверяет данные. Маршрутизация остаётся прежней. Соединение через прокси
проверяется отдельно. При ошибке запишите сообщение или HTTP-код.

- **Antizapret в Chromium.** С версии 1.3.1 RCB запрашивает файл не чаще
  раза в минуту. После успешной проверки сразу примените настройки, чтобы
  использовать файл из памяти. Если браузер уже выгрузил его, RCB подскажет,
  когда можно повторить запрос. После ошибки RCB попробует другой адрес
  при следующем запросе.
  Если проверка прошла через резервный адрес, вы увидите это в результате.
- **Antizapret в Firefox.** Проверка показывает, есть ли готовые правила на
  этом устройстве. Для запроса к серверу нажмите **Загрузить правила Antizapret**.
  С версии 1.3.1 между загрузками должна пройти минута. Импортировать файл
  с устройства можно сразу.
- **Пользовательский PAC в Chromium.** Проверка обращается к первому адресу.
  Для известных адресов Antizapret действует та же пауза.
- **Anticensority.** Если основной адрес недоступен, RCB может использовать
  резервный. Сверьте дату списка. Даже если проверка прошла сегодня,
  поставщик мог вернуть старые правила. Если нужного сайта в списке нет,
  настройте подключение и выберите для этого сайта **Через прокси**.
- **Antifilter.** Если список слишком велик для вашей версии RCB, проверьте
  обновления расширения. Смена прокси не уменьшит список. При ошибке загрузки
  RCB не заменяет прежние правила неполным списком.

**Резерв Antifilter в 1.3.1.** Для этого списка резерв по умолчанию выключен.
Выберите Antifilter и включите
**Использовать Rulist как резерв для Antifilter**. В Chromium нажмите
**Источник правил → Резерв Rulist**. В Firefox флажок находится рядом с
кнопкой загрузки списка. Для разовой проверки в Firefox достаточно отметить
флажок и нажать **Проверить источник**. Для последующих обновлений сохраните
настройки. Если маршрутизация уже работает, проверьте остальные изменения
перед тем, как нажать **Применить**.

RCB сначала проверяет Antifilter. Если он недоступен или данным больше
7 дней, с вашего разрешения RCB проверит Rulist на GitHub. Состав сайтов
может отличаться. RCB использует один список и ваши прежние подключения.
Список старше 14 дней или старее уже проверенной копии RCB не примет.
При следующей проверке RCB снова начнёт с Antifilter. Снимите флажок
и сохраните настройки, чтобы прекратить новые запросы к Rulist.

В панели расширения есть два поля — **Дата данных источника** и **Успешная проверка**.
Если список не изменился, RCB может проверить локальную копию без повторного
скачивания всего файла. Дата данных при этом останется прежней. Отключение
резерва само по себе не стирает ранее загруженные правила.

В Chromium откройте **Источник правил**. В разделе **Антизапрет (локальный файл)**
найдите **Импортировать доверенный PAC-файл Антизапрета** и выберите файл
поддерживаемого формата до 2 МиБ. После импорта источник будет сохранён.
Включите свой прокси, сохраните изменения и нажмите **Применить**. В режиме
**Авто** публичные домены, включая домены вне списка, идут через настроенный
прокси. Для исключений задайте **Напрямую**. При ошибке выполнения PAC Chromium
может подключиться напрямую. Для обновления импортируйте свежий файл.

Для другого доверенного PAC в Chromium откройте **Источник правил →
Пользовательские источники → Добавить пользовательский источник**. Укажите
название и HTTPS-адрес файла. Для локальной проверки можно указать HTTP-адрес
на `127.0.0.1`, если на нём уже работает ваш сервер. Нажмите
**Сохранить и выбрать**, затем **Применить**. Браузер выполняет загруженный
PAC для выбора маршрута, поэтому используйте только доверенные источники.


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

В 1.3.1 результат в панели относится только к проверенному сайту с тем же
протоколом, хостом и портом при тех же действующих настройках. Хранится
только последняя проверка. Если результата нет, это не означает сбой.
**Проверить источник** проверяет данные. Доступность прокси и воспроизведение
видео нужно проверять отдельно.

В Chromium раздел **Обслуживание** повторяет проверку последнего сайта,
для которого вы применили режим **Через прокси** из панели на вкладке.
Одного сохранения правила в настройках недостаточно. Ответ сайта не
показывает, какое именно подключение сработало.

В Firefox откройте обычную вкладку с сайтом, для которого уже действует
явное правило **Через прокси**. В панели расширения нажмите
**Проверить соединение**. В разделе **Обслуживание** можно повторить проверку последнего
сайта, пока для него действует подходящее правило.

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

1. Откройте сайт в обычной вкладке и нажмите значок расширения. Сверьте имя сайта.
2. Выберите **Через прокси** для настроенного подключения или **Напрямую**,
   чтобы сайт обходил прокси расширения. **Авто** снимает выбранное исключение.
   Другие подходящие правила и источник по-прежнему могут направить сайт через прокси.
3. Чтобы изменить только один хост, выберите **Только этот хост**
   (в Firefox 1.3.0 — **Точный хост**). Сверьте область перед подтверждением.
4. Нажмите **Применить** или, если маршрутизация выключена, **Применить и включить**.
   Обновите вкладку и проверьте действующий режим в панели.

Если в панели есть **Проверить в настройках**, сначала посмотрите, какие
изменения ожидают применения. **Применить все сохранённые изменения** может
включить и другие правила сайтов, новый источник или подключения.
Если правило уже сохранено, выбирать режим и область заново не нужно.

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

### Когда обычные сайты тоже идут через прокси

По умолчанию собственные прокси ограничены вашими правилами. Если снять это
ограничение, они могут использоваться даже для сайтов, для которых источник
выбрал прямое соединение. В Firefox при отказе такого прокси сайт может
не открыться.

В разделе **Дополнительно** удаление DIRECT затрагивает даже ответ с одним
прямым маршрутом. Без другого варианта Firefox остановит такой запрос.
Chromium может выбрать собственный прямой маршрут. Явное правило
**Напрямую** остаётся в силе. Для настройки одного сайта эти переключатели
менять не нужно.

### Обновить данные маршрутизации

Откройте подробности в панели или раздел **Обслуживание** в настройках.
Дата данных относится к самой базе, время успешной проверки — к обращению
за обновлением. Когда маршрутизация включена, обновление использует
действующие настройки. Отдельно примените сохранённые изменения, если они нужны.

В Chromium **Проверить обновления** подготавливает данные. Кнопка
**Обновить правила** (в 1.3.0 — **Применить обновление**) повторно проверяет
источник и по возможности обновляет действующие правила.
В Firefox **Обновить данные** может сразу установить проверенные правила.
Состояние маршрутизации смотрите в **Обзоре**. Обновление самого расширения
из магазина происходит отдельно.

### Если сайт загружается не полностью

Если основная страница открывается, но не видны изображения, видео или другие
элементы, откройте панель расширения в этой обычной вкладке и нажмите
**Ресурсы сайта** внизу панели.

1. Нажмите **Начать сбор**, затем **Перезагрузить исходную вкладку**. Повторите
   действие, при котором пропадает содержимое, и нажмите **Остановить и посмотреть**.
2. Сбор охватывает запросы из выбранной вкладки к другим хостам. Запросы к хосту
   самой страницы исключены, поэтому список может быть пустым. В списке может
   появиться хост, на который перенаправлен ресурс. Если на другой хост
   перенаправилась сама страница, начните новый сбор с конечной страницы.
3. Если часть запросов завершилась ошибками, включите **Только с ошибками**
   (с версии 1.3.1). Повторный сбор не нужен. Скрытые строки не сохранятся.
   Отключите фильтр, чтобы снова видеть все отмеченные хосты.
   По числу ошибок видно, запросы к каким доменам стоит проверить. Причину и маршрут
   проверяйте отдельно. Если ресурсу нужен прокси, откройте **Прокси-подключения**,
   включите нужное подключение для правил **Через прокси** и сохраните настройки.
   Вернитесь в **Ресурсы сайта**. Если доступна кнопка **Проверить ещё раз**, нажмите её.
4. Если для хоста уже показано правило **Напрямую** или **Через прокси**,
   откройте **Правила сайтов** и проверьте, какая точная запись или шаблон
   охватывает хост. Для строки с правилом выбор недоступен. Если флажок доступен,
   отметьте нужный хост и нажмите **Сохранить выбранные правила**. Для CDN
   выбирайте только нужный хост. В настройках проверьте все сохранённые
   изменения и нажмите **Применить**. После применения точное правило влияет
   и на запросы к этому хосту с других сайтов.

Если не открывается сама страница, начните с [проверки режима и подключения](../../SUPPORT.md#сначала-проверьте).
Для медленных страниц есть [инструкция по замеру загрузки](../../SUPPORT.md#slow-pages).

### Перенести настройки или обратиться за помощью

1. В разделе **Импорт / Экспорт** экспортируйте настройки. Файл содержит
   сохранённые правила и адреса прокси. Храните его у себя.
2. В другой установке импортируйте файл. Сверьте предварительный просмотр,
   прежде чем заменить сохранённые настройки.
3. Введите заново имена пользователей, пароли и адреса пользовательских
   источников. Загруженные списки и PAC-файлы не переносятся. При необходимости
   загрузите правила заново или импортируйте локальный файл Antizapret.
4. Импорт не включает маршрутизацию. Если обе установки работают в одном
   браузере, отключите прежнюю, затем в новой проверьте настройки и нажмите
   **Применить**.


Для обращения в поддержку откройте **Импорт / Экспорт → Экспорт для поддержки**
и просмотрите скачанный отчёт. В нём указаны версия браузера и расширения,
тип источника и состояние маршрутизации. Правила сайтов, адреса прокси и
учётные данные в отчёт не входят. [Как сообщить о проблеме](../../SUPPORT.md#сообщить-об-ошибке)

## English summary

[Install or update](INSTALLATION.md#english-summary) · [Screenshots](SCREENSHOTS.md#english) · [Help](../../SUPPORT.md#english)

[Chromium](#chromium-1) · [Firefox](#firefox-1) · [Add a proxy](#add-your-own-proxy) · [Site rules](#site-rules-and-routing-data) · [Partial page loads](#when-a-page-loads-only-partially) · [Transfer settings](#transfer-settings-or-get-help)

In the panel, **RCB** stands for Runet Censorship Bypass. *Revived* identifies
this edition. If the labels look different, [check your extension version](INSTALLATION.md#english-summary).
If several rules already match a site, review them in Settings before
changing its mode.

**No proxy of your own?** In Chromium, select the online **Antizapret**
source. Leave the site in **Auto** to use the service’s proxies when the
service is reachable and source routes are enabled. Selecting **Proxy**
instead requires a connection you configure.

**Want to pick sites yourself?** Select **Choose sites yourself** in the
wizard (**Only my rules and connections** in 1.3.0).
[Enable a connection](#add-your-own-proxy) for **Proxy** rules, save and apply,
then [set the site rule in the popup](#site-rules-and-routing-data).

**What counts as your own connection?** You can use a proxy host and port
you already have or an app that runs a proxy on your computer. You don't
need to run your own server. A source supplies rules for choosing sites.
A connection carries the requests.

### Chromium

1. Open the extension panel and select **Settings → Overview**. In the guide, select
   a source such as Antizapret if it works on your connection. Select
   **Continue**. Open **Routing source** for the full source settings.
2. Check what the selected source requires.
   - **Antizapret** can provide proxies for matching sites. If this is off,
     go to **Proxy connections**, enable **Use routes from the source**
     (**Use source-provided proxies** in 1.3.0) and save.
   - For **Anticensority** proxy routes, start a compatible local service such
     as Tor. Use your own site rules with your own proxy.
   - **Antifilter** provides an exact-host list. [Set up a connection](#add-your-own-proxy).
     Under **Proxy connections**, enable **Use routes from the source**
     and **Use the connections enabled for Proxy rules on sites in the Antifilter list**.
     Applying the settings downloads the list if needed.
   - **Choose sites yourself** lets you set rules for individual sites.
     A **Direct** rule does not require a proxy.
3. Save the settings and review all pending changes. Choose **Apply and turn on**
   when routing is off. In the setup guide and when routing is already on,
   the button is labeled **Apply**.

### Firefox

1. Open **Settings → Overview** from the extension panel. On a new installation, allow the extension
   to run in private windows. Firefox requires this for browser-wide proxy
   settings. If Firefox closes Settings, reopen it from the extension.
2. Choose a source and select **Continue**.
   - **Antizapret** uses the source rules, Firefox DNS and your own proxy.
     Select **Download Antizapret rules**. If the server cannot serve the file
     on your connection, select **Import PAC file** and choose a supported
     Antizapret file up to 2 MiB. Enable your own proxy connection and turn on
     **Use my proxy for Antizapret rules** (**Use provider proxies** in
     1.3.0). In this mode, **Auto** sends public domains through your proxy,
     including domains outside the list. Add a **Direct** rule for exceptions.
   - For **Anticensority** proxy routes, start a compatible service such as Tor
     and confirm that it is running.
   - **Antifilter** supplies a list without proxies. Select **Download Antifilter list**.
     [Set up a connection](#add-your-own-proxy). Under **Routing source**, enable
     **Use routes from the source** (**Use provider proxies** in 1.3.0)
     and **Use the connections enabled for Proxy rules on sites in the Antifilter list**.
   - For manual rules, select **Choose sites yourself**.
3. Save settings and select **Apply**. Downloading or importing Antizapret
   prepares the rules. You can change settings or turn routing off while the
   download runs. **Apply** switches active routing. An unavailable or
   invalid file leaves active rules in place. A protected request fails if a
   required DNS check fails or the configured proxy is unavailable.

### Add your own proxy

If you use Tor, Tor Browser or WARP in local proxy mode, start the app. In
Chromium, open **Proxy connections**. In Firefox, open **Advanced**. Enable
the app for **Proxy** rules, then save and apply. Antifilter also needs
permission to use these connections for its list. There is no need to enter
the same address twice.

If you have the host and port of a separate server, follow these steps.

1. In Settings, open **Proxy connections**. Choose **Add custom proxy server**
   in Chromium or **Add own proxy** in Firefox.
2. Enter the proxy type, host and port. Enter the proxy credentials if required.
   Enable **Use for Proxy rules** in Chromium or **Use for explicit Proxy rules**
   in Firefox. Save the connection.
3. If Chromium shows **Choose source**, select it and choose a routing source.
   For manual routing, choose **Only my rules and connections**. Review all
   saved changes and select **Apply** or **Apply and turn on**.
   To use this connection for a site, [set a rule in the popup](#site-rules-and-routing-data).

### Antizapret through browser settings

To use the original Antizapret PAC, turn off routing in RCB. Copy
`https://p.thenewone.lol:8443/proxy.pac`. In 1.3.1 and later you can also
copy it from **Set up Antizapret in the browser separately** in RCB settings.
In Firefox, paste it into **Automatic proxy configuration URL**. Chromium
uses your system proxy settings, which can affect other apps.

Antizapret is intended for connections through Russian providers. If the
server returns HTTP 403, check which network or VPN your browser uses.
RCB site rules apply only when routing is on in the extension.
[Official Antizapret setup](https://antizapret.prostovpn.org/).

### Source check and local PAC

Open **Routing source** and select **Check source**. This does not turn
routing on or test your proxy. If the check fails, note the message or HTTP status.

- **Antizapret in Chromium.** Starting in 1.3.1, RCB requests the file at most
  once a minute. Apply your settings right after a successful check to use
  the file in memory. If the browser has already discarded it, RCB tells
  you when to try again. After a failure, the next request uses another
  address. RCB tells you if a backup worked.
- **Antizapret in Firefox.** This checks the rules already on your device.
  Select **Download Antizapret rules** to contact the server. Starting in
  1.3.1, wait a minute between downloads. You can still import a file immediately.
- **Custom PAC in Chromium.** A check uses only the first address. Known
  Antizapret addresses share the same one-minute interval.
- **Anticensority.** RCB can try a backup if the primary address is unavailable.
  Look at the date on the list. A check today may return
  old rules. If a site is missing, set up a connection and select **Proxy**
  for that site.
- **Antifilter.** If the list is too large for your version of RCB, check
  for an extension update. Switching proxies will not reduce the list size.
  A failed download never replaces the previous rules with a partial list.

**Antifilter backup in 1.3.1.** The backup is off by default. To allow
a second source, select Antifilter and enable **Use Rulist as a backup for
Antifilter**. In Chromium, go to **Routing source → Rulist backup**. In Firefox,
the checkbox sits next to the download button. For a one-time check in Firefox,
tick the box and select **Check source**. Save the setting for future updates.
If routing is on, review any other pending edits before you select **Apply**.

RCB tries Antifilter first. If it is unavailable or its data is over 7 days old,
RCB can check Rulist on GitHub with your permission. The two lists may cover
different sites. RCB uses one list at a time with the same connections.
It rejects a backup over 14 days old or older than the verified local copy.
The next check starts with Antifilter again. Clear the checkbox and save to
stop further requests to Rulist.

In the popup, compare the source date with the last successful check. If the
list is unchanged, RCB can verify its local copy without downloading the full
file again. The source date stays the same. Disabling the backup does not
erase the rules already downloaded.

In Chromium, open **Routing source**. Under **Antizapret (local file)**,
use **Import a trusted Antizapret PAC file** and choose a supported file up to
2 MiB. A successful import saves that source. Enable your own proxy, save any
changes and select **Apply**. In **Auto**, public hostnames, including those
outside the list, use your configured proxy. Use **Direct** for exceptions.
If Chromium cannot run the routing script, it can connect directly. To update
the rules, import a fresh file.

For another trusted PAC in Chromium, open **Routing source → Custom sources →
Add custom source**. Enter a name and a trusted HTTPS URL. For a local test,
you can enter an HTTP URL on `127.0.0.1` if you already serve the file there.
Choose **Save and select**, then **Apply**.
Chromium runs the downloaded PAC to make routing decisions. Only use sources you trust.


To run a trusted local PAC through Firefox itself,
turn off routing in RCB and enter `file:///C:/path/proxy.pac` under
**Automatic proxy configuration URL**. To use Antizapret rules in RCB,
select **Import PAC file** in the source settings.
[Firefox connection settings](https://support.mozilla.org/en-US/kb/connection-settings-firefox).

### Verification and data flows

Wait for routing to turn on, then open or reload a site covered by the source
or one of your rules. Check its mode in the popup and confirm the page loads.
You can record the result of your check in the setup guide.

In 1.3.1 the popup shows a connection result only for the checked site
with the same protocol, host, port and active configuration. Only the last
check is kept. No result does not imply failure. **Check source** validates
rule data. Check proxy connectivity and video playback separately.

In Chromium, **Maintenance** repeats the check for the last site where you
applied **Proxy** from the extension popup on that tab. Saving a rule in
Settings alone does not set the check target. A response from the site
does not identify the proxy used.

In Firefox, open a regular tab with an active explicit **Proxy** rule for
the site. Open the extension popup and select **Check connection**.
Under **Maintenance**, you can retry the last target while it still qualifies.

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

1. Open a site in a regular tab, select the extension icon and check the hostname.
2. Choose **Proxy** to use an enabled connection or **Direct** to bypass the
   extension’s proxy. **Auto** removes the selected override. Other matching
   rules and the selected source can still send the site through a proxy.
3. Select **This host only** (**Exact host** in Firefox 1.3.0) to change a
   single host. Check the scope before confirming.
4. Select **Apply** or, if routing is off, **Apply and turn on**.
   Reload the tab and check the active mode in the popup.

If you see **Review in Settings** (**Review in Options** in 1.3.0),
check the pending changes first.
**Apply all saved changes** can also activate rules for other sites, a new
source or different proxy connections. If you already saved the rule,
leave its mode and scope unchanged.

If several rules match, **Direct** takes priority. Open **Site rules** to
review the entries individually. Before changing or removing a wildcard,
check the pattern in the confirmation. The change also affects other sites
covered by that rule. When other subdomains already have rules, choose one
host or confirm the change for the entire domain.

Chromium also lists imported entries in **Site rules**. The `*` pattern
covers all sites. Edit it only in that section. Firefox does not accept
this pattern on import. Review the original rules before transferring settings.

By default your proxies are limited to your rules. Turning off that limit
can send even sites the source routes directly through your proxy. In Firefox
the site may stop loading if that proxy fails.

In **Advanced**, removing DIRECT affects a source result even when Direct is
the only route. With no alternative, Firefox stops that request. Chromium may
still connect directly. Explicit **Direct** rules take precedence. Leave these
switches at their defaults to set up a single site.

Use the popup details or **Maintenance** for routing data. The source date
and the last successful check describe different events. An update uses
the settings already in effect. Apply pending changes separately.

In Chromium, **Check for updates** prepares data. **Update routing data**
(**Apply update** in 1.3.0) checks the source again and updates active
rules when possible. In Firefox,
**Update routing data** can install verified data immediately. Check **Overview**
for the routing status. The browser store updates the extension itself separately.

### When a page loads only partially

If the main page opens but images, video or other elements are missing, open
the extension popup in that regular tab. Select **Website resources** at
the bottom of the panel.

1. Select **Start capture**, then **Reload source tab**. Reproduce the missing
   content and select **Stop and review**.
2. Capture observes requests in the selected tab to other hosts. The page's
   own host is excluded, so the list can be empty. A resource redirect can add
   its destination host to the list. If the page itself redirects to a different
   host, start a new capture from the destination page.
3. If some requests failed, select **Errors only** (1.3.1 and later).
   This filters existing results. Hidden rows will not be saved. Turn the
   filter off to see all your selections again.
   Failure counts show which domains to investigate. Check the cause and
   route separately. If a resource needs a proxy, enable a connection for
   **Proxy** rules under **Proxy connections** and save your settings. Return
   to **Website resources**. If **Review again** is available, select it.
4. If the row already shows a **Direct** or **Proxy** rule, open **Site rules**
   to check which exact rule or wildcard covers the host. Selection is
   unavailable for that row. If the checkbox is available, select the host and
   choose **Save selected rules**. For a CDN, select only the host you need.
   In Settings, review all saved changes and select **Apply**. Once applied,
   the exact-host rule also affects requests from other sites to that host.

If the main page fails to open, [check the site mode and connection first](../../SUPPORT.md#troubleshooting).

### Transfer settings or get help

1. Open **Import / Export** and export your settings. The file contains saved
   rules and proxy addresses. Keep it private.
2. Import the file in the other installation and check the preview before
   replacing saved settings.
3. Re-enter usernames, passwords and custom source URLs. The transfer excludes
   downloaded lists and PAC files. Download any required lists or import the
   local Antizapret file again.
4. Importing leaves active routing unchanged. If both installations run in the
   same browser, disable the old one before selecting **Apply** in the new one.

For a bug report, open **Import / Export → Export for support**.
Review the downloaded report before attaching it. It includes browser and
extension versions, source type and routing status. It omits site rules, proxy
addresses and credentials. [How to report a bug](../../SUPPORT.md#report-a-bug)
