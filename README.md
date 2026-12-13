<p align="center">
  <img src="extension/src/assets/brand/icon-512.png" alt="Runet Censorship Bypass — Revived" width="88">
</p>

<h1 align="center">RCB <sup>Revived</sup></h1>
<p align="center">Обход блокировок Рунета · Runet Censorship Bypass</p>

**RCB** позволяет выбрать, какие сайты открывать через прокси, а какие напрямую. Правило можно задать для одного сайта или для домена со всеми поддоменами.

[Руководство](docs/user/GUIDE.md) · [Помощь](SUPPORT.md) · [Новости](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105) · [English](#english)

## Скачать

| Браузер | Из магазина | Вручную с GitHub |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.2.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.1/runet-censorship-bypass-chromium-1.2.1-5903ea0.zip) |
| Firefox для компьютера | [Firefox Add-ons · 1.2.1](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) | [Подписанный Firefox XPI · 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.1/runet-censorship-bypass-firefox-1.2.1-signed.xpi) |

Магазинная версия обновляется через браузер. Распакованная сборка Chromium обновляется вручную. Смотрите [инструкцию по установке](docs/user/INSTALLATION.md) и [изменения в 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.1).

По требованиям к API расширению нужен Chromium 108 или Firefox 140 и новее. Точные минимальные версии отдельно не запускали. [Требования и проверенные версии](docs/development/BROWSER_COMPATIBILITY.md).

## Быстрый старт

1. Установите расширение и закрепите его значок. В Firefox [разрешите работу в приватных окнах](SUPPORT.md#firefox-private-windows), чтобы расширение могло управлять прокси в браузере.
2. Откройте **Настройки → Обзор** через значок расширения и выберите источник правил. Онлайн-источник Antizapret в Chromium может использовать прокси провайдера. Для Antizapret в Firefox и Antifilter в обоих браузерах настройте своё прокси-подключение. [Как выбрать источник](docs/user/GUIDE.md#первый-запуск).
3. Сохраните настройки. Проверьте все сохранённые изменения и нажмите **Применить**. Откройте нужный сайт и нажмите значок расширения. Проверьте режим сайта и область правила. Для одного сайта выберите **Только этот хост** в Chromium или **Точный хост** в Firefox. После применения обновите вкладку.

## Как пользоваться

- **Авто** следует выбранному источнику и вашим правилам.
- **Через прокси** использует подходящее настроенное подключение.
- **Напрямую** обходит прокси расширения для выбранного сайта.

Сохраните изменения в настройках. Чтобы новые правила начали действовать, нажмите **Применить**.

## Интерфейс

В обоих браузерах доступны светлая, тёмная и системная темы. На снимке ниже — предварительная версия **1.3.0**. В магазинах интерфейс пока отличается.

![Панель Chromium 1.3.0. Выбран режим «Авто», маршрутизация выключена.](docs/assets/releases/1.3.0/chromium/ru/01-panel.png)

[Панель и настройки 1.3.0 в Chromium и Firefox](docs/assets/releases/1.3.0/README.md) · [Галерея 1.2.0](docs/assets/releases/1.2.0/README.md)

## Помощь и приватность

Статус панели показывает, управляет ли расширение маршрутизацией. Доступность сайта зависит от выбранных правил, источника и подключения.

[Сайт не открывается или загружается не полностью](SUPPORT.md#сначала-проверьте) · [Сообщить об ошибке](SUPPORT.md#сообщить-об-ошибке) · [Какие данные получает прокси](docs/release/PRIVACY.md) · [Сообщить об уязвимости приватно](SECURITY.md) · [Поддержать проект](DONATE.md)

<details>
<summary>Контрольные суммы скачиваемых файлов</summary>

- [Chromium 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.1) — `runet-censorship-bypass-chromium-1.2.1-5903ea0.zip`. SHA-256 `877b373fce9e022c22864e253a14c41885b4a91bf0b223860abc6c644ac29302`.
- [Firefox 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.1) — `runet-censorship-bypass-firefox-1.2.1-signed.xpi`. SHA-256 `718b55fb6be47b7321c9b51980dc5e64be32b9aa12341f6a8044204c61da877a`.

</details>

<details>
<summary>Документация для разработки и старых версий</summary>

[Документация](docs/README.md) · [Разработка](docs/development/DEVELOPMENT.md) · [Архитектура](docs/development/ARCHITECTURE.md) · [Тестирование](docs/development/TESTING.md) · [Выпуск](docs/development/RELEASE_PROCESS.md) · [Участие в проекте](CONTRIBUTING.md)

Firefox 0.0.4.0 — [руководство](docs/user/USER_GUIDE.md), [решение проблем](docs/user/TROUBLESHOOTING.md), [приватность](docs/user/PRIVACY_AND_SECURITY.md). [Архив исходного проекта](docs/legacy/UPSTREAM_README.md).

</details>

**RCB** — сокращение от Runet Censorship Bypass. *Revived* — пометка возрождённой версии проекта. Расширение развивается как независимый форк [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [Лицензия GNU GPL v3](LICENSE).

## English

**RCB** lets you choose which sites use a proxy and which connect directly. Set a rule for one site or a domain and its subdomains. Use **Auto** to follow your other rules and the selected source. Save your changes, then select **Apply** to use them.

| Browser | Store | Manual download |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.2.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.1/runet-censorship-bypass-chromium-1.2.1-5903ea0.zip) |
| Desktop Firefox | [Firefox Add-ons · 1.2.1](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) | [Mozilla-signed Firefox XPI · 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.1/runet-censorship-bypass-firefox-1.2.1-signed.xpi) |

Store installations update through the browser. Update an unpacked Chromium installation manually. The expected minimums are Chromium 108 and Firefox 140.

1. Install the extension and pin its icon. In Firefox, [allow it to run in private windows](SUPPORT.md#firefox-private-windows-en) so it can control the browser-wide proxy setting.
2. Open **Settings → Overview** from the icon and choose a routing source. Online Antizapret in Chromium can use the provider's proxies. Antizapret in Firefox and Antifilter in both browsers require your own proxy connection. [Choose a source](docs/user/GUIDE.md#english-summary).
3. Save your settings, review all saved changes and select **Apply**. Open the site and select the extension icon. Check the site mode and rule scope. To change just one host, choose **This host only** in Chromium or **Exact host** in Firefox. After applying the change, reload the tab.

[Installation](docs/user/INSTALLATION.md#english-summary) · [User guide](docs/user/GUIDE.md#english-summary) · [Page loading and bug reports](SUPPORT.md#troubleshooting) · [Privacy notice](docs/release/PRIVACY.md#english) · [Report a vulnerability privately](SECURITY.md#report-a-vulnerability) · [Changes in 1.2.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.1) · [1.3.0 interface preview](docs/assets/releases/1.3.0/README.md#english) · [1.2.0 screenshots](docs/assets/releases/1.2.0/README.md#english) · [Developer docs](docs/README.md#for-developers)

**RCB** stands for Runet Censorship Bypass. *Revived* identifies this independent continuation of [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [GNU GPL v3](LICENSE).
