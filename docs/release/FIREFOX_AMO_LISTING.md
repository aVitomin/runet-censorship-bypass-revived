# Firefox Add-ons listing copy

Use the [current channel record](README.md#current-channel-status) for public
availability and the [submission checklist](STORE_PUBLICATION_CHECKLIST.md)
for verification. Compare the copy below with the [existing listing](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/)
in both languages before changing the published listing.

## Listing fields

Keep the existing AMO entry, Gecko ID and public URL. Verify both localized descriptions, the shared gallery and its translated captions in the dashboard.

- **Russian title** — Обход блокировок Рунета — Revived
- **Russian summary:** Выбирайте прокси для отдельных сайтов и списков в Firefox. Загрузите домены из TXT, проверьте изменения и назначьте настроенное подключение.
- **English title** — Runet Censorship Bypass — Revived
- **English summary:** Use a proxy for one site or a list of sites in Firefox. Import domains from a text file, review the changes and select a connection you’ve set up.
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

Разрешите RCB работать в приватных окнах, чтобы расширение могло управлять прокси Firefox. Само разрешение не включает маршрутизацию. Выберите источник или ручные правила в «Обзоре».

Для нескольких сайтов откройте «Правила сайтов» → «Добавить списком». Вставьте домены или откройте TXT. Проверьте повторы и конфликты, сохраните новые правила и примените настройки.

В разделе «Профили и списки» можно назначить сайту или списку отдельный прокси. Если он не отвечает, RCB не подставляет другой. Проверьте подключение или выберите другой профиль. Список можно приостановить без удаления.

Antizapret и Antifilter в Firefox предоставляют правила. Для подключения нужен готовый прокси или запущенная на компьютере программа в режиме прокси. Адрес и порт можно добавить в «Прокси-подключениях», а Tor, Tor Browser и WARP включить в разделе «Дополнительно».

Если на странице нет изображения или видео, откройте «Ресурсы сайта» из панели расширения в обычной вкладке. Нажмите «Начать сбор», повторите действие в исходной вкладке, затем нажмите «Остановить и посмотреть». В таблице видны запросы и ошибки по доменам. Ошибка сама по себе не доказывает блокировку. Сохраните только нужные правила. Перед применением проверьте все сохранённые изменения.

Правила Antizapret можно загрузить или импортировать из доверенного PAC-файла. В режиме «Авто» через ваш прокси могут открываться и публичные сайты вне списка. Для исключений выберите «Напрямую». Для Antifilter разрешите использовать свои подключения на сайтах из списка. Если Antifilter недоступен или его список устарел, можно разрешить загрузку резервного списка Rulist с GitHub. Набор сайтов может отличаться. Для Anticensority запустите совместимую локальную службу, например Tor Browser.

Для одного сайта откройте его и нажмите RCB. Выберите «Через прокси» и «Только этот хост». Проверьте другие сохранённые изменения и примените настройки. Обновите страницу.

Прокси видит, куда вы подключаетесь. Какую часть трафика он видит, зависит от протокола. Firefox может передать настроенному прокси данные для входа, если тот их запросит. Когда Антизапрету нужен IP-адрес, настроенный DNS-сервер может получить имя сайта. Расширение не отправляет разработчику телеметрию.

Руководство — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md
Помощь — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md
Приватность — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md
Снимки Firefox на русском — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/SCREENSHOTS.md

## Description — English

Allow RCB to run in private windows so it can manage Firefox’s proxy settings. Granting access leaves routing off. Open Overview to select a source or choose sites yourself.

For multiple sites, open Site rules → Add a list. Paste the domains or open a TXT file. Review duplicates and conflicts, save the new rules and apply your settings.

In Profiles and lists, you can assign a proxy to a site or list. If it stops responding, RCB won’t substitute another proxy. Check the connection or choose a different profile. You can also pause a list without deleting it.

In Firefox, Antizapret and Antifilter supply rules. They require a separate connection, such as a proxy server or an app running in local proxy mode. Enter a proxy host and port under Proxy connections, or enable Tor, Tor Browser or WARP under Advanced.

If an image or video is missing, open Website resources from the panel in a regular tab. Select Start capture, repeat the action in the original tab, then select Stop and review. The table shows requests and failures by domain. A failed request alone doesn’t prove the site is blocked. Save only the rules you need. Review all saved changes before selecting Apply.

Download Antizapret rules or import a trusted PAC file. Auto may also use your proxy for public sites outside the list. Use Direct for exceptions. For Antifilter, allow RCB to use your connections on listed sites. If Antifilter is unavailable or its data is out of date, you can allow RCB to check Rulist on GitHub as a backup. The lists may cover different sites. For Anticensority, start a compatible local service such as Tor Browser.

To route a single site, open it and click RCB. Select Proxy and This host only. Review any other saved changes, apply the settings and reload the page.

Your proxy can see where you connect and the traffic its protocol exposes. Firefox may send saved sign-in details to the configured proxy when it asks for them. If Antizapret needs an IP address, the configured DNS resolver may receive the site name. The extension sends no telemetry to its developer.

Guide — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/GUIDE.md#english-summary
Help — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english
Privacy — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY.md#english
Firefox screenshots in English — https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/SCREENSHOTS.md#english

## Gallery captions

Firefox Add-ons uses one [shared gallery](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/).
The 1.4.0 set has six 1280 × 800 Russian screenshots with localized captions.
The English listing links to [the English UI](../user/SCREENSHOTS.md#english).
The current opener pairs an illustration with the Firefox panel. Choose future
frames for the tasks they explain. Keep each actual Firefox control, site scope
and relevant prerequisite legible. Update both captions for any changed image.
Check the [saved listing](STORE_PUBLICATION_CHECKLIST.md#listing-only-changes)
and verify the affected full images, thumbnail order and captions in both locales.

| № | Русская подпись | English caption |
| --- | --- | --- |
| 1 | Для example.com и его поддоменов выбран режим «Через прокси». Для этого нужно настроить подключение. | Firefox panel in Russian. Proxy is selected for example.com and its subdomains. This requires a configured proxy connection. |
| 2 | Выберите источник правил или укажите сайты вручную. Нажмите «Продолжить». | First run in Russian. Choose a source or select sites yourself, then click «Продолжить». |
| 3 | «Добавить списком» показывает новые правила и повторы. Проверка охватывает весь список. | The screenshot is in Russian. «Добавить списком» shows new rules and duplicates across the entire list. |
| 4 | Для `*.example.com` действует «Напрямую». Для sub.example.com сохранено «Через прокси». Проверьте изменения перед применением. | Pending change in Russian. Direct is active for `*.example.com`. Proxy is saved for sub.example.com. Review all changes before applying them. |
| 5 | Запрос видео с broken.example завершился ошибкой. Проверьте подключение, прежде чем добавлять правило. | Website resources in Russian. A media request to broken.example failed. Check your connection before adding a rule. |
| 6 | Разрешите работу в приватных окнах и нажмите «Проверить снова». Маршрутизация включится после применения настроек. | Firefox permission in Russian. Allow private window access and select «Проверить снова». Routing stays off until you apply the settings. |

## Reviewer materials

Use the [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md),
[permissions inventory](PERMISSIONS_AND_PRIVACY.md) and [submission checklist](STORE_PUBLICATION_CHECKLIST.md).
Match the reviewer source archive and screenshots to the candidate being submitted.
