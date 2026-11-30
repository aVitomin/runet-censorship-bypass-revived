<p align="center">
  <img src="extension/src/assets/brand/icon-512.png" alt="Runet Censorship Bypass — Revived" width="88">
</p>

# Runet Censorship Bypass — Revived

Выбирайте, какие сайты открывать через прокси, а какие напрямую. Revived применяет правила к отдельному сайту или домену с поддоменами. Режим **Авто** использует выбранный источник правил.

[Руководство](docs/user/GUIDE.md) · [Помощь](SUPPORT.md) · [Новости](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105) · [English](#english)

## Скачать

| Браузер | Из магазина | Вручную с GitHub |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.1.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.0/runet-censorship-bypass-chromium-1.2.0-4850b63.zip) |
| Firefox для компьютера | [Firefox Add-ons · 1.2.0](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) | [Подписанный Firefox XPI · 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.0/runet-censorship-bypass-firefox-1.2.0-signed.xpi) |

Магазинная версия обновляется через браузер. Распакованная сборка Chromium обновляется вручную. Смотрите [инструкцию по установке](docs/user/INSTALLATION.md) и [изменения в 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.0).

Расчётные минимумы — Chromium 108 и Firefox 140. [Требования и проверенные версии](docs/development/BROWSER_COMPATIBILITY.md).

## Быстрый старт

1. Установите расширение и закрепите его значок. В Firefox разрешите работу в приватных окнах, чтобы расширение могло управлять прокси в браузере.
2. Нажмите значок расширения и откройте **Настройки → Обзор**. Выберите источник правил. В Chromium онлайн-источник Antizapret может использовать прокси провайдера. В Firefox для Antizapret понадобится своё подключение. Для Antifilter нужен свой прокси в обоих браузерах. [Как выбрать источник](docs/user/GUIDE.md#первый-запуск).
3. Сохраните настройки и нажмите **Применить**. Откройте сайт, который подходит под правило, и проверьте его режим в панели расширения.

## Как пользоваться

- **Авто** следует выбранному источнику и вашим правилам.
- **Через прокси** использует подходящее настроенное подключение.
- **Напрямую** обходит прокси расширения для выбранного сайта.

Задайте правило для одного хоста или домена с поддоменами. Пока сохранённые изменения ждут применения, браузер продолжает пользоваться действующими правилами.

## Интерфейс

В обоих браузерах доступны светлая, тёмная и системная темы. Ниже показана панель сайта в Chromium 1.1.1.

![Панель Chromium 1.1.1 в тёмной теме. Для news.example выбран маршрут «Напрямую».](docs/assets/releases/1.1.1/chromium/ru/01-current-site.png)

[Снимки Chromium и Firefox на русском и английском](docs/assets/releases/1.1.1/README.md)

## Помощь и приватность

Статус панели показывает, управляет ли расширение маршрутизацией. Доступность сайта зависит от выбранных правил, источника и подключения.

[Сообщить о проблеме](SUPPORT.md) · [Какие данные получает прокси](docs/release/PRIVACY.md) · [Сообщить об уязвимости приватно](SECURITY.md) · [Поддержать проект](DONATE.md)

<details>
<summary>Контрольные суммы скачиваемых файлов</summary>

- [Chromium 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.0) — `runet-censorship-bypass-chromium-1.2.0-4850b63.zip`. SHA-256 `d9622ae8b095fb6d4c498ef2a6b90df354327fa77e99a21b32a28e29b2c0c6e4`.
- [Firefox 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.0) — `runet-censorship-bypass-firefox-1.2.0-signed.xpi`. SHA-256 `53666706c5fc76d6fee4520f4b567be655242e15ac18833c6aec8dd9471b0e40`.

</details>

<details>
<summary>Документация для разработки и старых версий</summary>

[Документация](docs/README.md) · [Разработка](docs/development/DEVELOPMENT.md) · [Архитектура](docs/development/ARCHITECTURE.md) · [Тестирование](docs/development/TESTING.md) · [Выпуск](docs/development/RELEASE_PROCESS.md) · [Участие в проекте](CONTRIBUTING.md)

Firefox 0.0.4.0 — [руководство](docs/user/USER_GUIDE.md), [решение проблем](docs/user/TROUBLESHOOTING.md), [приватность](docs/user/PRIVACY_AND_SECURITY.md). [Архив исходного проекта](docs/legacy/UPSTREAM_README.md).

</details>

Revived — независимый форк [Anticensority](https://github.com/anticensority/runet-censorship-bypass). [Лицензия GNU GPL v3](LICENSE).

## English

Choose which sites connect through a proxy and which connect directly. Use **Auto** to follow your rules and the selected source. Set rules for one host or a domain and its subdomains. Save records changes. Apply activates them.

| Browser | Store | Manual download |
| --- | --- | --- |
| Chrome, Brave, Edge (Chromium) | [Chrome Web Store · 1.1.1](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) | [Chromium ZIP · 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.0/runet-censorship-bypass-chromium-1.2.0-4850b63.zip) |
| Desktop Firefox | [Firefox Add-ons · 1.2.0](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) | [Mozilla-signed Firefox XPI · 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.2.0/runet-censorship-bypass-firefox-1.2.0-signed.xpi) |

Store installations update through the browser. Update an unpacked Chromium installation manually. The expected minimums are Chromium 108 and Firefox 140. Firefox needs private-window permission for browser-wide proxy control. Antizapret in Firefox and Antifilter in both browsers need your own proxy connection. Chromium can use the proxies of the online Antizapret source.

[Installation](docs/user/INSTALLATION.md#english-summary) · [User guide](docs/user/GUIDE.md#english-summary) · [Support](SUPPORT.md#english) · [Changes in 1.2.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.2.0) · [Screenshots](docs/assets/releases/1.1.1/README.md#english) · [Developer docs](docs/README.md#for-developers)

Revived is an independent [Anticensority](https://github.com/anticensority/runet-censorship-bypass) fork. [GNU GPL v3](LICENSE).
