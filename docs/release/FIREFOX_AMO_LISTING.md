# Firefox Add-ons listing copy

Use the [current channel record](README.md#current-channel-status) for public
availability and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md)
for verification. Compare the copy below with the [existing listing](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/)
in both languages before changing it.

## Listing fields

Keep the existing AMO entry, Gecko ID and public URL. Verify both localized descriptions, the shared gallery and its translated captions in the dashboard.

- **Russian title** — Обход блокировок Рунета — Revived
- **Russian summary:** Выбирайте, какие сайты Firefox открывает через прокси. Используйте готовые списки или свои правила и подключения.
- **English title** — Runet Censorship Bypass — Revived
- **English summary:** Choose which sites Firefox opens through a proxy. Use automatic lists or your own rules and connections.
- **Category:** Other. One category is sufficient; no security-benefit category
  or keyword is needed to describe routing control.
- **Tags:** dark mode, privacy. The extension controls the browser proxy. Do not tag it as a VPN.
- **Homepage:** [repository](https://github.com/aVitomin/runet-censorship-bypass-revived).
- **Support URL:** [Russian](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md) and [English](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english).
- **Hosted privacy policy:** use the full approved [privacy notice](PRIVACY.md) for AMO’s policy text. Verify the rendered policy page separately from the privacy link in the description.
- **Screenshots:** AMO displays one shared gallery and translates its captions. Link to the
  [Russian](../user/SCREENSHOTS.md) and [English](../user/SCREENSHOTS.md#english)
  captures from the corresponding description. Verify the gallery on main before
  using its URLs in AMO. Use a single Russian image set without duplicate English frames.
  Check that the line under **RCB** and *Revived* matches the screenshot language.

The summary is deliberately below Mozilla's 250-character limit. The
[AMO listing guidance](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/)
also recommends natural keywords and choosing only relevant categories.
Confirm the [Other category](https://addons.mozilla.org/en-US/firefox/extensions/category/other/)
in the live submission form.

## Полное описание — русский

Выберите, какие сайты Firefox будет открывать через прокси. Для управления прокси в Firefox разрешите расширению работу в приватных окнах. Выберите готовый список или свои правила. Для Antizapret и Antifilter потребуется собственное подключение.

Если на странице нет изображения или видео, откройте «Ресурсы сайта» из панели расширения в обычной вкладке. Нажмите «Начать сбор», повторите действие в исходной вкладке, затем нажмите «Остановить и посмотреть». В таблице видны запросы и ошибки по доменам. Ошибка сама по себе не доказывает блокировку. Сохраните только нужные правила. Перед применением проверьте все сохранённые изменения.

Само разрешение не включает маршрутизацию. Выберите источник в разделе «Настройки → Обзор». Правила Антизапрета можно загрузить или импортировать из совместимого PAC-файла. В режиме «Авто» через ваш прокси могут открываться и сайты вне списка. Чтобы открыть такой сайт напрямую, выберите «Напрямую». Встроенные правила Anticensority могут использовать совместимый локальный прокси, например Tor.

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола. Firefox может передать настроенному прокси данные для входа, если тот их запросит. Когда Антизапрету нужен IP-адрес, настроенный DNS-сервер может получить имя сайта. Расширение не отправляет разработчику телеметрию.

Руководство — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md
Помощь — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md
Приватность — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md
Снимки Firefox на русском — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/SCREENSHOTS.md

## Description — English

Choose which sites Firefox opens through a proxy. Allow the extension to run in private windows so it can manage Firefox’s proxy settings. Use a list or set your own rules. Antizapret and Antifilter require a proxy connection you configure.

If an image or video is missing, open Website resources from the panel in a regular tab. Select Start capture, repeat the action in the original tab, then select Stop and review. The table shows requests and failures by domain. A failed request alone doesn’t prove the site is blocked. Save only the rules you need. Review all saved changes before selecting Apply.

Permission alone leaves routing off. In Settings → Overview, choose a source. For Antizapret, download the rules or import a compatible PAC file. Auto can also send public sites outside the list through your proxy. Set those sites to Direct if you want to open them without the extension’s proxy. The built-in Anticensority rules can use a compatible local proxy such as Tor.

Your proxy can see where you connect and the traffic its protocol exposes. Firefox may send saved sign-in details to the configured proxy when it asks for them. If Antizapret needs an IP address, the configured DNS resolver may receive the site name. The extension sends no telemetry to its developer.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english
Firefox screenshots in English — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/SCREENSHOTS.md#english

## Gallery captions

Firefox Add-ons uses one [shared gallery](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
Keep six 1280 × 800 Russian screenshots in the order below and translate each
caption. The English listing links to [the English UI](../user/SCREENSHOTS.md#english).
The opener pairs the routing illustration with the actual Firefox panel. Keep
the host scope, connection check and private-window prerequisite legible.
Use a real Firefox view for each task. A standalone Chrome promotion cannot
replace it. Check the [saved listing](STORE_PUBLICATION_CHECKLIST.md#listing-only-changes)
and inspect both the full images and the thumbnails after publication.

| № | Русская подпись | English caption |
| --- | --- | --- |
| 1 | Для example.com и его поддоменов выбран режим «Через прокси». Для этого нужно настроить подключение. | Firefox panel in Russian. Proxy is selected for example.com and its subdomains. This requires a configured proxy connection. |
| 2 | Первый запуск. Выберите источник правил и нажмите «Продолжить». | First run in Russian. Choose a source and select «Продолжить» to review the next step. |
| 3 | Если подходят оба правила, у «Напрямую» приоритет. Проверьте записи в разделе «Правила сайтов». | Site panel in Russian. Direct takes priority over Proxy. Review overlapping rules in «Правила сайтов». |
| 4 | Для `*.example.com` действует «Напрямую». Для sub.example.com сохранено «Через прокси». Проверьте изменения перед применением. | Pending change in Russian. Direct is active for `*.example.com`. Proxy is saved for sub.example.com. Review all changes before applying them. |
| 5 | Один запрос к video.example завершился с ошибкой. Проверьте подключение, прежде чем добавлять правило. | Website resources in Russian. One request to video.example failed. Check your proxy connection before adding a rule. |
| 6 | Разрешите работу в приватных окнах и нажмите «Проверить снова». Маршрутизация включится после применения настроек. | Firefox permission in Russian. Allow private window access and select «Проверить снова». Routing stays off until you apply the settings. |

## Reviewer materials

Use the [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md),
[permissions inventory](PERMISSIONS_AND_PRIVACY.md) and [submission checklist](STORE_PUBLICATION_CHECKLIST.md).
Match the reviewer source archive and screenshots to the candidate being submitted.
