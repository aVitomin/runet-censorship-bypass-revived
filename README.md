<h1 align="center"><img src="docs/assets/rcb-header.png" alt="RCB Revived — Обход блокировок Рунета" width="100%"></h1>

**RCB** позволяет настроить прокси для отдельных сайтов в Chrome, Brave, Edge и Firefox. Для одного сайта выберите маршрут в панели расширения. Начиная с 1.4.0 можно [добавить список доменов](docs/user/GUIDE.md#добавить-сайты-списком) и назначить ему подключение.

[Скачать](#скачать) · [Руководство](docs/user/GUIDE.md) · [Помощь](SUPPORT.md) · [Новости](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105) · [English](#english)

## Скачать

| Браузер | Из магазина | Вручную с GitHub |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.3.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-chromium-1.4.0-58742ad.zip) |
| Firefox для компьютера | [Firefox Add-ons · 1.4.0](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) | [Подписанный Firefox XPI · 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-firefox-1.4.0-signed.xpi) |

В Chrome Web Store версия 1.4.0 проходит проверку. Удалять расширение не нужно. Если автообновления включены, браузер получит новую версию, когда она станет доступна. Распакованную сборку Chromium обновляйте вручную. Смотрите [инструкцию по установке](docs/user/INSTALLATION.md) и [изменения в 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0).

По требованиям к API расширению нужен Chromium 108 или Firefox 140 и новее. Точные минимальные версии отдельно не запускали. [Требования и проверенные версии](docs/development/BROWSER_COMPATIBILITY.md).

## Быстрый старт

1. Установите расширение и закрепите его значок. В Firefox [разрешите работу в приватных окнах](SUPPORT.md#firefox-private-windows), чтобы расширение могло управлять прокси в браузере.
2. Откройте **Настройки → Обзор** и [выберите источник правил](docs/user/GUIDE.md#первый-запуск). Если у вас нет своего прокси, в Chromium можно начать с онлайн-источника **Antizapret**. Оставьте для сайта **Авто**. При доступном сервисе расширение может использовать его прокси.
3. Сохраните настройки, проверьте все ожидающие изменения и нажмите **Применить**.
4. Откройте нужный сайт и нажмите значок расширения. Сверьте имя сайта и действующий режим. Если поменяли правило, примените его и обновите вкладку.

## Как пользоваться

[Настроить прокси для одного сайта](docs/user/GUIDE.md#выбрать-маршрут-сайта) · [Профили и списки](docs/user/GUIDE.md#назначить-прокси-сайту-или-списку) · [Проверить запросы, если страница загрузилась частично](docs/user/GUIDE.md#если-сайт-загружается-не-полностью)

- **Авто** следует выбранному источнику и вашим правилам.
- **Через прокси** использует настроенное вами подключение. Подойдёт готовый прокси или работающая локальная программа. Для Antifilter в обоих браузерах и Antizapret в Firefox тоже понадобится своё подключение.
- **Напрямую** обходит прокси расширения для выбранного сайта.

[Добавить свой прокси](docs/user/GUIDE.md#добавить-свой-прокси) · [Перенести настройки](docs/user/GUIDE.md#перенести-настройки-или-обратиться-за-помощью)

## Интерфейс

В обоих браузерах доступны светлая, тёмная и системная темы. На снимке показана панель Chromium в версии **1.3.0**.

![Панель Chromium 1.3.0. Выбран режим «Авто», маршрутизация выключена.](docs/assets/chromium/ru/01-panel.png)

[Снимки интерфейса Chromium и Firefox](docs/user/SCREENSHOTS.md)

## Помощь и приватность

Статус панели показывает, управляет ли расширение маршрутизацией. Доступность сайта зависит от выбранных правил, источника и подключения.

[Что проверить, если сайт не открывается](SUPPORT.md#сначала-проверьте) · [Сообщить об ошибке](SUPPORT.md#сообщить-об-ошибке) · [Приватность](docs/release/PRIVACY.md) · [Разрешения](docs/release/PERMISSIONS_AND_PRIVACY.md) · [Сообщить об уязвимости приватно](SECURITY.md) · [Поддержать проект](DONATE.md)

<details>
<summary>Контрольные суммы скачиваемых файлов</summary>

- [Chromium 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0) — `runet-censorship-bypass-chromium-1.4.0-58742ad.zip`. SHA-256 `0b7faf79e2c2c1f433dc30258053f1035d399c977308abe4b4d24e36ced4df41`.
- [Firefox 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0) — `runet-censorship-bypass-firefox-1.4.0-signed.xpi`. SHA-256 `b1752c4bb6ddb1505776cf88228f65d2c9fe830b39bb9b8df2cfbd4347646431`.

</details>

<details>
<summary>Разработчикам</summary>

[Документация](docs/README.md) · [Разработка](docs/development/DEVELOPMENT.md) · [Архитектура](docs/development/ARCHITECTURE.md) · [Тестирование](docs/development/TESTING.md) · [Процесс выпуска](docs/development/RELEASE_PROCESS.md) · [Проверка текущей версии](docs/release/README.md) · [Участие в проекте](CONTRIBUTING.md)

</details>

**RCB** — сокращение от Runet Censorship Bypass. *Revived* означает, что проект возрождён. Это независимый форк [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [Лицензия GNU GPL v3](LICENSE).

## English

**RCB** lets you use a proxy for selected sites in Chrome, Brave, Edge and Firefox. Choose **Auto**, **Proxy** or **Direct** in the site panel. In 1.4.0, use [a list of domains](docs/user/GUIDE.md#add-sites-from-a-list) to set a route for multiple sites or assign them a named proxy.

[Set a rule for one site](docs/user/GUIDE.md#site-rules-and-routing-data) · [Check a partially loaded page](docs/user/GUIDE.md#when-a-page-loads-only-partially) · [Help](SUPPORT.md#english) · [Project news](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105)

| Browser | Store | Manual download |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.3.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-chromium-1.4.0-58742ad.zip) |
| Desktop Firefox | [Firefox Add-ons · 1.4.0](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) | [Mozilla-signed Firefox XPI · 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-firefox-1.4.0-signed.xpi) |

Version 1.4.0 is under review in the Chrome Web Store. Keep your store installation. With automatic updates enabled, your browser will install the new version when it becomes available. Unpacked Chromium installations require manual updates. The expected minimums are Chromium 108 and Firefox 140.

1. Install the extension and pin its icon. In Firefox, [allow it to run in private windows](SUPPORT.md#firefox-private-windows-en) so it can control the browser-wide proxy setting.
2. Open **Settings → Overview** and [choose a source](docs/user/GUIDE.md#english-summary). In Chromium, online **Antizapret** can supply proxies for listed sites in **Auto**. Explicit **Proxy** rules, Antifilter in either browser and Antizapret in Firefox need a connection you configure. You can use a proxy server or a compatible local app.
3. Save your settings, review all saved changes and select **Apply**. Open a site and check the hostname and active mode in the popup. After [changing a site rule](docs/user/GUIDE.md#site-rules-and-routing-data), apply it and reload the tab.

[Installation](docs/user/INSTALLATION.md#english-summary) · [User guide](docs/user/GUIDE.md#english-summary) · [Report a bug](SUPPORT.md#report-a-bug) · [Privacy notice](docs/release/PRIVACY.md#english) · [Report a vulnerability privately](SECURITY.md#report-a-vulnerability)

[Changes in 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0) · [Screenshots](docs/user/SCREENSHOTS.md#english) · [Developer docs](docs/README.md#for-developers)

**RCB** stands for Runet Censorship Bypass. *Revived* identifies this independent continuation of [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [GNU GPL v3](LICENSE).
