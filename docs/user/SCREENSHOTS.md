# Интерфейс RCB Revived

[Firefox](#firefox) · [Chromium](#chromium) · [Руководство](GUIDE.md) · [Установка](INSTALLATION.md) · [English](#english)

## Firefox

Здесь показаны шесть примеров из Firefox 1.3.0. Нажмите на название, чтобы открыть снимок в полном размере.

| Задача | Снимок |
| --- | --- |
| Выбрать маршрут | [Прокси для домена и поддоменов](../assets/firefox/ru/proxy.png) |
| Начать настройку | [Источник правил](../assets/firefox/ru/03-setup.png) |
| Проверить пересечение правил | [Почему действует «Напрямую»](../assets/firefox/ru/overlap.png) |
| Сверить действующее правило с сохранённым | [Проверка перед применением](../assets/firefox/ru/saved-site.png) |
| Найти ошибки запросов | [Ресурсы сайта](../assets/firefox/ru/04-resources.png) |
| Дать Firefox разрешение | [Работа в приватных окнах](../assets/firefox/ru/05-permission.png) |

Сохранение не меняет маршрут. Если после применения для сайта подходят оба правила, у «Напрямую» остаётся приоритет.

Вид панели при выключенной маршрутизации — [светлая тема](../assets/firefox/ru/01-panel.png) и [тёмная тема](../assets/firefox/ru/02-dark.png).

## Chromium

[Светлая тема](../assets/chromium/ru/01-panel.png) · [Тёмная тема](../assets/chromium/ru/02-dark.png) · [Первый запуск](../assets/chromium/ru/03-setup.png) · [Ресурсы сайта](../assets/chromium/ru/04-resources.png) · [Сохранённое изменение](../assets/chromium/ru/05-pending.png)

Снимки сделаны в тестовых профилях. Адреса вымышленные. Ошибка запроса в примере сама по себе не доказывает блокировку.

## English

[Firefox](#firefox-screenshots) · [Chromium](#chromium-screenshots) · [User guide](GUIDE.md#english-summary) · [Installation](INSTALLATION.md#english-summary) · [Русский](#firefox)

### Firefox screenshots

Firefox Add-ons shows the same Russian screenshots in every language. Open the corresponding English screens from version 1.3.0 below.

| Task | Screenshot |
| --- | --- |
| Choose a route | [Proxy for a domain and its subdomains](../assets/firefox/en/proxy.png) |
| Set up the extension | [Choose a routing source](../assets/firefox/en/03-setup.png) |
| Review overlapping rules | [Why Direct takes priority](../assets/firefox/en/overlap.png) |
| Compare active and saved rules | [Pending change](../assets/firefox/en/saved-site.png) |
| Inspect failed requests | [Website resources](../assets/firefox/en/04-resources.png) |
| Allow proxy control | [Private window permission](../assets/firefox/en/05-permission.png) |

Saving a rule leaves the current route in place. If both rules still match after you apply the changes, Direct takes priority.

Panel with routing off · [Light theme](../assets/firefox/en/01-panel.png) · [Dark theme](../assets/firefox/en/02-dark.png)

### Chromium screenshots

[Light theme](../assets/chromium/en/01-panel.png) · [Dark theme](../assets/chromium/en/02-dark.png) · [First run](../assets/chromium/en/03-setup.png) · [Website resources](../assets/chromium/en/04-resources.png) · [Pending change](../assets/chromium/en/05-pending.png)

### Capture details

The theme examples show the packaged popup page with a regular source tab in the same browser. The Chromium pending example uses the toolbar popup after an unpacked upgrade. The three Firefox rule examples use controlled popup fixtures from the 1.3.0 review. The other screens come from temporary profiles. Hosts are synthetic. A failed request alone does not establish blocking.
