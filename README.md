<p align="center">
  <img src="extension/src/assets/brand/icon-512.png" alt="Runet Censorship Bypass — Revived" width="88">
</p>

<h1 align="center">RCB <sup>Revived</sup></h1>
<p align="center">Обход блокировок Рунета · Runet Censorship Bypass</p>

**RCB** позволяет настроить прокси для отдельных сайтов в Chrome, Brave, Edge и Firefox. В панели сайта выберите маршрут и укажите, где действует правило — только на этом хосте или на всём домене с поддоменами.

[Руководство](docs/user/GUIDE.md) · [Помощь](SUPPORT.md) · [Новости](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105) · [English](#english)

## Скачать

| Браузер | Из магазина | Вручную с GitHub |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.2.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip) |
| Firefox для компьютера | [Firefox Add-ons · 1.3.0](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) | [Подписанный Firefox XPI · 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-firefox-1.3.0-signed.xpi) |

На 13 декабря 2026 года (UTC) версия 1.3.0 проходит проверку в Chrome Web Store. Если вы установили расширение из магазина, дождитесь обновления в браузере. Распакованную сборку Chromium нужно обновлять вручную. Смотрите [инструкцию по установке](docs/user/INSTALLATION.md) и [изменения в 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0).

По требованиям к API расширению нужен Chromium 108 или Firefox 140 и новее. Точные минимальные версии отдельно не запускали. [Требования и проверенные версии](docs/development/BROWSER_COMPATIBILITY.md).

## Быстрый старт

1. Установите расширение и закрепите его значок. В Firefox [разрешите работу в приватных окнах](SUPPORT.md#firefox-private-windows), чтобы расширение могло управлять прокси в браузере.
2. Откройте **Настройки → Обзор** через значок расширения и выберите источник правил. Онлайн-источник Antizapret в Chromium может использовать прокси провайдера. Для Antizapret в Firefox и Antifilter в обоих браузерах настройте своё прокси-подключение. [Как выбрать источник](docs/user/GUIDE.md#первый-запуск).
3. Сохраните настройки. Проверьте все сохранённые изменения и нажмите **Применить**. Откройте нужный сайт и нажмите значок расширения. Проверьте режим сайта и область правила. Для одного сайта выберите **Только этот хост** в Chromium или **Точный хост** в Firefox. После применения обновите вкладку.

## Как пользоваться

[Настроить прокси для одного сайта](docs/user/GUIDE.md#выбрать-маршрут-сайта) · [Проверить запросы, если страница загрузилась частично](docs/user/GUIDE.md#если-сайт-загружается-не-полностью)

- **Авто** следует выбранному источнику и вашим правилам.
- **Через прокси** использует подходящее настроенное подключение.
- **Напрямую** обходит прокси расширения для выбранного сайта.

Сохраните изменения в настройках. Чтобы новые правила начали действовать, нажмите **Применить**.

## Интерфейс

В обоих браузерах доступны светлая, тёмная и системная темы. На снимке показана панель Chromium в версии **1.3.0**.

![Панель Chromium 1.3.0. Выбран режим «Авто», маршрутизация выключена.](docs/assets/releases/1.3.0/chromium/ru/01-panel.png)

[Панель и настройки 1.3.0 в Chromium и Firefox](docs/assets/releases/1.3.0/README.md) · [Галерея 1.2.0](docs/assets/releases/1.2.0/README.md)

## Помощь и приватность

Статус панели показывает, управляет ли расширение маршрутизацией. Доступность сайта зависит от выбранных правил, источника и подключения.

[Сайт не открывается или загружается не полностью](SUPPORT.md#сначала-проверьте) · [Сообщить об ошибке](SUPPORT.md#сообщить-об-ошибке) · [Какие данные получает прокси](docs/release/PRIVACY.md) · [Сообщить об уязвимости приватно](SECURITY.md) · [Поддержать проект](DONATE.md)

<details>
<summary>Контрольные суммы скачиваемых файлов</summary>

- [Chromium 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0) — `runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip`. SHA-256 `ab31733fd3b7fa74e4baf727b52c01e6fdcc464affadd352e692f3368e2f00f7`.
- [Firefox 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0) — `runet-censorship-bypass-firefox-1.3.0-signed.xpi`. SHA-256 `ae0da21aa02c1fc63c462144bdb9658f1c2853ef3777b53699ed26f255754ac6`.

</details>

<details>
<summary>Документация для разработки и старых версий</summary>

[Документация](docs/README.md) · [Разработка](docs/development/DEVELOPMENT.md) · [Архитектура](docs/development/ARCHITECTURE.md) · [Тестирование](docs/development/TESTING.md) · [Выпуск](docs/development/RELEASE_PROCESS.md) · [Участие в проекте](CONTRIBUTING.md)

Firefox 0.0.4.0 — [руководство](docs/user/USER_GUIDE.md), [решение проблем](docs/user/TROUBLESHOOTING.md), [приватность](docs/user/PRIVACY_AND_SECURITY.md). [Архив исходного проекта](docs/legacy/UPSTREAM_README.md).

</details>

**RCB** — сокращение от Runet Censorship Bypass. *Revived* — пометка возрождённой версии проекта. Расширение развивается как независимый форк [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [Лицензия GNU GPL v3](LICENSE).

## English

**RCB** lets you use a proxy for one site in Chrome, Brave, Edge or Firefox. Open the site panel to choose **Auto**, **Proxy** or **Direct**. A rule can cover just the current host or the entire domain and its subdomains.

[Set a rule for one site](docs/user/GUIDE.md#site-rules-and-routing-data) · [Check a partially loaded page](docs/user/GUIDE.md#when-a-page-loads-only-partially) · [Help](SUPPORT.md#english) · [Project news](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105)

| Browser | Store | Manual download |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.2.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip) |
| Desktop Firefox | [Firefox Add-ons · 1.3.0](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) | [Mozilla-signed Firefox XPI · 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.3.0/runet-censorship-bypass-firefox-1.3.0-signed.xpi) |

On December 13, 2026 (UTC), Chrome Web Store listed 1.2.1 while 1.3.0 was under review. If you installed from a store, keep that installation and let the browser update it. Unpacked Chromium installations require manual updates. The expected minimums are Chromium 108 and Firefox 140.

1. Install the extension and pin its icon. In Firefox, [allow it to run in private windows](SUPPORT.md#firefox-private-windows-en) so it can control the browser-wide proxy setting.
2. Open **Settings → Overview** from the icon and choose a routing source. Online Antizapret in Chromium can use the provider's proxies. Antizapret in Firefox and Antifilter in both browsers require your own proxy connection. [Choose a source](docs/user/GUIDE.md#english-summary).
3. Save your settings, review all saved changes and select **Apply**. Open the site and select the extension icon. Check the site mode and rule scope. To change just one host, choose **This host only** in Chromium or **Exact host** in Firefox. After applying the change, reload the tab.

[Installation](docs/user/INSTALLATION.md#english-summary) · [User guide](docs/user/GUIDE.md#english-summary) · [Report a bug](SUPPORT.md#report-a-bug) · [Privacy notice](docs/release/PRIVACY.md#english) · [Report a vulnerability privately](SECURITY.md#report-a-vulnerability)

[Changes in 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0) · [1.3.0 screenshots](docs/assets/releases/1.3.0/README.md#english) · [1.2.0 screenshots](docs/assets/releases/1.2.0/README.md#english) · [Developer docs](docs/README.md#for-developers)

**RCB** stands for Runet Censorship Bypass. *Revived* identifies this independent continuation of [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [GNU GPL v3](LICENSE).
