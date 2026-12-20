# Интерфейс RCB Revived

[Firefox](#firefox) · [Chromium](#chromium) · [Руководство](GUIDE.md) · [Установка](INSTALLATION.md) · [English](#english)

## Firefox

Эти примеры показывают настройки в локальной сборке 1.4.0. Откройте снимок, чтобы рассмотреть элементы управления. Для обеих локализаций Firefox Add-ons используется одна русская галерея.

| Задача | Снимок |
| --- | --- |
| Выбрать маршрут | [Прокси для домена и поддоменов](../assets/firefox/ru/proxy.png) |
| Начать настройку | [Источник правил](../assets/firefox/ru/03-setup.png) |
| Проверить список перед добавлением | [Три новых правила и один повтор](../assets/firefox/ru/list.png) |
| Проверить пересечение правил | [Почему действует «Напрямую»](../assets/firefox/ru/overlap.png) |
| Сверить действующее правило с сохранённым | [Проверка перед применением](../assets/firefox/ru/saved-site.png) |
| Найти ошибки запросов | [Ресурсы сайта](../assets/firefox/ru/04-resources.png) |
| Дать Firefox разрешение | [Работа в приватных окнах](../assets/firefox/ru/05-permission.png) |

Сохранение не меняет маршрут. Если после применения для сайта подходят оба правила, у «Напрямую» остаётся приоритет.

Вид панели при выключенной маршрутизации — [светлая тема](../assets/firefox/ru/01-panel.png) и [тёмная тема](../assets/firefox/ru/02-dark.png).

## Chromium

[Светлая тема](../assets/chromium/ru/01-panel.png) · [Тёмная тема](../assets/chromium/ru/02-dark.png) · [Первый запуск](../assets/chromium/ru/03-setup.png) · [Добавление списком](../assets/chromium/ru/list.png) · [Ресурсы сайта](../assets/chromium/ru/04-resources.png) · [Сохранённое изменение](../assets/chromium/ru/05-pending.png)

Настройка, списки, правила и ресурсы показаны для локальной версии 1.4.0. Для панели использованы подготовленные состояния. Светлая и тёмная темы показаны на прежних примерах 1.3.0. Адреса вымышленные. Ошибка запроса сама по себе не доказывает блокировку.

## English

[Firefox](#firefox-screenshots) · [Chromium](#chromium-screenshots) · [User guide](GUIDE.md#english-summary) · [Installation](INSTALLATION.md#english-summary) · [Русский](#firefox)

### Firefox screenshots

Firefox Add-ons shows one Russian gallery in every language. The English examples below show the local 1.4.0 build.

| Task | Screenshot |
| --- | --- |
| Choose a route | [Proxy for a domain and its subdomains](../assets/firefox/en/proxy.png) |
| Set up the extension | [Choose a routing source](../assets/firefox/en/03-setup.png) |
| Review a list before saving | [Three new rules and one duplicate](../assets/firefox/en/list.png) |
| Review overlapping rules | [Why Direct takes priority](../assets/firefox/en/overlap.png) |
| Compare active and saved rules | [Pending change](../assets/firefox/en/saved-site.png) |
| Inspect failed requests | [Website resources](../assets/firefox/en/04-resources.png) |
| Allow proxy control | [Private window permission](../assets/firefox/en/05-permission.png) |

Saving a rule leaves the current route in place. If both rules still match after you apply the changes, Direct takes priority.

Panel with routing off · [Light theme](../assets/firefox/en/01-panel.png) · [Dark theme](../assets/firefox/en/02-dark.png)

### Chromium screenshots

[Light theme](../assets/chromium/en/01-panel.png) · [Dark theme](../assets/chromium/en/02-dark.png) · [First run](../assets/chromium/en/03-setup.png) · [Add a list](../assets/chromium/en/list.png) · [Website resources](../assets/chromium/en/04-resources.png) · [Pending change](../assets/chromium/en/05-pending.png)

### Capture details

The 1.4.0 rule examples use the packaged popup with controlled test states. First run, list review and Website resources come from disposable browser profiles. The Firefox permission screen was checked again in 1.4.0. The light and dark theme examples are from 1.3.0. All hosts are synthetic. A failed request alone does not establish blocking.
